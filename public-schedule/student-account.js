import {isStudentEmail,identifySubscribedClass} from './student-subscription-model.js';
export const isStudentAccount=user=>Boolean(user?.emailVerified===true&&isStudentEmail(user.email));
let connection;
export function connectStudentAccount(){return connection ||= loadStudentAccount().catch(error=>{connection=null;throw error;});}

async function loadStudentAccount(){
 const [{default:config},appModule,authModule,dbModule]=await Promise.all([import('./firebase-config.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js')]);
 const app=appModule.getApps().length?appModule.getApp():appModule.initializeApp(config),auth=authModule.getAuth(app),db=dbModule.getFirestore(app);
 await auth.authStateReady?.();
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
