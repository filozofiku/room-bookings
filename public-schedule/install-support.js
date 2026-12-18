import {t} from './i18n.js';

export function setupInstallControls(root,{target=window,navigator=globalThis.navigator}={}){
 const button=root.querySelector('button'),status=root.querySelector('[role=status]');let prompt=null,installed=false;
 const standalone=target.matchMedia('(display-mode: standalone)');
 function render(){
  const active=installed||standalone.matches||navigator.standalone===true;
  root.dataset.installed=String(active);button.hidden=active||!prompt;
  status.textContent=t(active?'Aplikacioni është instaluar në këtë pajisje.':/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1?'Në iPhone/iPad: hapni faqen në Safari, prekni Ndaje → Shto në ekranin bazë → Shto.':'Në Android ose kompjuter: nga menyja e shfletuesit zgjidhni Instaloni aplikacionin ose Shto në ekranin bazë.');
 }
 target.addEventListener('beforeinstallprompt',event=>{event.preventDefault();prompt=event;render();});
 target.addEventListener('appinstalled',()=>{installed=true;prompt=null;render();});
 standalone.addEventListener?.('change',render);
 document.getElementById('languagePicker')?.addEventListener('change',()=>queueMicrotask(render));
 button.onclick=async()=>{
  const invitation=prompt;if(!invitation)return;
  button.disabled=true;
  try{await invitation.prompt();await invitation.userChoice;prompt=null;}
  catch{prompt=null;}
  finally{button.disabled=false;render();}
 };
 render();return {render};
}

const root=document.getElementById('installApp');
if(root){
 setupInstallControls(root);
 if('serviceWorker' in navigator&&globalThis.isSecureContext)navigator.serviceWorker.register('./service-worker.js',{scope:'./',updateViaCache:'none'}).catch(()=>{});
}
