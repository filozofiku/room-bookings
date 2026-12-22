import {isStudentEmail,identifySubscribedClass} from './student-subscription-model.js';
export {isScheduleAccount} from './access-policy.js';
export const isStudentAccount=user=>Boolean(user?.emailVerified===true&&isStudentEmail(user.email));
let connection;
export function connectStudentAccount(){return connection ||= loadStudentAccount().catch(error=>{connection=null;throw error;});}

async function loadStudentAccount(){
 const [{default:config},appModule,authModule,dbModule]=await Promise.all([import('./firebase-config.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js')]);
 const app=appModule.getApps().length?appModule.getApp():appModule.initializeApp(config),auth=authModule.getAuth(app),db=dbModule.getFirestore(app);
 await auth.authStateReady?.();
 const listeners=new Set();let current=null,generation=0;
 const resolve=async user=>{
  if(!user)return null;
  let profile=null;
  try{const snap=await dbModule.getDoc(dbModule.doc(db,'users',user.uid));profile=snap.exists()?snap.data():null;}catch{}
  return {uid:user.uid,email:user.email,emailVerified:user.emailVerified,profile};
 };
 await new Promise(ready=>authModule.onAuthStateChanged(auth,async user=>{
  const version=++generation;
  // Revoke the previous account immediately while a replacement is checked.
  current=null;for(const callback of listeners)callback(null);
  const result=await resolve(user);if(version!==generation)return;
  current=result;for(const callback of listeners)callback(current);ready();
 }));
 const ref=uid=>dbModule.doc(db,'scheduleSubscriptions',uid);
 let classes;
 return {currentUser:()=>current,watch:callback=>{listeners.add(callback);queueMicrotask(()=>callback(current));return()=>listeners.delete(callback);},timestamp:dbModule.serverTimestamp,
  login:async()=>{const provider=new authModule.GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});const result=await authModule.signInWithPopup(auth,provider);const resolved=await resolve(result.user);if(auth.currentUser?.uid!==resolved?.uid)return current;current=resolved;return current;},logout:()=>authModule.signOut(auth),
  read:async uid=>(await dbModule.getDoc(ref(uid))).data()||null,
  resolve:async item=>{
   if(item.kind!=='activities'||item.booking)return item;
   if(!classes){const response=await fetch(new URL('./calendar-classes.json',import.meta.url));if(!response.ok)throw Error('class-catalog-unavailable');classes=(await response.json()).classes;}
   return identifySubscribedClass(item,classes);
  },
  save:(uid,data)=>dbModule.setDoc(ref(uid),data),stop:uid=>dbModule.updateDoc(ref(uid),{active:false,selections:{},updatedAt:dbModule.serverTimestamp()})};
}
