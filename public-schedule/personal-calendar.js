import {encodeCalendarProfile,calendarProfile} from './personal-calendar-model.js';
import {resolveSelectedClass,activitySelection} from './activity-selections.js';
import {identifySubscribedClass} from './student-subscription-model.js';

const endpoint=value=>typeof value==='string'&&/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(value);
export function profileForSavedSchedules(saved,{resources,classes,data}){
 const selections=[];
 for(const item of saved){
  if(item.kind==='exams'){selections.push({kind:'exam',id:item.groupId});continue;}
  if(item.kind==='activities'){
   if(item.booking){selections.push({kind:'booking',id:item.id});continue;}
   const current=data?resolveSelectedClass(item,data):null,selection=current?activitySelection(current,data.times,data):item;
   for(const id of identifySubscribedClass(selection,classes).classIds)selections.push({kind:'class',id});continue;
  }
  const kind={teachers:'teacher',subgroups:'group',rooms:'room'}[item.kind];if(!kind)throw Error('Invalid calendar selection.');
  const catalog=kind==='teacher'?resources.teachers:kind==='room'?resources.rooms:resources.groupNames;
  const matches=Object.entries(catalog||{}).filter(([,name])=>name===item.name);
  if(matches.length!==1)throw Error('The selected schedule is unavailable. Refresh and try again.');
  selections.push({kind,id:matches[0][0]});
 }
 return calendarProfile({version:1,selections});
}
async function readJSON(url){const response=await fetch(url,{cache:'no-store'});if(!response.ok)throw Error('Calendar configuration unavailable.');return response.json();}
export function createPersonalCalendar({root,context,t,load=async()=>{
 const [config,classes]=await Promise.all([readJSON('./calendar-config.json'),readJSON('./calendar-classes.json')]);
 if(classes.resourceVersion!==1||!classes.resources)throw Error('Calendar catalog unavailable.');return {config,classes:classes.classes,resources:classes.resources};
}}){
 const $=id=>root.querySelector('#'+id);let busy=false,prepared='',message='',configuration=null;
 const signature=()=>JSON.stringify(context().saved);
 function render(){
  const saved=context().saved,stale=prepared&&prepared!==signature();
  $('preparePersonalCalendar').disabled=busy;
  $('personalGoogleCalendar').hidden=busy||!prepared||stale;
  $('personalAppleCalendar').hidden=busy||!prepared||stale;
  $('personalCalendarAddress').hidden=busy||!prepared||stale;
  root.querySelector('label[for="personalCalendarAddress"]').hidden=$('personalCalendarAddress').hidden;
  $('copyPersonalCalendar').hidden=busy||!prepared||stale;
  if(configuration){const manager=new URL(configuration.syncEndpoint);manager.searchParams.set('calendar','personal');manager.searchParams.set('lang',document.documentElement.lang==='en'?'en':'sq');$('managePersonalCalendar').href=manager.href;$('managePersonalCalendar').hidden=false;}
  $('personalCalendarStatus').textContent=t(busy?'Duke përgatitur kalendarin…':stale?'Përzgjedhjet kanë ndryshuar. Përgatitni lidhjen përsëri dhe konfirmojeni në Google Calendar.':message||(!saved.length?'Shtoni orare ose aktivitete te “Orari im”, ose përgatitni një lidhje bosh për të zbrazur kalendarin e lidhur.':'Përgatitni lidhjen, pastaj konfirmoni lidhjen ose përditësimin në Google Calendar.'));
 }
 $('preparePersonalCalendar').onclick=async()=>{
  busy=true;render();
  try{
   const original=signature(),saved=[...context().saved],source=await load();
   if(!endpoint(source.config.endpoint)||!endpoint(source.config.syncEndpoint))throw Error('Calendar connection unavailable.');
   const profile=profileForSavedSchedules(saved,{...source,data:context().data}),token=encodeCalendarProfile(profile);
   if(signature()!==original){message='Përzgjedhjet kanë ndryshuar. Përgatitni lidhjen përsëri dhe konfirmojeni në Google Calendar.';return;}
   const feed=new URL(source.config.endpoint);feed.searchParams.set('schedule',token);
   const google=new URL(source.config.syncEndpoint);google.searchParams.set('schedule',token);google.searchParams.set('lang',document.documentElement.lang==='en'?'en':'sq');
   $('personalGoogleCalendar').href=google.href;$('personalAppleCalendar').href=feed.href.replace(/^https:/,'webcal:');$('personalCalendarAddress').value=feed.href;
   configuration=source.config;prepared=original;message='Lidhja u përgatit. Hapni Google Calendar dhe konfirmoni lidhjen. Përgatitja e lidhjes nuk krijon abonim.';
  }catch{message='Kalendari nuk u përgatit. Rifreskoni faqen dhe provoni përsëri.';prepared='';}
  finally{busy=false;render();}
 };
 $('copyPersonalCalendar').onclick=async()=>{const input=$('personalCalendarAddress');try{await navigator.clipboard.writeText(input.value);message='Adresa e kalendarit u kopjua.';}catch{input.focus();input.select();message='Kopjoni adresën e përzgjedhur të kalendarit.';}render();};
 root.addEventListener('toggle',()=>{if(root.open)render();});
 render();return {render};
}
