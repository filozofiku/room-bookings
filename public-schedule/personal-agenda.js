import {isExam} from './exams.js';
import {dayIndex,reservationEvents} from './booking-model.js';
import {markClassCancellation} from './regular-classes.js';
import {resolveSelectedClass} from './activity-selections.js';
import {teachingActive} from './semester.js';

const clean=value=>String(value||'').normalize('NFC').replace(/\s+/g,' ').trim();
const people=value=>[...new Set(String(value||'').split(/\s+·\s+/).map(clean).filter(Boolean))].sort();
export function regularKey(event){
 return JSON.stringify([event.d,event.s,event.e,clean(event.t),clean(event.a),clean(event.r),...(!clean(event.r)?[people(event.p),people(event.g)]:[])]);
}
export function activityKey(event){return event.booking?JSON.stringify(['booking',event.id,event.s,event.e]):JSON.stringify(['class',event.date,regularKey(event)]);}
export function deduplicateActivities(events){
 const result=new Map();
 for(const event of events){
  const key=activityKey(event);let existing=result.get(key);
  if(!existing&&!event.booking&&!clean(event.r)){
   const base=e=>JSON.stringify([e.date,e.d,e.s,e.e,clean(e.t),clean(e.a)]);
   existing=[...result.values()].find(e=>!e.booking&&!clean(e.r)&&base(e)===base(event)&&(people(e.p).some(n=>people(event.p).includes(n))||people(e.g).some(n=>people(event.g).includes(n))));
  }
  if(!existing){result.set(key,{...event,savedSources:[...(event.savedSources||[])]});continue;}
  const sources=new Map([...existing.savedSources,...(event.savedSources||[])].map(s=>[JSON.stringify([s.kind,s.name]),s]));
  existing.savedSources=[...sources.values()];
  // Teacher exports contain one teacher's name; a room/group export may list
  // the other co-teachers. Preserve all of them on the combined card.
  if(!event.booking){existing.p=[...new Set([...people(existing.p),...people(event.p)])].sort().join(' · ');existing.g=[...new Set([...people(existing.g),...people(event.g)])].sort().join(' · ');}
  if(event.cancelled)Object.assign(existing,{cancelled:true,regularClassId:event.regularClassId,cancellationReason:event.cancellationReason,moveReservationId:event.moveReservationId});
 }
 return [...result.values()].sort((a,b)=>(a.date||'').localeCompare(b.date||'')||a.d-b.d||a.s-b.s||String(a.t).localeCompare(String(b.t))||activityKey(a).localeCompare(activityKey(b)));
}
export function combinedAgenda(saved,data,{dates,days={},rows=[],ready=false}={}){
 const events=[];
 for(const item of saved){
  if(item.kind==='exams'){
   if(ready)events.push(...reservationEvents(rows.filter(row=>isExam(row)&&row.groupIds?.includes(item.groupId)),null,dates,data.days,data.times,'reservations').map(event=>({...event,savedSources:[item]})));
   continue;
  }
  if(item.kind==='activities'){
   if(item.booking){if(ready)events.push(...reservationEvents(rows.filter(row=>row.id===item.id),null,dates,data.days,data.times,'reservations').map(e=>({...e,savedSources:[item]})));continue;}
   const lesson=resolveSelectedClass(item,data);if(!lesson)continue;
   for(const date of dates){
    const known=Object.hasOwn(days,date),day=days[date];
    if(!teachingActive(date,day)||ready&&known&&!day||lesson.d!==dayIndex(data.days,new Date(date+'T12:00:00Z').getUTCDay()))continue;
    const source=lesson.savedSources?.[0]||item.source;
    events.push({...markClassCancellation(lesson,day,data.times,source.kind,source.name),date,savedSources:[item]});
   }
   continue;
  }
  const entity=data[item.kind]?.find(e=>e.n===item.name);if(!entity)continue;
  const savedSources=[item];
  for(const date of dates){
   const known=Object.hasOwn(days,date),day=days[date];
   if(!teachingActive(date,day)||ready&&known&&!day)continue;
   const d=dayIndex(data.days,new Date(date+'T12:00:00Z').getUTCDay());
   for(const event of entity.e.filter(e=>e.d===d))events.push({...markClassCancellation(event,day,data.times,item.kind,item.name),date,savedSources});
  }
  if(ready)events.push(...reservationEvents(rows,item.name,dates,data.days,data.times,item.kind).map(e=>({...e,savedSources})));
 }
 return deduplicateActivities(events);
}
export function allRegularActivities(data){
 return deduplicateActivities(['rooms','teachers','subgroups'].flatMap(kind=>(data[kind]||[]).flatMap(entity=>entity.e.map(e=>({...e,savedSources:[{kind,name:entity.n}]})))));
}
