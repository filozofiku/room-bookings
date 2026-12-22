import {connectStudentAccount} from './student-account.js';
import {isScheduleAccount,isUniversityEmail} from './access-policy.js';

export function createStudentAccess({root,session,t,connect=connectStudentAccount,onChange=()=>{}}){
 let api,connecting=false,busy=false,account=null,phase='checking',message='';
 const $=id=>root.querySelector('#'+id);
 const authorized=()=>phase==='ready'&&isScheduleAccount(account);
 function render(){
  root.hidden=authorized();session.hidden=!authorized();
  document.documentElement.dataset.siteAccess=authorized()?'ready':'locked';
  $('studentAccessLogin').disabled=busy||connecting;
  $('studentAccessLogin').textContent=t(!api&&phase==='error'?'Provoni përsëri':account?'Ndryshoni llogarinë':'Hyni me llogarinë universitare');
  $('studentAccessStatus').setAttribute('role',['ineligible','error'].includes(phase)?'alert':'status');
  const status=message||(phase==='checking'?'Duke kontrolluar llogarinë…':phase==='ineligible'?(isUniversityEmail(account?.email)?'Verifikoni emailin {email} për të hapur platformën.':'Llogaria {email} nuk ka qasje. Përdorni @uni-pr.edu ose @student.uni-pr.edu.'):'Për të hapur platformën, hyni me llogari të verifikuar @uni-pr.edu ose @student.uni-pr.edu.');
  $('studentAccessStatus').textContent=t(status,{email:account?.email||''});
  session.querySelector('[data-student-identity]').textContent=authorized()?t('Llogaria: {email}',{email:account.email}):'';
  session.querySelector('button').disabled=busy;
  session.querySelector('[role=status]').textContent=authorized()?t(message):'';
 }
 function changed(user){account=user||null;phase=isScheduleAccount(account)?'ready':account?'ineligible':'signedOut';message='';render();onChange();}
 async function initialize(){
  if(connecting)return;connecting=true;phase='checking';render();
  try{api=await connect();api.watch(changed);}
  catch{phase='error';message='Hyrja nuk u ngarkua. Kontrolloni lidhjen dhe provoni përsëri.';}
  finally{connecting=false;render();}
 }
 $('studentAccessLogin').onclick=async()=>{
  if(!api){await initialize();return;}
  busy=true;message='';render();
  try{await api.login();changed(api.currentUser());}
  catch(error){message=error?.code==='auth/popup-blocked'?'Lejoni dritaren e hyrjes në shfletues dhe provoni përsëri.':error?.code==='auth/popup-closed-by-user'?'Hyrja u mbyll. Provoni përsëri kur të jeni gati.':'Hyrja nuk u krye. Kontrolloni lidhjen dhe provoni përsëri.';}
  finally{busy=false;render();}
 };
 session.querySelector('button').onclick=async()=>{
  busy=true;render();try{await api.logout();changed(api.currentUser());}catch{message='Dalja nuk u krye. Provoni përsëri.';}finally{busy=false;render();}
 };
 void initialize();
 return {authorized,render};
}
