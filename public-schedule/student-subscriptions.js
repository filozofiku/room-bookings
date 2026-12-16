import {isStudentEmail,subscriptionKey,subscriptionSelections,identifySubscribedClass} from './student-subscription-model.js';

// Firebase is loaded only when the visitor opens email subscriptions.
export function createStudentSubscriptions({root,context,t,label,connect=connectStudentAccount}){
 let api,account=null,user=null,current=null,busy=false,connecting=false,message='',loaded=false,accountGeneration=0,phase='unconfirmed';
 const chosen=new Set();
 const $=id=>root.querySelector('#'+id);
 const eligible=value=>Boolean(value&&isStudentEmail(value.email)&&value.emailVerified);
 function rejectAccount(value){
  phase='ineligible';
  message=isStudentEmail(value?.email)?'Nuk jeni abonuar. Verifikoni emailin {email} përpara se të abonoheni.':'Nuk jeni abonuar. Llogaria {email} nuk është email studentor. Abonimi lejohet vetëm me email të verifikuar @student.uni-pr.edu.';
 }
 function renderStatus(){
  root.dataset.subscriptionState=phase;
  $('studentEmailState').textContent=t({unconfirmed:'Abonimi nuk është konfirmuar.',checking:'Duke kontrolluar abonimin…',ineligible:'Nuk jeni abonuar.',inactive:'Nuk jeni abonuar.',signedOut:'Nuk jeni abonuar.',active:'Abonimi është aktiv.',unknown:'Statusi i abonimit nuk u konfirmua.'}[phase]);
  $('studentEmailStatus').setAttribute('role',phase==='ineligible'||phase==='unknown'?'alert':'status');
  $('studentEmailStatus').textContent=t(message,{email:account?.email||''});
  const saved=new Set(current?.active?Object.keys(current.selections||{}):[]),dirty=saved.size!==chosen.size||[...chosen].some(key=>!saved.has(key));
  $('studentEmailDraftHint').textContent=t(phase==='active'?(dirty?'Keni ndryshime të paruajtura. Njoftimet vazhdojnë vetëm për përzgjedhjet e ruajtura.':'Përzgjedhjet e ruajtura marrin njoftime me email.'):'Përzgjedhja e kutive nuk krijon abonim. Abonimi aktivizohet vetëm me email studentor dhe me “Ruani abonimin”.');
 }
 function render(){
  const items=new Map([...context().saved,...subscriptionSelections(current).map(e=>e.item)].map(item=>[JSON.stringify([item.kind,item.name]),item]));
  $('studentEmailIdentity').textContent=account?.email?t('Llogaria: {email}',{email:account.email}):'';
  $('studentEmailLogin').textContent=t(account?'Ndryshoni llogarinë':'Hyni me emailin studentor');
  $('studentEmailLogin').hidden=Boolean(user);
  $('studentEmailLogout').hidden=!account;
  $('studentEmailLogout').textContent=t('Dilni nga llogaria');
  $('studentEmailSave').hidden=!user;
  $('studentEmailStop').hidden=!user||!current?.active;
  $('studentEmailChoices').replaceChildren();
  $('studentEmailChoices').hidden=items.size===0;
  for(const item of items.values()){
   const key=subscriptionKey(item);
   const row=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=chosen.has(key);input.disabled=busy;
   input.onchange=()=>{input.checked?chosen.add(key):chosen.delete(key);renderStatus();};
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
  renderStatus();
 }
 async function task(work){busy=true;render();try{await work();}catch{if(account&&!eligible(account))rejectAccount(account);else message='Njoftimet nuk u ruajtën. Provoni përsëri.';}finally{busy=false;render();}}
 async function accountChanged(value){
  const accepted=eligible(value)?value:null;
  account=value||null;
  if(loaded&&accepted&&user?.uid===accepted.uid){user=accepted;render();return;}
  const generation=++accountGeneration;
  // Keep a visitor's draft on first sign-in; discard the previous student's
  // account selections when signing out or switching student accounts.
  if(user&&user.uid!==accepted?.uid)chosen.clear();
  user=null;current=null;loaded=false;phase='checking';render();
  if(value&&!accepted){rejectAccount(value);loaded=true;render();return;}
  user=value;
  try{if(user){const result=await api.read(user.uid);if(generation!==accountGeneration)return;current=result;
   for(const entry of subscriptionSelections(current)){
    // Server selections may include stable class IDs absent from a local draft.
    for(const key of chosen){const item=JSON.parse(key);if(item.kind===entry.item.kind&&item.name===entry.item.name)chosen.delete(key);}
    chosen.add(entry.key);
   }
   phase=current?.active?'active':'inactive';
   message=current?.active?'Abonimi është aktiv. Do të merrni email për ndryshimet e përzgjedhura.':'Nuk jeni abonuar. Zgjidhni oraret ose aktivitetet dhe klikoni “Ruani abonimin”.';
  }else{phase='signedOut';message='Nuk jeni abonuar. Për t’u abonuar, hyni me email të verifikuar @student.uni-pr.edu dhe klikoni “Ruani abonimin”.';}loaded=true;}
  catch{if(generation===accountGeneration){phase='unknown';message='Njoftimet nuk u ngarkuan. Mbyllni dhe rihapni këtë pjesë për të provuar përsëri.';}}
  finally{render();}
 }
 root.addEventListener('toggle',async()=>{
  if(!root.open)return;
  if(api){if(!loaded)await accountChanged(api.currentUser());return;}
  if(connecting)return;
  connecting=true;phase='checking';render();
  try{api=await connect();api.watch(accountChanged);}
  catch{phase='unknown';message='Njoftimet nuk u ngarkuan. Mbyllni dhe rihapni këtë pjesë për të provuar përsëri.';}
  finally{connecting=false;render();}
 });
 $('studentEmailLogin').onclick=()=>task(async()=>{const result=await api.login();await accountChanged(result?.user||result||api.currentUser());});
 $('studentEmailLogout').onclick=()=>task(async()=>{await api.logout();});
 $('studentEmailSave').onclick=()=>task(async()=>{
  const signedIn=api?.currentUser();
  if(!eligible(signedIn)||user?.uid!==signedIn.uid){await accountChanged(signedIn);return;}
  const subscriber=user;
  if(!chosen.size){message='Zgjidhni së paku një orar ose aktivitet.';return;}
  const selections={};
  for(const key of chosen){
   const existing=current?.active&&current.selections?.[key];
   const item=JSON.parse(key),resolved=existing?item:await api.resolve(item);
   selections[subscriptionKey(resolved)]=existing||api.timestamp();
  }
  if(api.currentUser()?.uid!==subscriber.uid){await accountChanged(api.currentUser());return;}
  await api.save(subscriber.uid,{email:subscriber.email.toLowerCase(),active:true,selections,createdAt:current?.createdAt||api.timestamp(),updatedAt:api.timestamp()});
  current=await api.read(subscriber.uid);if(!current?.active)throw Error('subscription-not-confirmed');chosen.clear();for(const entry of subscriptionSelections(current))chosen.add(entry.key);phase='active';message='Abonimi është aktiv. Do të merrni email për ndryshimet e përzgjedhura.';
 });
 $('studentEmailStop').onclick=()=>task(async()=>{await api.stop(user.uid);current={...current,active:false,selections:{}};chosen.clear();phase='inactive';message='Abonimi u ndal. Nuk do të merrni më email për këto përzgjedhje.';});
 return {render};
}

async function connectStudentAccount(){
 const [{default:config},appModule,authModule,dbModule]=await Promise.all([import('./firebase-config.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js')]);
 const app=appModule.getApps().length?appModule.getApp():appModule.initializeApp(config),auth=authModule.getAuth(app),db=dbModule.getFirestore(app);
 const ref=uid=>dbModule.doc(db,'scheduleSubscriptions',uid);
 let classes;
 return {currentUser:()=>auth.currentUser,watch:callback=>authModule.onAuthStateChanged(auth,callback),timestamp:dbModule.serverTimestamp,
  login:async()=>{const provider=new authModule.GoogleAuthProvider();provider.setCustomParameters({hd:'student.uni-pr.edu',prompt:'select_account'});return (await authModule.signInWithPopup(auth,provider)).user;},logout:()=>authModule.signOut(auth),
  read:async uid=>(await dbModule.getDoc(ref(uid))).data()||null,
  resolve:async item=>{
   if(item.kind!=='activities'||item.booking)return item;
   if(!classes){const response=await fetch(new URL('./calendar-classes.json',import.meta.url));if(!response.ok)throw Error('class-catalog-unavailable');classes=(await response.json()).classes;}
   return identifySubscribedClass(item,classes);
  },
  save:(uid,data)=>dbModule.setDoc(ref(uid),data),stop:uid=>dbModule.updateDoc(ref(uid),{active:false,selections:{},updatedAt:dbModule.serverTimestamp()})};
}
