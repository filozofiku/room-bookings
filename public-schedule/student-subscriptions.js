import {isStudentEmail,subscriptionKey,subscriptionSelections,identifySubscribedClass} from './student-subscription-model.js';

// Firebase is loaded only when the visitor opens email subscriptions.
export function createStudentSubscriptions({root,context,t,label,connect=connectStudentAccount}){
 let api,user=null,current=null,busy=false,connecting=false,message='',loaded=false,accountGeneration=0;
 const chosen=new Set();
 const $=id=>root.querySelector('#'+id);
 function render(){
  const items=new Map([...context().saved,...subscriptionSelections(current).map(e=>e.item)].map(item=>[JSON.stringify([item.kind,item.name]),item]));
  $('studentEmailIdentity').textContent=user?.email||'';
  $('studentEmailLogin').hidden=Boolean(user);
  $('studentEmailLogout').hidden=!user;
  $('studentEmailSave').hidden=!user;
  $('studentEmailStop').hidden=!user||!current?.active;
  $('studentEmailChoices').replaceChildren();
  $('studentEmailChoices').hidden=items.size===0;
  for(const item of items.values()){
   const key=subscriptionKey(item);
   const row=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=chosen.has(key);input.disabled=busy;
   input.onchange=()=>input.checked?chosen.add(key):chosen.delete(key);
   const title=document.createElement('span');title.textContent=label(item);
   if(item.kind==='activities'){
    const details=document.createElement('small');
    details.textContent=[item.booking?item.date:t(['E hënë','E martë','E mërkurë','E enjte','E premte','E shtunë','E diel'][item.lesson.d]),item.lesson.start+'–'+item.lesson.end,item.lesson.r].filter(Boolean).join(' · ');title.append(details);
   }
   row.append(input,title);$('studentEmailChoices').append(row);
  }
  for(const id of ['studentEmailLogin','studentEmailSave','studentEmailStop','studentEmailLogout'])$(id).disabled=busy||!loaded;
  $('studentEmailLogin').disabled=busy||!api;
  $('studentEmailLogout').disabled=busy||!api;
  $('studentEmailSave').disabled=busy||!loaded||!user;
  $('studentEmailStatus').textContent=t(message);
 }
 async function task(work){busy=true;render();try{await work();}catch{message='Njoftimet nuk u ruajtën. Provoni përsëri.';}finally{busy=false;render();}}
 async function accountChanged(value){
  const accepted=value&&isStudentEmail(value.email)&&value.emailVerified?value:null;
  if(loaded&&accepted&&user?.uid===accepted.uid){user=accepted;render();return;}
  const generation=++accountGeneration;
  // Keep a visitor's draft on first sign-in; discard the previous student's
  // account selections when signing out or switching student accounts.
  if(user&&user.uid!==accepted?.uid)chosen.clear();
  user=null;current=null;loaded=false;render();
  if(value&&(!isStudentEmail(value.email)||!value.emailVerified)){message='Përdorni një llogari të verifikuar @student.uni-pr.edu.';loaded=true;render();return;}
  user=value;
  try{if(user){const result=await api.read(user.uid);if(generation!==accountGeneration)return;current=result;
   for(const entry of subscriptionSelections(current)){
    // Server selections may include stable class IDs absent from a local draft.
    for(const key of chosen){const item=JSON.parse(key);if(item.kind===entry.item.kind&&item.name===entry.item.name)chosen.delete(key);}
    chosen.add(entry.key);
   }
   message=current?.active?'Abonimi është aktiv. Do të merrni email për ndryshimet e përzgjedhura.':'Zgjidhni oraret ose aktivitetet për njoftime.';
  }else message='Zgjidhni oraret ose aktivitetet, pastaj hyni me emailin studentor për të ruajtur abonimin.';loaded=true;}
  catch{if(generation===accountGeneration)message='Njoftimet nuk u ngarkuan. Mbyllni dhe rihapni këtë pjesë për të provuar përsëri.';}
  finally{render();}
 }
 root.addEventListener('toggle',async()=>{
  if(!root.open)return;
  if(api){if(!loaded)await accountChanged(api.currentUser());return;}
  if(connecting)return;
  connecting=true;
  try{api=await connect();api.watch(accountChanged);}
  catch{message='Njoftimet nuk u ngarkuan. Mbyllni dhe rihapni këtë pjesë për të provuar përsëri.';}
  finally{connecting=false;render();}
 });
 $('studentEmailLogin').onclick=()=>task(async()=>{message='';await api.login();});
 $('studentEmailLogout').onclick=()=>task(async()=>{await api.logout();});
 $('studentEmailSave').onclick=()=>task(async()=>{
  if(!chosen.size){message='Zgjidhni së paku një orar ose aktivitet.';return;}
  const selections={};
  for(const key of chosen){
   const existing=current?.active&&current.selections?.[key];
   const item=JSON.parse(key),resolved=existing?item:await api.resolve(item);
   selections[subscriptionKey(resolved)]=existing||api.timestamp();
  }
  await api.save(user.uid,{email:user.email.toLowerCase(),active:true,selections,createdAt:current?.createdAt||api.timestamp(),updatedAt:api.timestamp()});
  current=await api.read(user.uid);chosen.clear();for(const entry of subscriptionSelections(current))chosen.add(entry.key);message='Abonimi është aktiv. Do të merrni email për ndryshimet e përzgjedhura.';
 });
 $('studentEmailStop').onclick=()=>task(async()=>{await api.stop(user.uid);current={...current,active:false,selections:{}};chosen.clear();message='Abonimi u ndal. Nuk do të merrni më email për këto përzgjedhje.';});
 return {render};
}

async function connectStudentAccount(){
 const [{default:config},appModule,authModule,dbModule]=await Promise.all([import('./firebase-config.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js')]);
 const app=appModule.getApps().length?appModule.getApp():appModule.initializeApp(config),auth=authModule.getAuth(app),db=dbModule.getFirestore(app);
 const ref=uid=>dbModule.doc(db,'scheduleSubscriptions',uid);
 let classes;
 return {currentUser:()=>auth.currentUser,watch:callback=>authModule.onAuthStateChanged(auth,callback),timestamp:dbModule.serverTimestamp,
  login:async()=>{const provider=new authModule.GoogleAuthProvider();provider.setCustomParameters({hd:'student.uni-pr.edu',prompt:'select_account'});await authModule.signInWithPopup(auth,provider);},logout:()=>authModule.signOut(auth),
  read:async uid=>(await dbModule.getDoc(ref(uid))).data()||null,
  resolve:async item=>{
   if(item.kind!=='activities'||item.booking)return item;
   if(!classes){const response=await fetch(new URL('./calendar-classes.json',import.meta.url));if(!response.ok)throw Error('class-catalog-unavailable');classes=(await response.json()).classes;}
   return identifySubscribedClass(item,classes);
  },
  save:(uid,data)=>dbModule.setDoc(ref(uid),data),stop:uid=>dbModule.updateDoc(ref(uid),{active:false,selections:{},updatedAt:dbModule.serverTimestamp()})};
}
