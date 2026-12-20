import {connectStudentAccount,isStudentAccount} from './student-account.js';

export function createStudentAccess({root,session,t,connect=connectStudentAccount,onChange=()=>{}}){
 let api,connecting=false,busy=false,account=null,phase='checking',message='',active=false;
 const $=id=>root.querySelector('#'+id);
 const authorized=()=>phase==='ready'&&isStudentAccount(account);
 function render(visible=active){
  active=visible;root.hidden=!active||authorized();session.hidden=!active||!authorized();
  $('studentAccessLogin').disabled=busy||connecting;
  $('studentAccessLogin').textContent=t(!api&&phase==='error'?'Provoni përsëri':account?'Ndryshoni llogarinë':'Hyni me emailin studentor');
  $('studentAccessStatus').setAttribute('role',['ineligible','error'].includes(phase)?'alert':'status');
  const status=message||(phase==='checking'?'Duke kontrolluar llogarinë studentore…':phase==='ineligible'?(isStudentAccount({...account,emailVerified:true})?'Verifikoni emailin {email} për të hapur Orarin tim.':'Llogaria {email} nuk është llogari studentore. Përdorni emailin tuaj @student.uni-pr.edu.'):'Për të hapur Orarin tim, hyni me llogari të verifikuar @student.uni-pr.edu.');
  $('studentAccessStatus').textContent=t(status,{email:account?.email||''});
  session.querySelector('[data-student-identity]').textContent=authorized()?t('Llogaria studentore: {email}',{email:account.email}):'';
  session.querySelector('button').disabled=busy;
  session.querySelector('[role=status]').textContent=authorized()?t(message):'';
  if(active&&!api&&!connecting&&phase!=='error')void initialize();
 }
 function changed(user){account=user||null;phase=isStudentAccount(account)?'ready':account?'ineligible':'signedOut';message='';render();onChange();}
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
