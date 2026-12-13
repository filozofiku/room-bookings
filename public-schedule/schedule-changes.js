import {activityKey} from './personal-agenda.js';
const STORAGE_KEY='faculty-schedule-observations-v1',MAX_ENTRIES=4,MAX_ACTIVITIES=1000;
const clean=value=>String(value||'').normalize('NFC').replace(/\s+/g,' ').trim();
export const selectionKey=saved=>JSON.stringify([...new Set(saved.map(s=>JSON.stringify([s.kind,s.name])))].sort());
export function activitySnapshot(event,times){
 return {key:activityKey(event),booking:Boolean(event.booking),id:event.id||'',date:event.date,title:clean(event.t),tag:clean(event.a),start:times[event.s],end:times[event.e],room:clean(event.r),teachers:clean(event.p),groups:clean(event.g),status:event.moveReservationId?'moved':event.cancelled?'cancelled':'scheduled',reason:event.cancellationReason||'',moveReservationId:event.moveReservationId||'',memberships:[...new Set((event.savedSources||[]).filter(s=>s.kind==='subgroups').map(s=>s.name))].sort(),target:event.savedSources?.[0]||null};
}
const series=s=>JSON.stringify([s.title,s.tag,s.teachers,s.groups,s.memberships||[]]);
const comparable=s=>JSON.stringify([s.title,s.date,s.start,s.end,s.room,s.teachers,s.groups,s.status,s.reason]);
export function compareSchedules(before,after,{replacements=[]}={}){
 const old=new Map(before.map(e=>[e.key,e])),current=new Map(after.map(e=>[e.key,e])),changes=[];
 const add=(a,b)=>{
  let kind=!a?'added':!b?'removed':b.status==='moved'?'moved':b.status==='cancelled'?'cancelled':a.status!=='scheduled'&&b.status==='scheduled'?'restored':a.date!==b.date||a.start!==b.start||a.end!==b.end?'rescheduled':a.room!==b.room?'room':'updated';
  let destination=b;
  if(b?.moveReservationId){const replacement=replacements.find(e=>e.id===b.moveReservationId);if(replacement)destination=replacement;}
  changes.push({kind,before:a||null,after:destination||null,source:b||a});
 };
 for(const [key,a] of old){const b=current.get(key);if(!b)continue;if(comparable(a)!==comparable(b))add(a,b);old.delete(key);current.delete(key);}
 // Reservation IDs survive room, title and time edits. Multiple disjoint runs
 // are paired only when there is exactly one possible match.
 const pairBy=key=>{
  const a=new Map(),b=new Map();
  for(const e of old.values()){const k=key(e);if(k==null)continue;if(!a.has(k))a.set(k,[]);a.get(k).push(e);}
  for(const e of current.values()){const k=key(e);if(k==null)continue;if(!b.has(k))b.set(k,[]);b.get(k).push(e);}
  for(const [k,values] of a){if(values.length!==1||b.get(k)?.length!==1)continue;const first=values[0],last=b.get(k)[0];if(comparable(first)!==comparable(last))add(first,last);old.delete(first.key);current.delete(last.key);}
 };
 pairBy(e=>e.booking?'booking:'+e.id:null);
 pairBy(e=>!e.booking?JSON.stringify([series(e),e.date,e.start,e.end]):null);
 pairBy(e=>!e.booking?JSON.stringify([series(e),e.date]):null);
 pairBy(e=>!e.booking?series(e):null);
 for(const e of old.values())add(e,null);
 for(const e of current.values()){
  if(e.booking&&changes.some(c=>c.source?.moveReservationId===e.id))continue;
  add(null,e);
 }
 return changes.sort((a,b)=>(a.after||a.before).date.localeCompare((b.after||b.before).date)||(a.after||a.before).start.localeCompare((b.after||b.before).start));
}
function read(storage){
 try{const raw=JSON.parse(storage.getItem(STORAGE_KEY));if(!raw||raw.version!==1||!Array.isArray(raw.entries))return [];return raw.entries.filter(e=>typeof e.scope==='string'&&typeof e.week==='string'&&Number.isFinite(e.at)&&Number.isFinite(new Date(e.at).getTime())&&Array.isArray(e.events)&&e.events.length<=MAX_ACTIVITIES&&e.events.every(s=>typeof s.key==='string'&&typeof s.title==='string'&&typeof s.date==='string'&&typeof s.start==='string'&&typeof s.end==='string')).slice(0,MAX_ENTRIES);}catch{return [];}
}
export function createScheduleObserver(storage){
 try{storage??=globalThis.localStorage;}catch{}
 const visits=new Map();let persisted=read(storage),lastWrite='';
 function observe({saved,week,events,verified,replacements=[],now=Date.now()}){
  if(!saved.length)return {state:'empty',changes:[]};
  if(!verified)return {state:'unverified',changes:[]};
  if(events.length>MAX_ACTIVITIES)return {state:'large',changes:[]};
  const scope=selectionKey(saved),key=JSON.stringify([scope,week]);
  if(!visits.has(key))visits.set(key,persisted.find(e=>e.scope===scope&&e.week===week)||{scope,week,at:now,events});
  const baseline=visits.get(key),changes=compareSchedules(baseline.events,events,{replacements});
  const fingerprint=JSON.stringify([key,events]);let stored=true;
  if(lastWrite!==fingerprint){
   const shared=read(storage);
   persisted=[{scope,week,at:now,events},...(shared.length?shared:persisted).filter(e=>e.scope!==scope||e.week!==week)].slice(0,MAX_ENTRIES);
   try{storage.setItem(STORAGE_KEY,JSON.stringify({version:1,entries:persisted}));lastWrite=fingerprint;}catch{stored=false;}
  }
  return {state:'ready',changes,at:baseline.at,stored,first:baseline.at===now};
 }
 function acknowledge(input){const key=JSON.stringify([selectionKey(input.saved),input.week]);visits.set(key,{scope:selectionKey(input.saved),week:input.week,at:input.now||Date.now(),events:input.events});return observe(input);}
 return {observe,acknowledge};
}
