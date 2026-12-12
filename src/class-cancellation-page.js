import {collection,doc,getDoc,getDocs,query,where,onSnapshot} from 'firebase/firestore';
import {setClassCancelled,classCancellationReasonError} from './class-cancellations.js';
import {formatDate,localDate} from '../public-schedule/dates.js';
import {weekDates} from '../public-schedule/booking-model.js';
import {inlineCalendar} from '../public-schedule/date-picker.js';
import {errorText} from './booking-ui.js';

export function createClassCancellationPage(db,user,profile,settings,bt,getLanguage){
 const $=id=>document.getElementById(id);
 let lessons=[],days=new Map(),stops=[],disposed=false,generation=0,busy=false,confirmation=null,weekError='';
 let loadGeneration=0,loading=false,teachers=null,subscribedWeek='',loadError='';
 const lessonCache=new Map();
 const elevated=profile.canCancelAll===true,teacher=$('class-teacher');
 $('class-teacher-field').hidden=!elevated;
 const input=$('class-week'),list=$('class-list'),feedback=$('class-feedback');
 const reason=$('class-cancellation-reason');
 const validateReason=()=>reason.setCustomValidity(reason.disabled?'':bt(classCancellationReasonError(reason.value)));
 reason.oninput=validateReason;
 input.min=settings.startDate;input.max=settings.endDate;
 input.value=[settings.startDate,localDate(),settings.endDate].sort()[1];
 const calendar=inlineCalendar(input,{language:getLanguage});
 const writeMessage=(text,error=false)=>{feedback.textContent=bt(text);feedback.className=error?'error':'ok';};
 function render(){
  if(disposed)return;
  calendar.render();list.replaceChildren();
  const dates=weekDates(input.value);
  $('class-week-range').textContent=`${formatDate(dates[0],getLanguage())} – ${formatDate(dates[6],getLanguage())}`;
  $('class-previous').disabled=dates[0]<=settings.startDate;
  $('class-next').disabled=dates[6]>=settings.endDate;
  teacher.disabled=busy||loading;
  if(loading){list.textContent=bt('Duke ngarkuar…');return;}
  if(elevated&&!teacher.value){list.textContent=bt('Zgjidhni mësimdhënësin për të parë mësimin e planifikuar.');return;}
  if(!elevated&&!profile.teacherIds?.length){list.textContent=bt('Llogaria juaj nuk ka mësim të rregullt të lidhur. Nëse kjo nuk është e saktë, kontaktoni administratorin.');return;}
  if(loadError||weekError){list.textContent=bt(loadError||weekError);return;}
  if(dates.some(date=>date>=settings.startDate&&date<=settings.endDate&&!days.has(date))){list.textContent=bt('Duke ngarkuar…');return;}
  let count=0;
  for(const date of dates){
   const day=days.get(date);if(!day?.fetActive)continue;
   const selected=lessons.filter(lesson=>lesson.weekday===String(day.weekday)).sort((a,b)=>a.publicInfo.start.localeCompare(b.publicInfo.start));
   if(!selected.length)continue;
   const section=document.createElement('section'),heading=document.createElement('h3');heading.textContent=formatDate(date,getLanguage());section.append(heading);
   for(const lesson of selected){
    count++;const cancelled=Boolean(day.cancelledClasses?.[lesson.id]),info=lesson.publicInfo;
    const card=document.createElement('article');card.className='regular-class-card'+(cancelled?' cancelled-class':'');card.dataset.classId=lesson.id;card.dataset.date=date;
    const title=document.createElement('h4');title.textContent=info.subject;
    const details=document.createElement('p');details.textContent=`${info.start}–${info.end} · ${info.room||bt('Pa sallë')}`;
    const groups=document.createElement('p');groups.textContent=info.groups.map(name=>name.replace(/\s+Automatic (?:Group )?Automatic Subgroup$/i,'').replace(/\s+Automatic Subgroup$/i,'')).join(', ');
    const status=document.createElement('strong');status.className='class-status';status.textContent=bt(cancelled?'Anuluar':'Mësim i planifikuar');
    const button=document.createElement('button');button.type='button';button.className=cancelled?'secondary':'danger';button.textContent=bt(cancelled?'Riktheni mësimin':'Anuloni mësimin');button.disabled=busy||!settings.bookingOpen;
    button.onclick=()=>{
     reason.value='';reason.setCustomValidity('');confirmation={lesson,date,cancelled:!cancelled};renderConfirmation();$('class-change-dialog').showModal();
    };
    card.append(title,details,groups);
    const cancellationReason=day.cancelledClasses?.[lesson.id]?.reason;
    if(cancelled&&cancellationReason){const note=document.createElement('p');note.className='class-cancellation-reason';note.textContent=`${bt('Arsyeja e anulimit')}: ${cancellationReason}`;card.append(note);}
    card.append(status,button);
    if(!cancelled){const move=document.createElement('a');move.className='makeup-link';move.textContent=bt('Zhvendosni mësimin');move.href=location.pathname+'?'+new URLSearchParams({section:'booking',move:lesson.id,'original-date':date});card.append(move);}
    if(cancelled&&day.cancelledClasses[lesson.id].moveReservationId){status.textContent=bt('Mësim i zhvendosur');const moved=document.createElement('a');moved.className='makeup-link';moved.href=location.pathname+'?'+new URLSearchParams({section:'my-reservations',reference:'R-'+day.cancelledClasses[lesson.id].moveReservationId});moved.textContent=bt('Hapni rezervimin zëvendësues');card.append(moved);}
    if(cancelled){const makeup=document.createElement('a');makeup.className='makeup-link';makeup.textContent=bt('Planifikoni zëvendësimin e mësimit');
      makeup.href=location.pathname+'?'+new URLSearchParams({makeup:lesson.id,'original-date':date,section:'booking'});card.append(makeup);}
    section.append(card);
   }list.append(section);
  }
  if(!count)list.textContent=bt(elevated?'Mësimdhënësi i zgjedhur nuk ka mësim të planifikuar këtë javë.':'Këtë javë nuk keni mësim të planifikuar.');
 }
 function renderConfirmation(){
  if(!confirmation)return;
  const {lesson,date,cancelled}=confirmation;
  $('class-change-heading').textContent=bt(cancelled?'Konfirmoni anulimin e mësimit':'Konfirmoni rikthimin e mësimit');
  $('class-change-summary').textContent=[lesson.publicInfo.subject,`${formatDate(date,getLanguage())} · ${lesson.publicInfo.start}–${lesson.publicInfo.end}`,lesson.publicInfo.room||bt('Pa sallë'),...(elevated?[lesson.publicInfo.teachers.join(', ')]:[])].join('\n');
  $('class-change-note').textContent=bt(cancelled?'Anulohet vetëm kjo datë. Ora mbetet e dukshme në orar dhe burimet lirohen.':'Mësimi rikthehet vetëm nëse salla, grupet dhe mësimdhënësi janë ende të lirë.');
  $('class-confirm-change').textContent=bt(cancelled?'Anuloni mësimin':'Riktheni mësimin');
  $('class-cancellation-reason-field').hidden=!cancelled;
  reason.disabled=!cancelled;reason.required=cancelled;
  if(reason.validationMessage)validateReason();
 }
 async function selectWeek({force=false}={}){
  const dates=weekDates(input.value).filter(date=>date>=settings.startDate&&date<=settings.endDate);
  const scope=elevated?Boolean(teacher.value):Boolean(profile.teacherIds?.length);
  const key=scope?dates.join(','):'';
  if(!force&&key===subscribedWeek&&stops.length){render();return;}
  const current=++generation;stops.forEach(stop=>stop());stops=[];days.clear();weekError='';render();
  subscribedWeek=key;
  if(!scope)return;
  for(const date of dates){
   stops.push(onSnapshot(doc(db,'calendarDays',date),{includeMetadataChanges:true},snap=>{
    if(disposed||current!==generation)return;
    if(snap.metadata.fromCache){days.delete(date);render();return;}
    days.set(date,snap.exists()?snap.data():null);render();
   },()=>{if(disposed||current!==generation)return;weekError='Të dhënat nuk u ngarkuan. Provoni rifreskimin.';render();}));
  }
 }
 const move=offset=>{const next=new Date(weekDates(input.value)[0]+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+offset*7);input.value=[settings.startDate,next.toISOString().slice(0,10),settings.endDate].sort()[1];selectWeek();};
 input.onchange=()=>selectWeek();teacher.onchange=()=>load();$('class-previous').onclick=()=>move(-1);$('class-next').onclick=()=>move(1);$('class-refresh').onclick=()=>load({refresh:true});
 $('class-change-form').onsubmit=async event=>{
  event.preventDefault();if(event.submitter?.value!=='confirm'){confirmation=null;$('class-change-dialog').close();return;}
  if(confirmation?.cancelled){validateReason();if(!reason.reportValidity())return;}
  const cancellationReason=reason.value.trim();
  const action=confirmation;confirmation=null;$('class-change-dialog').close();if(!action||busy)return;
  busy=true;writeMessage('Duke ruajtur…');render();
  try{await setClassCancelled(db,action.lesson.id,action.date,action.cancelled,user,cancellationReason);if(!disposed)writeMessage(action.cancelled?'Mësimi u anulua për datën e zgjedhur.':'Mësimi u rikthye për datën e zgjedhur.');}
  catch(error){if(!disposed)writeMessage(errorText(error),true);}
  finally{busy=false;render();}
 };
 async function load({refresh=false}={}){
  if(disposed)return;const current=++loadGeneration;loading=true;loadError='';lessons=[];writeMessage('');render();
  try{
   if(refresh)lessonCache.clear();
   if(elevated&&!teachers){
    const snapshot=await getDoc(doc(db,'resourceCatalog','current'));
    if(disposed||current!==loadGeneration)return;
    teachers=snapshot.data()?.teachers||{};
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=bt('Zgjidhni mësimdhënësin');teacher.replaceChildren(placeholder);
    for(const [id,name] of Object.entries(teachers).sort((a,b)=>a[1].localeCompare(b[1],'sq'))){const option=document.createElement('option');option.value=id;option.textContent=name;teacher.append(option);}
    teacher.value=(profile.teacherIds||[]).find(id=>teachers[id])||'';
   }
   const ids=elevated?(teacher.value?[teacher.value]:[]):[...new Set(profile.teacherIds||[])];
   const cacheKey=[...ids].sort().join(',');
   if(lessonCache.has(cacheKey))lessons=lessonCache.get(cacheKey);
   else{
    const snapshots=await Promise.all(ids.map(id=>getDocs(query(collection(db,'regularClasses'),where('teacherIds','array-contains',id)))));
    if(disposed||current!==loadGeneration)return;
    lessons=[...new Map(snapshots.flatMap(s=>s.docs).map(doc=>[doc.id,{id:doc.id,...doc.data()}])).values()];
    lessonCache.set(cacheKey,lessons);
   }
   loading=false;
   if(!settings.bookingOpen)writeMessage('Rezervimet janë pezulluar.',true);
   await selectWeek({force:refresh});
  }catch(error){if(!disposed&&current===loadGeneration){loading=false;loadError='Të dhënat nuk u ngarkuan. Provoni rifreskimin.';writeMessage(errorText(error),true);render();}}
 }
 return {load,render(){render();renderConfirmation();if(teacher.options[0])teacher.options[0].textContent=bt('Zgjidhni mësimdhënësin');feedback.textContent=bt(feedback.textContent);},dispose(){disposed=true;generation++;loadGeneration++;stops.forEach(stop=>stop());lessonCache.clear();calendar.destroy();confirmation=null;if($('class-change-dialog').open)$('class-change-dialog').close();list.replaceChildren();}};
}
