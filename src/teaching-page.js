import {bt as tt,initLanguage,getLanguage} from './booking-i18n.js';
import {GoogleAuthProvider,onAuthStateChanged,signInWithPopup,signOut} from 'firebase/auth';
import {doc,collection,getDoc,getDocs,query,where,orderBy} from 'firebase/firestore';
import {auth,db} from './firebase.js';
import {hasStaffAccess,setStaffNavigation} from '../public-schedule/staff-navigation.js';
import {DEPARTMENTS,canScheduleDepartment} from './teaching-model.js';
import {createTeachingActivity,setElectivePair,setTeachingAccess,saveTeachingSession,cancelTeachingSession} from './teaching-service.js';
import {weekDates} from '../public-schedule/booking-model.js';
import {formatDate,localDate} from '../public-schedule/dates.js';
import {selectPeriods,errorText} from './booking-ui.js';
import {SPECIAL_ROOMS} from './booking-resources.js';
let lastFeedback=null;
const displayError=error=>error?.code?errorText(error):error?.message||errorText(error);
const dateLabel=value=>formatDate(value,getLanguage());
const $=id=>document.getElementById(id),provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
let user,profile,term,settings,catalog,periods=[],activities=[],sessions=[],accounts=[],editing=null,busy=false,generation=0,panel='sessions',sessionsKey='',activitiesKey='';
const labelType=a=>tt(a.lessonType==='exercises'?'Ushtrime':'Ligjëratë')+' · '+tt(a.courseType==='elective'?'Zgjedhore':'Obligative');
const activityLabel=a=>a.title+' · '+labelType(a)+' · '+a.cohortName;
function message(text,error=false){lastFeedback={text,error};$('teaching-status').textContent=tt(text);$('teaching-status').className=error?'error':'ok';}
function options(id,rows,placeholder='Zgjidhni…'){
 const select=$(id),previous=select.value;select.replaceChildren();const initial=document.createElement('option');initial.value='';initial.textContent=tt(placeholder);select.append(initial);
 for(const [value,text] of rows){const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);}if(rows.some(([id])=>id===previous))select.value=previous;
}
function setBusy(value){busy=value;for(const button of document.querySelectorAll('#teaching-app button'))button.disabled=value;for(const select of document.querySelectorAll('#teaching-app select'))select.disabled=value;$('session-activity').disabled=value||Boolean(editing);}
async function task(work){if(busy)return;setBusy(true);message('');try{await work();}catch(error){message(displayError(error),true);}finally{setBusy(false);modeChanged();}}
async function confirm(text){$('teaching-confirm-text').textContent=tt(text);const dialog=$('teaching-confirm');dialog.showModal();return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true}));}
function switchPanel(next){
 if(['electives','access'].includes(next)&&profile?.canCancelAll!==true)next='sessions';
 panel=next;for(const node of document.querySelectorAll('[data-teaching-panel]'))node.hidden=node.dataset.teachingPanel!==panel;
 for(const button of document.querySelectorAll('[data-teaching-tab]'))button.setAttribute('aria-current',button.dataset.teachingTab===panel?'page':'false');
 $('teaching-title').textContent=tt({sessions:'Seancat mësimore',activities:'Aktivitetet mësimore',electives:'Lëndët zgjedhore',access:'Autorizimet e departamenteve'}[panel]);
 if(panel==='access'&&!accounts.length)void task(loadAccounts);
}
function cohortOptions(){
 const rows=Object.entries(term?.cohorts||{}).filter(([,c])=>c.departmentId===$('teaching-department').value).map(([id,c])=>[id,c.name]).sort((a,b)=>a[1].localeCompare(b[1],'sq'));
 options('activity-cohort',rows);options('pair-cohort',rows);if(rows.length){$('activity-cohort').value=rows[0][0];$('pair-cohort').value=rows[0][0];}
}
function renderActivities(){
 const rows=activities.map(a=>[a.id,activityLabel(a)]);options('session-activity',rows);if(rows.length&&!$('session-activity').value)$('session-activity').value=rows[0][0];activityChanged();renderPairs();
 const list=$('teaching-activities');list.replaceChildren();for(const activity of activities){const item=document.createElement('article');item.className='teaching-activity';const heading=document.createElement('h4');heading.textContent=activity.title;const detail=document.createElement('p');detail.textContent=[activity.cohortName,labelType(activity),...activity.teacherIds.map(id=>catalog.teachers[id]||id)].join(' · ');item.append(heading,detail);list.append(item);}if(!activities.length)list.textContent=tt('Nuk ka aktivitete për këtë departament.');
}
function activityChanged(){const activity=activities.find(a=>a.id===$('session-activity').value);$('session-activity-info').textContent=activity?[activity.cohortName,...activity.teacherIds.map(id=>catalog.teachers[id]||id),labelType(activity)].join(' · '):'';}
function renderPairs(){
 const rows=activities.filter(a=>a.cohortId===$('pair-cohort').value&&a.courseType==='elective').map(a=>[a.id,activityLabel(a)]);options('pair-first',rows);options('pair-second',rows);
 const list=$('teaching-pairs');list.replaceChildren();let count=0;for(const first of activities.filter(a=>a.cohortId===$('pair-cohort').value))for(const peerId of first.allowedPeerIds){const second=activities.find(a=>a.id===peerId);if(!second||first.id>=second.id)continue;count++;const item=document.createElement('article');item.className='teaching-pair';const text=document.createElement('p');text.textContent=first.title+' ↔ '+second.title+' · '+first.cohortName;const button=document.createElement('button');button.className='secondary';button.textContent=tt('Hiqni autorizimin');button.onclick=()=>task(async()=>{if(!await confirm('Të hiqet autorizimi për mbivendosjen e këtij çifti gjatë semestrit?'))return;await setElectivePair(db,first.id,second.id,false,user);await loadActivities(true);message('Autorizimi u hoq.');});item.append(text,button);list.append(item);}if(!count)list.textContent=tt('Nuk ka çifte të autorizuara për këtë grup.');
}
function resetSession(){editing=null;$('session-activity').disabled=busy;$('session-heading').textContent=tt('Rezervoni një seancë mësimore');$('session-save').textContent=tt('Rezervoni seancën');$('session-reset').hidden=true;$('session-editing').hidden=true;}
function modeChanged(){const online=$('session-mode').value==='online';$('session-room').disabled=busy||online;$('session-room').required=!online;$('session-link-field').hidden=!online;$('session-link').required=online;}
function editSession(booking){editing={id:booking.id,revision:booking.revision||0};$('session-activity').value=booking.teachingActivityId;$('session-activity').disabled=true;$('session-date').value=booking.date;$('session-room').value=booking.roomId;$('session-mode').value=booking.mode;$('session-link').value=booking.onlineUrl||'';$('session-from').value=booking.periodIds[0];$('session-through').value=booking.periodIds.at(-1);$('session-heading').textContent=tt('Redaktoni seancën mësimore');$('session-save').textContent=tt('Ruani ndryshimet');$('session-reset').hidden=false;$('session-editing').hidden=false;$('session-editing').textContent='Po redaktoni: '+booking.title;activityChanged();modeChanged();switchPanel('sessions');$('teaching-session-form').scrollIntoView({block:'start'});}
function renderSessions(){
 const list=$('teaching-sessions');list.replaceChildren();for(const booking of sessions){const item=document.createElement('article');item.className='teaching-session';item.dataset.sessionId=booking.id;const heading=document.createElement('h4');heading.textContent=booking.title;const time=document.createElement('p');time.textContent=dateLabel(booking.date)+' · '+(periods.find(p=>p.id===booking.periodIds[0])?.start||'')+'–'+(periods.find(p=>p.id===booking.periodIds.at(-1))?.end||'');const details=document.createElement('p');details.textContent=[booking.cohortName,booking.mode==='online'?'Online':catalog.rooms[booking.roomId],labelType(booking),...booking.teacherIds.map(id=>catalog.teachers[id]||id)].join(' · ');const edit=document.createElement('button');edit.textContent=tt('Redaktoni');edit.className='secondary';edit.onclick=()=>editSession(booking);const cancel=document.createElement('button');cancel.textContent=tt('Anuloni');cancel.className='secondary';cancel.onclick=()=>task(async()=>{if(!await confirm('Të anulohet seanca '+booking.title+' më '+dateLabel(booking.date)+'?'))return;await cancelTeachingSession(db,booking.id,user);await loadSessions(true);message('Seanca u anulua.');});const link=document.createElement('a'),url=new URL('https://filozofiku.github.io/');url.searchParams.set('date',booking.date);url.hash='orari/teachers/'+encodeURIComponent(catalog.teachers[booking.teacherIds[0]]||'');link.href=url.href;link.textContent=tt('Shihni në orar');link.target='_blank';link.rel='noopener';item.append(heading,time,details,edit,cancel,link);list.append(item);}if(!sessions.length)list.textContent=tt('Nuk ka seanca për javën e zgjedhur.');
}
async function loadActivities(force=false){
 const department=$('teaching-department').value,key=term.semesterId+'__'+department;if(!department){activities=[];renderActivities();return;}if(!force&&activitiesKey===key){renderActivities();return;}
 const current=generation;const snapshot=await getDocs(query(collection(db,'teachingActivities'),where('departmentId','==',department),where('semesterId','==',term.semesterId)));if(current!==generation)return;activities=snapshot.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.title.localeCompare(b.title,'sq'));activitiesKey=key;renderActivities();
}
async function loadSessions(force=false){
 const date=$('session-date').value,department=$('teaching-department').value;if(!date||!department)return;const dates=weekDates(date),key=department+'__'+dates[0];$('teaching-week').textContent=dateLabel(dates[0])+' – '+dateLabel(dates[6]);if(!force&&sessionsKey===key){renderSessions();return;}
 const current=generation,snapshot=await getDocs(query(collection(db,'reservations'),where('eventType','==','Mësim'),where('departmentId','==',department),where('date','>=',dates[0]),where('date','<=',dates[6]),orderBy('date','asc')));if(current!==generation)return;sessions=snapshot.docs.map(d=>({id:d.id,...d.data()})).filter(b=>b.semesterId===term.semesterId);sessionsKey=key;renderSessions();
}
async function loadDepartment(force=false){resetSession();cohortOptions();await Promise.all([loadActivities(force),loadSessions(force)]);}
async function loadAccounts(){
 if(profile.canCancelAll!==true)return;const version=generation;const snapshot=await getDocs(query(collection(db,'users'),where('active','==',true)));if(version!==generation)return;accounts=snapshot.docs.map(d=>({id:d.id,...d.data()}));options('access-user',accounts.map(a=>[a.id,a.email||a.bookingName||a.id]));options('access-department',Object.entries(DEPARTMENTS));accessChanged();
}
function accessChanged(){const account=accounts.find(a=>a.id===$('access-user').value);$('access-current').textContent=account?('Aktualisht: '+(account.departmentRole?account.departmentRole+' · '+(account.teachingDepartmentIds||[]).map(id=>DEPARTMENTS[id]).join(', '):'Pa autorizim departamenti')):'';if(account?.teachingDepartmentIds?.length)$('access-department').value=account.teachingDepartmentIds[0];if(account?.departmentRole)$('access-role').value=account.departmentRole;}
$('teaching-sign-in').onclick=()=>signInWithPopup(auth,provider).catch(error=>message(displayError(error),true));$('logout').onclick=()=>signOut(auth);
for(const button of document.querySelectorAll('[data-teaching-tab]'))button.onclick=()=>switchPanel(button.dataset.teachingTab);
$('teaching-department').onchange=()=>task(()=>loadDepartment());$('session-activity').onchange=activityChanged;$('pair-cohort').onchange=renderPairs;$('session-mode').onchange=modeChanged;$('session-date').onchange=()=>task(()=>loadSessions());$('session-reset').onclick=resetSession;$('go-create-activity').onclick=event=>{event.preventDefault();switchPanel('activities');};$('teaching-refresh').onclick=()=>task(()=>loadDepartment(true));
$('teaching-teacher-search').oninput=()=>{const query=$('teaching-teacher-search').value.toLocaleLowerCase();for(const row of $('teaching-teachers').children)row.hidden=!row.textContent.toLocaleLowerCase().includes(query);};
$('teaching-activity-form').onsubmit=event=>{event.preventDefault();void task(async()=>{const activity=await createTeachingActivity(db,{title:$('activity-title').value,cohortId:$('activity-cohort').value,lessonType:$('activity-lesson-type').value,courseType:$('activity-course-type').value,teacherIds:[...$('teaching-teachers').querySelectorAll('input:checked')].map(input=>input.value)},user);await loadActivities(true);$('session-activity').value=activity.id;activityChanged();$('activity-title').value='';switchPanel('sessions');message('Aktiviteti u shtua. Zgjidhni datën dhe orën për ta rezervuar.');});};
$('teaching-session-form').onsubmit=event=>{event.preventDefault();void task(async()=>{const periodIds=selectPeriods(periods,$('session-from').value,$('session-through').value);if(!await confirm('Të ruhet kjo seancë vetëm për datën '+dateLabel($('session-date').value)+'?'))return;await saveTeachingSession(db,{teachingActivityId:$('session-activity').value,date:$('session-date').value,roomId:$('session-room').value,periodIds,mode:$('session-mode').value,onlineUrl:$('session-link').value},user,editing);resetSession();await loadSessions(true);message('Seanca u ruajt dhe u publikua në orar.');});};
$('teaching-pair-form').onsubmit=event=>{event.preventDefault();void task(async()=>{await setElectivePair(db,$('pair-first').value,$('pair-second').value,true,user);await loadActivities(true);message('Çifti u autorizua për të gjithë semestrin. Rezervoni oraret përkatëse te seancat mësimore.');});};
$('access-user').onchange=accessChanged;$('teaching-access-form').onsubmit=event=>{event.preventDefault();void task(async()=>{await setTeachingAccess(db,$('access-user').value,$('access-department').value,$('access-role').value,user);await loadAccounts();message('Autorizimi u ruajt. Përdoruesi duhet ta rifreskojë faqen.');});};$('access-remove').onclick=()=>task(async()=>{if(!await confirm('Të hiqet autorizimi i departamentit për këtë llogari?'))return;await setTeachingAccess(db,$('access-user').value,'','',user);await loadAccounts();message('Autorizimi u hoq.');});
initLanguage(()=>{auth.languageCode=getLanguage();provider.setCustomParameters({prompt:'select_account',hl:getLanguage()});if(term&&catalog){renderActivities();renderSessions();switchPanel(panel);$('teaching-semester').textContent=dateLabel(term.startDate)+' – '+dateLabel(term.endDate);}if(lastFeedback)message(lastFeedback.text,lastFeedback.error);});
onAuthStateChanged(auth,async value=>{
 const current=++generation;user=value;profile=null;activities=[];sessions=[];accounts=[];activitiesKey='';sessionsKey='';$('teaching-app').hidden=true;options('access-user',[]);$('access-current').textContent=tt('');if($('teaching-confirm').open){$('teaching-confirm').returnValue='cancel';$('teaching-confirm').close();}$('teaching-login').hidden=Boolean(value);setStaffNavigation(false);if(!value)return;
 try{
  const record=await getDoc(doc(db,'users',value.uid));if(current!==generation)return;profile=record.data();if(!hasStaffAccess(profile))throw Error('Llogaria juaj nuk është e miratuar për rezervime.');
  user={uid:value.uid,displayName:profile.bookingName||value.displayName||'Mësimdhënës',email:value.email};setStaffNavigation(true,value.email,profile.canCancelAll===true,Boolean(profile.departmentRole));
  const departments=Object.entries(DEPARTMENTS).filter(([id])=>canScheduleDepartment(profile,id));if(!departments.length)throw Error('Kontaktoni përdoruesin me autorizim të lartë për autorizimin e departamentit.');
  const [configSnap,settingsSnap,catalogSnap,periodSnap]=await Promise.all([getDoc(doc(db,'teachingConfig','current')),getDoc(doc(db,'settings','control')),getDoc(doc(db,'resourceCatalog','current')),getDocs(collection(db,'periods'))]);if(current!==generation)return;
  term=configSnap.data();settings=settingsSnap.data();catalog=catalogSnap.data();periods=periodSnap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.start.localeCompare(b.start));
  if(!term?.enabled||term.regularClassesVersion!==(settings?.regularClassesVersion||''))throw Error('Planifikimi i mësimit nuk është aktivizuar për semestrin. Kontaktoni administratorin.');
  $('teaching-semester').textContent=dateLabel(term.startDate)+' – '+dateLabel(term.endDate);$('teaching-scope').textContent=tt(profile.canCancelAll?'Mund të menaxhoni të gjitha departamentet.':'Mund të menaxhoni vetëm departamentin e autorizuar.');
  for(const node of document.querySelectorAll('[data-teaching-admin]'))node.hidden=profile.canCancelAll!==true;
  options('teaching-department',departments);$('teaching-department').value=departments[0][0];options('session-from',periods.map(p=>[p.id,p.start]));options('session-through',periods.map(p=>[p.id,p.end]));$('session-from').value=periods[0]?.id||'';$('session-through').value=periods[0]?.id||'';
  options('session-room',Object.entries(catalog.rooms).filter(([id])=>profile.canCancelAll||!SPECIAL_ROOMS.includes(id)).sort((a,b)=>a[1].localeCompare(b[1],'sq')));$('session-date').min=term.startDate;$('session-date').max=term.endDate;$('session-date').value=[term.startDate,localDate(),term.endDate].sort()[1];
  const teachers=$('teaching-teachers');teachers.replaceChildren();for(const [id,name] of Object.entries(catalog.teachers).sort((a,b)=>a[1].localeCompare(b[1],'sq'))){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=id;label.append(input,document.createTextNode(name));teachers.append(label);}
  $('teaching-app').hidden=false;await loadDepartment();switchPanel(new URLSearchParams(location.search).get('panel')||'sessions');
  const requestedActivity=new URLSearchParams(location.search).get('activity');if(requestedActivity&&activities.some(a=>a.id===requestedActivity)){$('session-activity').value=requestedActivity;activityChanged();}
  const sessionId=new URLSearchParams(location.search).get('session');if(sessionId){const snapshot=await getDoc(doc(db,'reservations',sessionId));if(snapshot.exists()&&canScheduleDepartment(profile,snapshot.data().departmentId)){$('teaching-department').value=snapshot.data().departmentId;await loadDepartment();editSession({id:snapshot.id,...snapshot.data()});}}
  if(!settings.bookingOpen)message('Rezervimet janë pezulluar. Mund të shikoni aktivitetet dhe autorizimet.',true);else message('');
 }catch(error){if(current===generation)message(displayError(error),true);}
});
