import {EXAM_SESSION} from '../public-schedule/exams.js';
import {calendarProfile,matchesCalendarProfile} from '../public-schedule/personal-calendar-model.js';
import {classCancellation} from '../public-schedule/regular-classes.js';
import {scheduleRevision,versionedSource} from './source-cache.js';

const DOCUMENTS='https://firestore.googleapis.com/v1/projects/filozofiku/databases/(default)/documents';
const CATALOG='https://filozofiku.github.io/calendar-classes.json';
function decode(v){
 if('stringValue'in v)return v.stringValue;if('integerValue'in v)return Number(v.integerValue);if('booleanValue'in v)return v.booleanValue;if('timestampValue'in v)return v.timestampValue;
 if('arrayValue'in v)return(v.arrayValue.values||[]).map(decode);if('mapValue'in v)return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,v])=>[k,decode(v)]));return null;
}
function fetchJSON(url,options){const response=UrlFetchApp.fetch(url,{...options,muteHttpExceptions:true});if(response.getResponseCode()!==200)throw Error('The public calendar source is unavailable. Please retry.');return JSON.parse(response.getContentText());}
function shared(key,seconds,load,{fresh=false}={}){
 let cache;try{cache=typeof CacheService!=='undefined'?CacheService.getScriptCache():null;}catch{}
 const read=()=>{try{const meta=JSON.parse(cache?.get(key)||'null');if(!meta||meta.until<Date.now())return null;let text='';for(let i=0;i<meta.parts;i++){const part=cache.get(key+':'+meta.generation+':'+i);if(part==null)return null;text+=part;}return JSON.parse(text);}catch{return null;}};
 if(!fresh){const hit=read();if(hit)return hit;}
 let lock;try{lock=typeof LockService!=='undefined'?LockService.getScriptLock():null;}catch{}
 if(lock&&!lock.tryLock(5000))throw Error('Calendar data is being refreshed. Please retry shortly.');
 try{
  if(!fresh){const hit=read();if(hit)return hit;}
  const value=load(),text=JSON.stringify(value),generation=String(Date.now())+Math.random().toString(36).slice(2),parts=Math.ceil(text.length/18000);
  try{for(let i=0;i<parts;i++)cache?.put(key+':'+generation+':'+i,text.slice(i*18000,(i+1)*18000),seconds);cache?.put(key,JSON.stringify({generation,parts,until:Date.now()+seconds*1000}),seconds);}catch{}
  return value;
 }finally{lock?.releaseLock();}
}
export function readPersonalSources({fresh=false}={}){
 const validCatalog=classes=>{
  if(classes.resourceVersion!==1||!Array.isArray(classes.classes)||!/^\d{4}-\d{2}-\d{2}$/.test(classes.semesterStart)||!/^\d{4}-\d{2}-\d{2}$/.test(classes.semesterEnd)||!Number.isFinite(Date.parse(classes.semesterStart))||!Number.isFinite(Date.parse(classes.semesterEnd))||classes.semesterStart>classes.semesterEnd||classes.classes.some(c=>!Array.isArray(c.groupIds)||!Array.isArray(c.teacherIds)||typeof c.roomId!=='string'))throw Error('The timetable catalog must be updated before connecting schedules.');
  return classes;
 };
 const classes=validCatalog(shared('faculty-public-classes:v1',300,()=>validCatalog(fetchJSON(CATALOG)),{fresh}));
 const revision=scheduleRevision();
 const reference=versionedSource('reference',revision,()=>{
  const catalog=fetchJSON(DOCUMENTS+'/resourceCatalog/current');
  const periods=fetchJSON(DOCUMENTS+'/periods?pageSize=100');if(periods.nextPageToken)throw Error('Too many timetable periods.');
  return {catalog:decode({mapValue:{fields:catalog.fields}}),periods:(periods.documents||[]).map(doc=>({id:doc.name.split('/').at(-1),...decode({mapValue:{fields:doc.fields}})}))};
 },{fresh});
 const bookingEnd=classes.semesterEnd>EXAM_SESSION.endDate?classes.semesterEnd:EXAM_SESSION.endDate;
 const sourceKey=revision+':'+classes.semesterStart+':'+classes.semesterEnd+':'+bookingEnd+':'+[...new Set(classes.classes.map(c=>c.d))].sort().join(',');
 const dynamic=versionedSource('schedule',sourceKey,()=>{
  const query=(collection,limit,extra={},readTime)=>{
   const rows=fetchJSON(DOCUMENTS+':runQuery',{method:'post',contentType:'application/json',payload:JSON.stringify({structuredQuery:{from:[{collectionId:collection}],limit,...extra},...(readTime?{readTime}:{})})});
   if(!Array.isArray(rows)||rows.some(row=>row.error))throw Error('Invalid public calendar response.');
   const docs=rows.filter(row=>row.document);if(docs.length>=limit)throw Error('The calendar is too large to synchronize safely.');
   return {readTime:rows.find(row=>row.readTime)?.readTime,docs:docs.map(({document:doc})=>({id:doc.name.split('/').at(-1),...decode({mapValue:{fields:doc.fields}}),updatedAt:doc.updateTime}))};
  };
  const bookings=query('publicBookings',2001,{where:{compositeFilter:{op:'AND',filters:[{fieldFilter:{field:{fieldPath:'date'},op:'GREATER_THAN_OR_EQUAL',value:{stringValue:classes.semesterStart}}},{fieldFilter:{field:{fieldPath:'date'},op:'LESS_THAN_OR_EQUAL',value:{stringValue:bookingEnd}}}]}}});
  if(!bookings.readTime)throw Error('Public calendar consistency could not be verified.');
  // Calendar dates permit public document gets, not collection listing. Read
  // explicit teaching dates at the booking query's same Firestore snapshot.
  const weekdays=new Set(classes.classes.map(c=>c.d)),dates=[];
  for(const day=new Date(classes.semesterStart+'T12:00:00Z');day.toISOString().slice(0,10)<=classes.semesterEnd;day.setUTCDate(day.getUTCDate()+1)){
   if(weekdays.has((day.getUTCDay()+6)%7))dates.push(day.toISOString().slice(0,10));if(dates.length>366)throw Error('The semester is too long.');
  }
  const names=dates.map(date=>'projects/filozofiku/databases/(default)/documents/calendarDays/'+date);
  const rows=names.length?fetchJSON(DOCUMENTS+':batchGet',{method:'post',contentType:'application/json',payload:JSON.stringify({documents:names,readTime:bookings.readTime})}):[];
  if(!Array.isArray(rows)||rows.length!==names.length||rows.some(row=>row.error||!row.found&&!row.missing))throw Error('Academic calendar dates could not be verified.');
  const days=rows.filter(row=>row.found).map(({found:doc})=>({id:doc.name.split('/').at(-1),...decode({mapValue:{fields:doc.fields}}),updatedAt:doc.updateTime}));
  return {bookings:bookings.docs,days:Object.fromEntries(days.map(day=>[day.id,day]))};
 },{fresh,revision});
 return {...classes,...reference,...dynamic};
}
export function personalEvents(value,source){
 const profile=calendarProfile(value);if(!profile.selections.length)return [];
 if(source.resourceVersion!==1)throw Error('The timetable catalog must be updated before connecting schedules.');
 const events=[],periods=new Map(source.periods.map(p=>[p.id,p]));
 for(const cls of source.classes){
  if(!matchesCalendarProfile(profile,cls,{regular:true}))continue;
  if(!Array.isArray(cls.groupIds)||!Array.isArray(cls.teacherIds)||typeof cls.roomId!=='string')throw Error('The timetable catalog must be updated before connecting schedules.');
  if(!Number.isInteger(cls.d)||cls.d<0||cls.d>6||!Number.isFinite(Date.parse(source.semesterStart))||!Number.isFinite(Date.parse(source.semesterEnd)))throw Error('Invalid teaching dates.');
  const first=new Date(source.semesterStart+'T12:00:00Z');while((first.getUTCDay()+6)%7!==cls.d)first.setUTCDate(first.getUTCDate()+1);
  const exclusions=new Set(source.holidays||[]);let updatedAt=cls.updatedAt;
  for(const day=new Date(first);day.toISOString().slice(0,10)<=source.semesterEnd;day.setUTCDate(day.getUTCDate()+7)){
   const date=day.toISOString().slice(0,10),control=source.days[date];if(!control)throw Error('An academic calendar date is unavailable.');
   if(control.fetActive===false||control.cancelledClasses?.[cls.id]||classCancellation({t:cls.title,r:cls.room,p:cls.teacher,s:0,e:1},control,[cls.start,cls.end]))exclusions.add(date);
   if(control.updatedAt>updatedAt)updatedAt=control.updatedAt;
  }
  events.push({...cls,kind:'class',date:first.toISOString().slice(0,10),weekly:true,until:source.semesterEnd,exclusions:[...exclusions].sort(),description:[cls.tag,cls.groups,cls.teacher].filter(Boolean).join('\n\n'),updatedAt});
 }
 for(const booking of source.bookings){
  if(!matchesCalendarProfile(profile,booking))continue;
  const selected=(booking.periodIds||[]).map(id=>periods.get(id));if(!selected.length||selected.some(p=>!p))throw Error('Booking periods are unavailable.');selected.sort((a,b)=>a.start.localeCompare(b.start));
  if(selected.some((p,i)=>i&&selected[i-1].end!==p.start))throw Error('Invalid booking periods.');
  const room=booking.roomId?source.catalog.rooms?.[booking.roomId]:booking.location||'Pa sallë';if(!room)throw Error('A booking room is unavailable.');
  events.push({kind:'booking',id:booking.id,title:booking.title,date:booking.date,start:selected[0].start,end:selected.at(-1).end,room,description:booking.description||'',onlineUrl:booking.onlineUrl||'',updatedAt:booking.updatedAt});
 }
 if(events.length>2000)throw Error('This selection includes too many calendar activities. Choose fewer schedules.');
 return events.sort((a,b)=>(a.kind+':'+a.id).localeCompare(b.kind+':'+b.id));
}
