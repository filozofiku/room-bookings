import {bt as tt,initLanguage,getLanguage} from './booking-i18n.js';
import {GoogleAuthProvider,onAuthStateChanged,signInWithPopup,signOut} from 'firebase/auth';
import {doc,collection,getDoc,getDocs,query,where} from 'firebase/firestore';
import {auth,db} from './firebase.js';
import {hasStaffAccess,setStaffNavigation} from '../public-schedule/staff-navigation.js';
import {DEPARTMENTS,canScheduleDepartment} from './teaching-model.js';
import {createTeachingActivity,setElectivePair,setTeachingAccess} from './teaching-service.js';
import {eventLanes,bookingText} from '../public-schedule/booking-model.js';
import {errorText} from './booking-ui.js';
import {PLANNING_WEEKDAYS,planningRoomAllowed,minutes,planningCohorts,electivePlanningActivities} from './teaching-plan-model.js';
import {saveTeachingPlanSession,cancelTeachingPlanSession} from './teaching-plan-service.js';
let lastFeedback=null;
const displayError=error=>error?.code?errorText(error):error?.message||errorText(error);
const weekdayLabel=value=>tt(PLANNING_WEEKDAYS[value]||'');
const $=id=>document.getElementById(id),provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
let user,profile,term,catalog,periods=[],activities=[],sessions=[],accounts=[],editing=null,busy=false,generation=0,panel='sessions',sessionsKey='',activitiesKey='';
const labelType=a=>tt(a.lessonType==='exercises'?'Ushtrime':'Ligjëratë')+' · '+tt(a.courseType==='elective'?'Zgjedhore':'Obligative');
const activityTitle=a=>bookingText(a,getLanguage()).title;
const activityLabel=a=>activityTitle(a)+' · '+labelType(a)+' · '+a.cohortName;
function message(text,error=false){lastFeedback={text,error};$('teaching-status').textContent=tt(text);$('teaching-status').className=error?'error':'ok';}
function options(id,rows,placeholder='Zgjidhni…'){
 const select=$(id),previous=select.value;select.replaceChildren();const initial=document.createElement('option');initial.value='';initial.textContent=tt(placeholder);select.append(initial);
 for(const [value,text] of rows){const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);}if(rows.some(([id])=>id===previous))select.value=previous;
}
function setBusy(value){busy=value;for(const button of document.querySelectorAll('#teaching-app button'))button.disabled=value;for(const select of document.querySelectorAll('#teaching-app select'))select.disabled=value;$('session-activity').disabled=value||Boolean(editing);syncPairControls();}
async function task(work){if(busy)return;setBusy(true);message('');try{await work();}catch(error){message(displayError(error),true);}finally{setBusy(false);}}
async function confirm(text){$('teaching-confirm-text').textContent=tt(text);const dialog=$('teaching-confirm');dialog.showModal();return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true}));}
function switchPanel(next){
 if(['electives','access'].includes(next)&&profile?.canCancelAll!==true)next='sessions';
 panel=next;for(const node of document.querySelectorAll('[data-teaching-panel]'))node.hidden=node.dataset.teachingPanel!==panel;
 for(const button of document.querySelectorAll('[data-teaching-tab]'))button.setAttribute('aria-current',button.dataset.teachingTab===panel?'page':'false');
 $('teaching-title').textContent=tt({sessions:'Seancat mësimore',activities:'Aktivitetet mësimore',electives:'Lëndët zgjedhore',access:'Autorizimet e departamenteve'}[panel]);
 if(panel==='access'&&!accounts.length)void task(loadAccounts);
}
function cohortOptions(){
 const rows=Object.entries(planningCohorts(term?.cohorts)).filter(([,c])=>c.departmentId===$('teaching-department').value).map(([id,c])=>[id,c.name]).sort((a,b)=>a[1].localeCompare(b[1],'sq'));
 options('activity-cohort',rows);if(rows.length)$('activity-cohort').value=rows[0][0];activityCohortChanged();
}
function activityCohortChanged(){const cohort=term?.cohorts?.[$('activity-cohort').value];$('activity-cohort-info').textContent=cohort?tt(cohort.parentCohortId?'Përfshin vetëm nëngrupin e përzgjedhur.':'Përfshin të gjithë studentët e këtij viti.'):'';}
function renderActivities(){
 const rows=activities.map(a=>[a.id,activityLabel(a)]);options('session-activity',rows);if(rows.length&&!$('session-activity').value)$('session-activity').value=rows[0][0];activityChanged();renderPairs();
 const list=$('teaching-activities');list.replaceChildren();for(const activity of activities){const item=document.createElement('article');item.className='teaching-activity';const heading=document.createElement('h4');heading.textContent=activityTitle(activity);const detail=document.createElement('p');detail.textContent=[activity.cohortName,labelType(activity),...activity.teacherIds.map(id=>catalog.teachers[id]||id)].join(' · ');item.append(heading,detail);list.append(item);}if(!activities.length)list.textContent=tt('Nuk ka aktivitete për këtë departament.');
}
function activityChanged(){const activity=activities.find(a=>a.id===$('session-activity').value);$('session-activity-info').textContent=activity?[activity.cohortName,...activity.teacherIds.map(id=>catalog.teachers[id]||id),labelType(activity)].join(' · '):'';}
function pairActivities(){return electivePlanningActivities(activities,$('pair-cohort').value);}
function syncPairControls(){const eligible=pairActivities(),first=$('pair-first').value,second=$('pair-second').value;$('pair-first').disabled=busy||eligible.length<2;$('pair-second').disabled=busy||!first;$('teaching-pair-form').querySelector('button[type="submit"]').disabled=busy||!first||!second||first===second;}
function renderPairChoices(){const eligible=pairActivities();options('pair-first',eligible.map(a=>[a.id,activityLabel(a)]));options('pair-second',eligible.filter(a=>a.id!==$('pair-first').value).map(a=>[a.id,activityLabel(a)]));syncPairControls();}
function renderPairs(){
 const cohorts=Object.entries(planningCohorts(term?.cohorts)).filter(([,c])=>c.departmentId===$('teaching-department').value).filter(([id])=>electivePlanningActivities(activities,id).length>=2).map(([id,c])=>[id,c.name]).sort((a,b)=>a[1].localeCompare(b[1],'sq'));
 options('pair-cohort',cohorts);if(cohorts.length&&!$('pair-cohort').value)$('pair-cohort').value=cohorts[0][0];renderPairChoices();
 const eligible=pairActivities(),list=$('teaching-pairs');list.replaceChildren();let count=0;for(const first of eligible)for(const peerId of first.allowedPeerIds){const second=eligible.find(a=>a.id===peerId);if(!second||first.id>=second.id)continue;count++;const item=document.createElement('article');item.className='teaching-pair';const text=document.createElement('p');text.textContent=activityTitle(first)+' ↔ '+activityTitle(second)+' · '+first.cohortName;const button=document.createElement('button');button.className='secondary';button.textContent=tt('Hiqni autorizimin');button.onclick=()=>task(async()=>{if(!await confirm('Të hiqet autorizimi për mbivendosjen e këtij çifti gjatë semestrit?'))return;await setElectivePair(db,first.id,second.id,false,user);await loadActivities(true);message('Autorizimi u hoq.');});item.append(text,button);list.append(item);}if(!count)list.textContent=tt('Nuk ka çifte të autorizuara për këtë grup.');
}
function resetSession(){editing=null;$('session-activity').disabled=busy;$('session-heading').textContent=tt('Planifikoni një seancë mësimore');$('session-save').textContent=tt('Ruani në planifikim');$('session-reset').hidden=true;$('session-editing').hidden=true;}
function roomChanged(){
 options('session-room',Object.entries(catalog.rooms).filter(([id])=>planningRoomAllowed(term,id,$('session-weekday').value)).sort((a,b)=>a[1].localeCompare(b[1],'sq')));
 $('session-room-note').textContent=tt($('session-weekday').value==='1'?'Salla 02 nuk është në dispozicion të hënën. Salla 102 nuk përfshihet në planifikim.':'Salla 102 nuk përfshihet në planifikim.');
}
function durationChanged(){
 options('session-from',periods.filter(p=>term.durationPeriods[p.id+'__'+$('session-duration').value]).map(p=>[p.id,p.start]));
 if(!$('session-from').value)$('session-from').value=$('session-from').options[1]?.value||'';timeChanged();
}
function timeChanged(){const ids=term.durationPeriods[$('session-from').value+'__'+$('session-duration').value];$('session-time-note').textContent=ids?tt('Intervali i planifikuar')+': '+timeRange({periodIds:ids}):'';}
function timeRange(b){return (periods.find(p=>p.id===b.periodIds[0])?.start||'')+'–'+(periods.find(p=>p.id===b.periodIds.at(-1))?.end||'');}
function editSession(booking){editing={id:booking.id,revision:booking.revision||0};$('session-activity').value=booking.teachingActivityId;$('session-activity').disabled=true;$('session-weekday').value=booking.weekday;roomChanged();$('session-room').value=booking.roomId;$('session-duration').value=String(booking.academicHours);durationChanged();$('session-from').value=booking.periodIds[0];timeChanged();$('session-heading').textContent=tt('Redaktoni seancën mësimore');$('session-save').textContent=tt('Ruani ndryshimet');$('session-reset').hidden=false;$('session-editing').hidden=false;$('session-editing').textContent=tt('Po redaktoni')+': '+activityTitle(booking);activityChanged();switchPanel('sessions');renderSessions();$('teaching-session-form').scrollIntoView({block:'start'});}
function renderSessions(){
 $('teaching-week').textContent=weekdayLabel($('session-weekday').value);
 const list=$('teaching-sessions');list.replaceChildren();const selected=sessions.filter(b=>b.weekday===$('session-weekday').value).sort((a,b)=>a.periodIds[0].localeCompare(b.periodIds[0])||a.title.localeCompare(b.title,'sq'));
 for(const booking of selected){const item=document.createElement('article');item.className='teaching-session';item.dataset.sessionId=booking.id;const heading=document.createElement('h4');heading.textContent=activityTitle(booking);const time=document.createElement('p');time.textContent=weekdayLabel(booking.weekday)+' · '+timeRange(booking);const details=document.createElement('p');details.textContent=[booking.cohortName,catalog.rooms[booking.roomId],labelType(booking),...booking.teacherIds.map(id=>catalog.teachers[id]||id)].join(' · ');const edit=document.createElement('button');edit.textContent=tt('Redaktoni');edit.className='secondary';edit.onclick=()=>editSession(booking);const cancel=document.createElement('button');cancel.textContent=tt('Hiqni nga planifikimi');cancel.className='secondary';cancel.onclick=()=>task(async()=>{if(!await confirm('Të hiqet kjo seancë nga planifikimi?'))return;await cancelTeachingPlanSession(db,booking.id,user);await loadSessions(true);message('Seanca u hoq nga planifikimi.');});item.append(heading,time,details,edit,cancel);list.append(item);}
 if(!selected.length)list.textContent=tt('Nuk ka seanca të planifikuara për këtë ditë.');renderPreview();
}
function renderPreview(){
 const container=$('teaching-preview');container.replaceChildren();if(!sessions.length){container.textContent=tt('Shtoni aktivitetet dhe seancat për të ndërtuar planin javor.');return;}
 const timed=sessions.map(b=>({...b,s:minutes(periods.find(p=>p.id===b.periodIds[0]).start),e:minutes(periods.find(p=>p.id===b.periodIds.at(-1)).end)}));
 const first=Math.floor(Math.min(...timed.map(b=>b.s))/60)*60,last=Math.ceil(Math.max(...timed.map(b=>b.e))/60)*60,scale=1.5;
 const grid=document.createElement('div');grid.className='planning-week-grid';
 for(const [weekday,name] of Object.entries(PLANNING_WEEKDAYS)){
  const column=document.createElement('section'),heading=document.createElement('h4'),body=document.createElement('div');column.className='planning-day';column.dataset.weekday=weekday;heading.textContent=tt(name);body.className='planning-day-events';body.style.height=((last-first)*scale+24)+'px';
  for(let t=first;t<=last;t+=60){const tick=document.createElement('span');tick.className='planning-tick';tick.style.top=((t-first)*scale)+'px';tick.textContent=String(Math.floor(t/60)).padStart(2,'0')+':00';body.append(tick);}
  const items=timed.filter(b=>b.weekday===weekday),layouts=eventLanes(items);
  for(const b of items){const layout=layouts.get(b),card=document.createElement('button'),title=document.createElement('strong'),detail=document.createElement('span');card.type='button';card.className='planning-event';card.dataset.sessionId=b.id;card.style.top=((b.s-first)*scale+18)+'px';card.style.height=((b.e-b.s)*scale-3)+'px';card.style.left=`calc(${layout.lane/layout.count*100}% + 3px)`;card.style.width=`calc(${100/layout.count}% - 6px)`;title.textContent=activityTitle(b);detail.textContent=timeRange(b)+' · '+catalog.rooms[b.roomId];card.title=[activityTitle(b),b.cohortName,weekdayLabel(b.weekday),detail.textContent].join(' · ');card.setAttribute('aria-label',card.title);card.onclick=()=>editSession(b);card.append(title,detail);body.append(card);}
  column.append(heading,body);grid.append(column);
 }
 container.append(grid);
}
async function loadActivities(force=false){
 const department=$('teaching-department').value,key=term.semesterId+'__'+department;if(!department){activities=[];renderActivities();return;}if(!force&&activitiesKey===key){renderActivities();return;}
 const current=generation;const snapshot=await getDocs(query(collection(db,'teachingActivities'),where('departmentId','==',department),where('semesterId','==',term.semesterId)));if(current!==generation)return;activities=snapshot.docs.map(d=>({id:d.id,...d.data()})).filter(a=>Object.hasOwn(planningCohorts(term.cohorts),a.cohortId)).sort((a,b)=>a.title.localeCompare(b.title,'sq'));activitiesKey=key;renderActivities();
}
async function loadSessions(force=false){
 const department=$('teaching-department').value,key=term.semesterId+'__'+department;if(!department)return;if(!force&&sessionsKey===key){renderSessions();return;}
 const current=generation,snapshot=await getDocs(query(collection(db,'teachingPlans'),where('departmentId','==',department),where('semesterId','==',term.semesterId)));if(current!==generation)return;sessions=snapshot.docs.map(d=>({id:d.id,...d.data()}));sessionsKey=key;renderSessions();
}
async function loadDepartment(force=false){resetSession();cohortOptions();await Promise.all([loadActivities(force),loadSessions(force)]);}
async function loadAccounts(){
 if(profile.canCancelAll!==true)return;const version=generation;const snapshot=await getDocs(query(collection(db,'users'),where('active','==',true)));if(version!==generation)return;accounts=snapshot.docs.map(d=>({id:d.id,...d.data()}));options('access-user',accounts.map(a=>[a.id,a.email||a.bookingName||a.id]));options('access-department',Object.entries(DEPARTMENTS));accessChanged();
}
function accessChanged(){const account=accounts.find(a=>a.id===$('access-user').value);$('access-current').textContent=account?('Aktualisht: '+(account.departmentRole?account.departmentRole+' · '+(account.teachingDepartmentIds||[]).map(id=>DEPARTMENTS[id]).join(', '):'Pa autorizim departamenti')):'';if(account?.teachingDepartmentIds?.length)$('access-department').value=account.teachingDepartmentIds[0];if(account?.departmentRole)$('access-role').value=account.departmentRole;}
$('teaching-sign-in').onclick=()=>signInWithPopup(auth,provider).catch(error=>message(displayError(error),true));$('logout').onclick=()=>signOut(auth);
for(const button of document.querySelectorAll('[data-teaching-tab]'))button.onclick=()=>switchPanel(button.dataset.teachingTab);
$('teaching-department').onchange=()=>task(()=>loadDepartment());$('session-activity').onchange=activityChanged;$('activity-cohort').onchange=activityCohortChanged;$('pair-cohort').onchange=renderPairs;$('pair-first').onchange=renderPairChoices;$('pair-second').onchange=syncPairControls;$('session-weekday').onchange=()=>{roomChanged();renderSessions();};$('session-duration').onchange=durationChanged;$('session-from').onchange=timeChanged;$('session-reset').onclick=resetSession;$('go-create-activity').onclick=event=>{event.preventDefault();switchPanel('activities');};$('teaching-refresh').onclick=()=>task(()=>loadDepartment(true));
$('teaching-teacher-search').oninput=()=>{const query=$('teaching-teacher-search').value.toLocaleLowerCase();for(const row of $('teaching-teachers').children)row.hidden=!row.textContent.toLocaleLowerCase().includes(query);};
$('teaching-activity-form').onsubmit=event=>{event.preventDefault();void task(async()=>{const activity=await createTeachingActivity(db,{title:$('activity-title').value,titleEn:$('activity-title-en').value,cohortId:$('activity-cohort').value,lessonType:$('activity-lesson-type').value,courseType:$('activity-course-type').value,teacherIds:[...$('teaching-teachers').querySelectorAll('input:checked')].map(input=>input.value)},user);await loadActivities(true);$('session-activity').value=activity.id;activityChanged();$('activity-title').value='';$('activity-title-en').value='';switchPanel('sessions');message('Aktiviteti u shtua. Zgjidhni ditën dhe orën për ta planifikuar.');});};
$('teaching-session-form').onsubmit=event=>{event.preventDefault();void task(async()=>{if(!await confirm('Të ruhet kjo seancë në planifikimin për semestrin e ardhshëm?'))return;await saveTeachingPlanSession(db,{teachingActivityId:$('session-activity').value,weekday:$('session-weekday').value,roomId:$('session-room').value,startPeriodId:$('session-from').value,academicHours:Number($('session-duration').value)},user,editing);resetSession();await loadSessions(true);message('Seanca u ruajt në planifikim.');});};
$('teaching-pair-form').onsubmit=event=>{event.preventDefault();void task(async()=>{await setElectivePair(db,$('pair-first').value,$('pair-second').value,true,user);await loadActivities(true);message('Çifti u autorizua për të gjithë semestrin. Rezervoni oraret përkatëse te seancat mësimore.');});};
$('access-user').onchange=accessChanged;$('teaching-access-form').onsubmit=event=>{event.preventDefault();void task(async()=>{await setTeachingAccess(db,$('access-user').value,$('access-department').value,$('access-role').value,user);await loadAccounts();message('Autorizimi u ruajt. Përdoruesi duhet ta rifreskojë faqen.');});};$('access-remove').onclick=()=>task(async()=>{if(!await confirm('Të hiqet autorizimi i departamentit për këtë llogari?'))return;await setTeachingAccess(db,$('access-user').value,'','',user);await loadAccounts();message('Autorizimi u hoq.');});
initLanguage(()=>{auth.languageCode=getLanguage();provider.setCustomParameters({prompt:'select_account',hl:getLanguage()});if(term&&catalog){renderActivities();activityCohortChanged();roomChanged();durationChanged();renderSessions();switchPanel(panel);$('teaching-semester').textContent=tt(term.label||'Semestri i ardhshëm');}if(lastFeedback)message(lastFeedback.text,lastFeedback.error);});
onAuthStateChanged(auth,async value=>{
 const current=++generation;user=value;profile=null;activities=[];sessions=[];accounts=[];activitiesKey='';sessionsKey='';$('teaching-app').hidden=true;options('access-user',[]);$('access-current').textContent=tt('');if($('teaching-confirm').open){$('teaching-confirm').returnValue='cancel';$('teaching-confirm').close();}$('teaching-login').hidden=Boolean(value);setStaffNavigation(false);if(!value)return;
 try{
  const record=await getDoc(doc(db,'users',value.uid));if(current!==generation)return;profile=record.data();if(!hasStaffAccess(profile))throw Error('Llogaria juaj nuk është e miratuar për rezervime.');
  user={uid:value.uid,displayName:profile.bookingName||value.displayName||'Mësimdhënës',email:value.email};setStaffNavigation(true,value.email,profile.canCancelAll===true,Boolean(profile.departmentRole));
  const departments=Object.entries(DEPARTMENTS).filter(([id])=>canScheduleDepartment(profile,id));if(!departments.length)throw Error('Kontaktoni përdoruesin me autorizim të lartë për autorizimin e departamentit.');
  const [configSnap,catalogSnap,periodSnap]=await Promise.all([getDoc(doc(db,'teachingConfig','current')),getDoc(doc(db,'resourceCatalog','current')),getDocs(collection(db,'periods'))]);if(current!==generation)return;
  term=configSnap.data();catalog=catalogSnap.data();periods=periodSnap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.start.localeCompare(b.start));
  if(!term?.enabled||term.mode!=='planning')throw Error('Planifikimi i mësimit nuk është aktivizuar për semestrin. Kontaktoni administratorin.');
  $('teaching-semester').textContent=tt(term.label||'Semestri i ardhshëm');$('teaching-scope').textContent=tt(profile.canCancelAll?'Mund të menaxhoni të gjitha departamentet.':'Mund të menaxhoni vetëm departamentin e autorizuar.');
  for(const node of document.querySelectorAll('[data-teaching-admin]'))node.hidden=profile.canCancelAll!==true;
  options('teaching-department',departments);$('teaching-department').value=departments[0][0];options('session-weekday',Object.entries(PLANNING_WEEKDAYS).map(([id,name])=>[id,tt(name)]));$('session-weekday').value='1';roomChanged();durationChanged();
  const teachers=$('teaching-teachers');teachers.replaceChildren();for(const [id,name] of Object.entries(catalog.teachers).sort((a,b)=>a[1].localeCompare(b[1],'sq'))){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=id;label.append(input,document.createTextNode(name));teachers.append(label);}
  $('teaching-app').hidden=false;await loadDepartment();switchPanel(new URLSearchParams(location.search).get('panel')||'sessions');
  const requestedActivity=new URLSearchParams(location.search).get('activity');if(requestedActivity&&activities.some(a=>a.id===requestedActivity)){$('session-activity').value=requestedActivity;activityChanged();}
  const sessionId=new URLSearchParams(location.search).get('session');if(sessionId){const snapshot=await getDoc(doc(db,'teachingPlans',sessionId));if(snapshot.exists()&&snapshot.data().semesterId===term.semesterId&&canScheduleDepartment(profile,snapshot.data().departmentId)){$('teaching-department').value=snapshot.data().departmentId;await loadDepartment();editSession({id:snapshot.id,...snapshot.data()});}}
  message('');
 }catch(error){if(current===generation)message(displayError(error),true);}
});
