import {calendarFile,calendarCollection} from '../src/calendar-export.js';
import {decodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
import {readPersonalSources,personalEvents} from './personal.js';
import {classCancellation} from '../public-schedule/regular-classes.js';
import {scheduleRevision} from './source-cache.js';
// Only public Firestore documents are fetched, without authentication or secrets.
const DOCUMENTS='https://firestore.googleapis.com/v1/projects/filozofiku/databases/(default)/documents/';
const CATALOG='https://filozofiku.github.io/calendar-classes.json';
function decode(value){
 if('stringValue'in value)return value.stringValue;if('integerValue'in value)return Number(value.integerValue);if('booleanValue'in value)return value.booleanValue;if('timestampValue'in value)return value.timestampValue;
 if('arrayValue'in value)return(value.arrayValue.values||[]).map(decode);if('mapValue'in value)return Object.fromEntries(Object.entries(value.mapValue.fields||{}).map(([k,v])=>[k,decode(v)]));return null;
}
function read(url,missing=false){
 const response=UrlFetchApp.fetch(url,{muteHttpExceptions:true}),status=response.getResponseCode();
 if(missing&&status===404)return null;
 if(status!==200)throw Error('Calendar source unavailable. Try again later.');
 return JSON.parse(response.getContentText());
}
// Cache only public source documents. Each operation also shares reads between
// selected classes; manual checks bypass the shared cache for immediate refresh.
export function createEventReader({fresh=false}={}){
 const memo=new Map();let catalog,revision;
 let cache;try{if(typeof CacheService!=='undefined')cache=CacheService.getScriptCache();}catch{}
 const key=path=>'calendar-source:v2:'+revision+':'+path;
 function documents(paths,missing=false){
  revision ||= scheduleRevision();
  const pending=[];
  for(const path of new Set(paths)){
   const remembered=memo.get(path);
   if(remembered&&remembered.until>Date.now())continue;
   memo.delete(path);
   let cached;try{cached=JSON.parse((!fresh&&cache?.get(key(path)))||'null');}catch{}
   if(cached&&cached.until>Date.now()&&cached.value?.updatedAt){memo.set(path,cached);continue;}
   pending.push(path);
  }
  if(pending.length){
   const responses=UrlFetchApp.fetchAll(pending.map(path=>({url:DOCUMENTS+path,muteHttpExceptions:true})));
   responses.forEach((response,index)=>{
    const path=pending[index],status=response.getResponseCode();
    if(missing&&status===404){memo.set(path,{value:null,until:Date.now()+60000});return;}
    if(status!==200)throw Error('Calendar source unavailable. Try again later.');
    const raw=JSON.parse(response.getContentText());
    if(!raw||typeof raw.updateTime!=='string')throw Error('Invalid calendar source.');
    const value={...decode({mapValue:{fields:raw.fields}}),updatedAt:raw.updateTime};
    const entry={value,until:Date.now()+21600000};memo.set(path,entry);
    // Worst-case UTF-8 size stays below Apps Script's 100 KB per-item limit.
    const serialized=JSON.stringify(entry);
    if(serialized.length<25000)try{cache?.put(key(path),serialized,21600);}catch{}
   });
  }
  return paths.map(path=>memo.get(path).value);
 }
 const document=(path,missing=false)=>documents([path],missing)[0];
 return function(parameters){
 const booking=parameters.booking,cls=parameters.class;
 if(Boolean(booking)===Boolean(cls))throw Error('Specify exactly one booking or class.');
 const id=booking||cls;if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,150}$/.test(id))throw Error('Invalid calendar identifier.');
 if(booking){
  const data=document('publicBookings/'+encodeURIComponent(id),true);
  if(!data)return{id,cancelled:true}; // Empty subscribed feed removes a deleted reservation.
  const periods=documents(data.periodIds.map(id=>'periods/'+encodeURIComponent(id))).sort((a,b)=>a.start.localeCompare(b.start));
  if(!periods.length||periods.some((p,i)=>i&&periods[i-1].end!==p.start))throw Error('Invalid booking periods.');
  const room=data.roomId?document('rooms/'+encodeURIComponent(data.roomId)).name:data.location||'Pa sallë';
  return{id,title:data.title,date:data.date,start:periods[0].start,end:periods.at(-1).end,room,description:data.description,onlineUrl:data.onlineUrl,updatedAt:data.updatedAt,sequence:Math.floor(Date.parse(data.updatedAt)/1000)};
 }
 catalog ||= read(CATALOG);const event=catalog.classes.find(e=>e.id===id);
 if(!event)return{id,cancelled:true};
 const first=new Date(catalog.semesterStart+'T12:00:00Z');while((first.getUTCDay()+6)%7!==event.d)first.setUTCDate(first.getUTCDate()+1);
 const dates=[];for(let date=new Date(first);date.toISOString().slice(0,10)<=catalog.semesterEnd;date.setUTCDate(date.getUTCDate()+7))dates.push(date.toISOString().slice(0,10));
 const days=documents(dates.map(date=>'calendarDays/'+date));
 const exclusions=new Set(catalog.holidays||[]);let updatedAt=event.updatedAt;
 days.forEach((day,index)=>{
  // Use the same dated snapshots as the public timetable. Matching the class
  // details also supports older calendar IDs retained through catalog updates.
  const cancelled=classCancellation({t:event.title,r:event.room,p:event.teacher,s:0,e:1},day,[event.start,event.end]);
  if(day.fetActive===false||cancelled)exclusions.add(dates[index]);
  if(day.updatedAt>updatedAt)updatedAt=day.updatedAt;
 });
 return{...event,date:first.toISOString().slice(0,10),weekly:true,until:catalog.semesterEnd,exclusions:[...exclusions].sort(),description:[event.tag,event.groups,event.teacher].filter(Boolean).join('\n\n'),updatedAt,sequence:Math.floor(Date.parse(updatedAt)/1000)};
 };
}
export function eventFor(parameters){return createEventReader({fresh:true})(parameters);}
export function serve(request){
 // Do not cache failures or return an empty calendar on transient source errors.
 // Throwing makes Google retain the previous events and retry later.
 const parameters=request?.parameter||{};
 if(parameters.schedule){
  if(parameters.booking||parameters.class)throw Error('Choose one calendar source.');
  const profile=decodeCalendarProfile(parameters.schedule),events=profile.selections.length?personalEvents(profile,readPersonalSources()):[];
  return ContentService.createTextOutput(calendarCollection(events.map(event=>({...event,id:event.kind+':'+event.id})))).setMimeType(ContentService.MimeType.ICAL);
 }
 const event=createEventReader()(parameters);
 return ContentService.createTextOutput(calendarFile(event)).setMimeType(ContentService.MimeType.ICAL);
}
