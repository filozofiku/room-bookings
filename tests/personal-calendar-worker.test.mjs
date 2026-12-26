import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {encodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
const teacher='t_111111111111',room='r_222222222222',group='g_333333333333';
const token=encodeCalendarProfile({version:1,selections:[{kind:'teacher',id:teacher}]});
const encode=v=>v===null?{nullValue:null}:typeof v==='string'?{stringValue:v}:typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,v])=>[k,encode(v)]))}};
function fixture({reporting=false,reportingFails=false}={}){
 let user='alice',next=0,sourceError=false;const users=new Map(),calendars=new Map(),events=new Map(),cache=new Map(),requests=[],sourceRequests=[],reportRequests=[];
 const scriptProperties=new Map();let revision=1;
 const state=()=>{if(!users.has(user))users.set(user,{props:new Map(),triggers:[]});return users.get(user);};
 const source={resourceVersion:1,semesterStart:'2026-12-21',semesterEnd:'2026-12-31',holidays:[],classes:[{id:'class-1',d:0,start:'09:00',end:'09:15',title:'Course',tag:'Lecture',teacher:'Teacher',groups:'Group',room:'Room',roomId:room,teacherIds:[teacher],groupIds:[group],updatedAt:'2026-12-18T00:00:00Z'}]};
 const bookings=new Map([['booking-1',{title:'Reservation',date:'2026-12-22',roomId:room,teacherIds:[teacher],groupIds:[group],periodIds:['p1']}]]),days=new Map();
 const response=(code,data)=>({getResponseCode:()=>code,getContentText:()=>data===undefined?'':JSON.stringify(data)});
 const doc=(path,data)=>({name:'projects/filozofiku/databases/(default)/documents/'+path,fields:encode(data).mapValue.fields,updateTime:'2026-12-18T00:00:00Z'});
 const fetch=(url,options={})=>{
  const body=options.payload?(options.contentType==='application/x-www-form-urlencoded'?options.payload:JSON.parse(options.payload)):null;
  if(url.includes('filozofiku.github.io/calendar-classes.json'))return response(sourceError?503:200,source);
  if(url.includes('securetoken.googleapis.com'))return response(reportingFails?503:200,{id_token:'registry-only',user_id:'calendar-reporting-worker'});
  if(url.endsWith('/documents:commit')){assert.equal(options.headers.Authorization,'Bearer registry-only');reportRequests.push({user,body});return response(200,{writeResults:[{}]});}
  if(url.includes('firestore.googleapis.com')){
   sourceRequests.push({url,...options});if(sourceError)return response(503,{});if(url.endsWith('/publicSchedule/current'))return response(200,{fields:{updatedAt:{timestampValue:'2026-12-20T00:00:'+String(revision).padStart(2,'0')+'Z'}}});
   if(url.endsWith('/resourceCatalog/current'))return response(200,doc('resourceCatalog/current',{rooms:{[room]:'Room'},teachers:{[teacher]:'Teacher'},groupNames:{[group]:'Group'}}));
   if(url.includes('/periods?'))return response(200,{documents:[doc('periods/p1',{start:'09:00',end:'09:15'})]});
   if(url.endsWith(':runQuery')){assert.equal(body.structuredQuery.from[0].collectionId,'publicBookings');return response(200,bookings.size?[...bookings].map(([id,data])=>({document:doc('publicBookings/'+id,data),readTime:'2026-12-18T00:00:01Z'})):[{readTime:'2026-12-18T00:00:01Z'}]);}
   if(url.endsWith(':batchGet')){assert.equal(body.readTime,'2026-12-18T00:00:01Z');return response(200,body.documents.map(path=>({found:doc('calendarDays/'+path.split('/').at(-1),days.get(path.split('/').at(-1))||{fetActive:true})})));}
   throw Error('Unexpected public request '+url);
  }
  assert.equal(options.headers.Authorization,'Bearer '+user);const parsed=new URL(url),path=parsed.pathname.replace('/calendar/v3',''),method=options.method||'GET';requests.push({user,path,method,body});
  if(path==='/calendars'&&method==='POST'){const id=user+'-personal-'+(++next);calendars.set(id,{id,...body});return response(200,calendars.get(id));}
  if(path.startsWith('/users/me/calendarList/'))return response(200,{});
  if(/^\/calendars\/[^/]+$/.test(path))return calendars.has(decodeURIComponent(path.split('/').at(-1)))?response(200,calendars.get(decodeURIComponent(path.split('/').at(-1)))):response(404,{});
  const calendar=decodeURIComponent(path.split('/')[2]);assert(calendar.startsWith(user+'-'),'users cannot write to one another’s calendars');
  if(path.endsWith('/events')&&method==='GET')return response(200,{items:[...events].filter(([key])=>key.startsWith(calendar+'/')).map(([,event])=>event)});
  const id=method==='POST'?body.id:path.split('/').at(-1),key=calendar+'/'+id;
  if(method==='DELETE'){events.delete(key);return response(204);}
  if(method==='POST'||method==='PATCH'){const result={...body,id,creator:{email:user+'@student.uni-pr.edu'}};events.set(key,result);return response(200,result);}
  throw Error('Unexpected calendar request '+path);
 };
 const context=vm.createContext({console,Intl,Date,URL,PropertiesService:{getScriptProperties:()=>({getProperty:k=>scriptProperties.get(k)||(reporting&&k==='SUBSCRIPTION_REPORTING_REFRESH_TOKEN'?'registry-refresh':null),setProperty:(k,v)=>scriptProperties.set(k,v),setProperties:values=>Object.entries(values).forEach(([k,v])=>scriptProperties.set(k,v)),deleteProperty:k=>scriptProperties.delete(k)}),getUserProperties:()=>({getProperties:()=>Object.fromEntries(state().props),getProperty:k=>state().props.get(k)||null,setProperty:(k,v)=>state().props.set(k,v),deleteProperty:k=>state().props.delete(k)})},CacheService:{getScriptCache:()=>({get:k=>cache.get(k)||null,put:(k,v)=>cache.set(k,v),putAll:values=>Object.entries(values).forEach(([k,v])=>cache.set(k,v)),remove:k=>cache.delete(k)})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}}),getUserLock:()=>({tryLock:()=>true,releaseLock(){}})},ScriptApp:{getOAuthToken:()=>user,getProjectTriggers:()=>state().triggers,newTrigger:handler=>({timeBased:()=>({everyMinutes:()=>({create:()=>state().triggers.push({getHandlerFunction:()=>handler})})})}),deleteTrigger:trigger=>{state().triggers=state().triggers.filter(t=>t!==trigger);}},Utilities:{getUuid:()=>user+'-stable-reporting-id',DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(_,text)=>[...createHash('sha256').update(text).digest()]},UrlFetchApp:{fetch}});
 vm.runInContext(readFileSync('calendar-sync/CalendarSync.gs','utf8'),context);
 return {api:context,source,bookings,days,events,requests,sourceRequests,reportRequests,cache,users,scriptProperties,bump:()=>revision++,as:value=>user=value,failSource:value=>sourceError=value};
}
test('whole-calendar preview is read-only; confirmed connections and background triggers are isolated per Google user',()=>{
 const f=fixture();assert.equal(f.api.facultyPersonalCalendarStatus(token).configured,false);assert.equal(f.requests.length,0);
 const a=f.api.connectFacultySchedule(token);assert.equal(a.configured,true);assert.equal(a.count,2);assert.equal(a.automatic,true);assert.equal(a.calendar.id,'alice-personal-1');assert.equal(f.events.size,2);
 f.as('bob');const b=f.api.connectFacultySchedule(token);assert.equal(b.calendar.id,'bob-personal-2');assert.equal(f.events.size,4);assert.equal(f.users.get('alice').triggers.length,1);assert.equal(f.users.get('bob').triggers.length,1);
 assert([...f.cache.values()].every(value=>!value.includes('alice-personal-')&&!value.includes('bob-personal-')&&!value.includes('personalCalendarProfile')));
 f.as('alice');f.api.syncFacultyCalendar();assert.equal(f.users.get('alice').triggers.length,1,'an empty legacy activity list does not stop the personal-calendar timer');
});
test('new reservations, cancellation and restoration update the existing personal calendar',()=>{
 const f=fixture();const connected=f.api.connectFacultySchedule(token);f.bookings.set('new',{...f.bookings.get('booking-1'),title:'New activity'});
 f.days.set('2026-12-21',{fetActive:true,cancelledClasses:{'class-1':{reason:'Cancelled'}}});f.api.checkFacultySchedule();assert.equal(f.events.size,3);assert([...f.events.values()].some(event=>event.recurrence?.includes('EXDATE;TZID=Europe/Tirane:20261221T090000')));
 f.days.set('2026-12-21',{fetActive:true});f.bookings.delete('booking-1');f.api.checkFacultySchedule();assert.equal(f.events.size,2);assert.equal(f.api.facultyPersonalCalendarStatus().calendar.id,connected.calendar.id);assert([...f.events.values()].filter(e=>e.extendedProperties?.private?.facultySelection.startsWith('class:')).every(e=>e.recurrence.length===1));
});
test('source errors retain the working profile and all calendar events; explicit clearing removes only managed events',()=>{
 const f=fixture();f.api.connectFacultySchedule(token);const before=f.requests.filter(r=>r.method==='DELETE').length;
 f.failSource(true);assert.throws(()=>f.api.checkFacultySchedule(),/source is unavailable/);assert.equal(f.events.size,2);assert.equal(f.requests.filter(r=>r.method==='DELETE').length,before);assert.equal(f.api.facultyPersonalCalendarStatus().configured,true);
 f.failSource(false);const empty=encodeCalendarProfile({version:1,selections:[]});const result=f.api.connectFacultySchedule(empty);assert.equal(result.configured,false);assert.equal(f.events.size,0);assert.equal(result.automatic,false);
});
test('stopping personal synchronization preserves the last calendar copy and removes the unneeded timer',()=>{
 const f=fixture();f.api.connectFacultySchedule(token);const result=f.api.stopFacultySchedule();assert.equal(result.configured,false);assert.equal(result.automatic,false);assert.equal(f.events.size,2);assert.equal(result.action,'stopped');
});

test('compiled Google sync reports only confirmed connections; existing users migrate on their next sync and reporting failures do not interrupt calendars',()=>{
 const f=fixture({reporting:true});f.api.facultyPersonalCalendarStatus(token);assert.equal(f.reportRequests.length,0);
 f.api.connectFacultySchedule(token);assert.equal(f.reportRequests.length,1);assert.equal(f.reportRequests[0].body.writes[0].update.fields.identity.stringValue,'student');assert.equal(f.reportRequests[0].body.writes[0].update.fields.active.booleanValue,true);
 f.api.syncFacultyCalendar();assert.equal(f.reportRequests.length,1,'unchanged background checks do not duplicate the subscriber');
 f.api.stopFacultySchedule();assert.equal(f.reportRequests.at(-1).body.writes[0].update.fields.active.booleanValue,false);
 f.api.connectFacultySchedule(token);f.api.connectFacultySchedule(encodeCalendarProfile({version:1,selections:[]}));assert.equal(f.reportRequests.at(-1).body.writes[0].update.fields.active.booleanValue,false);
 const failed=fixture({reporting:true,reportingFails:true});assert.equal(failed.api.connectFacultySchedule(token).configured,true);assert.equal(failed.events.size,2);assert(failed.users.get('alice').props.has('personalReportingError'));
 const old=fixture();old.api.connectFacultySchedule(token);old.users.get('alice').props.delete('personalReportingId');old.users.get('alice').props.delete('personalReportingState');
 assert(old.api.syncFacultyCalendar());assert.equal(old.events.size,2);
});
test('background checks reuse unchanged snapshots after cache eviction, and revision changes reload the schedule',()=>{
 const f=fixture();f.api.connectFacultySchedule(token);
 const full=()=>f.sourceRequests.filter(r=>r.url.endsWith(':runQuery')||r.url.endsWith(':batchGet')).length;
 const before=full();assert.equal(before,2);
 f.sourceRequests.length=0;f.api.syncFacultyCalendar();assert.equal(full(),0);
 assert.equal(f.sourceRequests.length,1,'only the version record is read');
 f.cache.clear();f.sourceRequests.length=0;f.api.syncFacultyCalendar();assert.equal(full(),0,'durable public snapshot survives CacheService eviction');assert.equal(f.sourceRequests.length,1);
 f.bookings.set('new',{...f.bookings.get('booking-1'),title:'New activity'});f.bump();f.sourceRequests.length=0;f.api.syncFacultyCalendar();assert.equal(full(),2);assert.equal(f.events.size,3);
 const deletes=f.requests.filter(r=>r.method==='DELETE').length;f.failSource(true);assert.throws(()=>f.api.syncFacultyCalendar(),/version is unavailable/);assert.equal(f.events.size,3);assert.equal(f.requests.filter(r=>r.method==='DELETE').length,deletes);
 assert([...f.scriptProperties.values()].every(v=>!v.includes('alice-personal-')&&!v.includes('personalCalendarProfile')),'shared snapshots never persist private calendar state');
});

test('built calendar services accept saved exam cohorts and include exams after the teaching semester',()=>{
 const f=fixture(),profile=encodeCalendarProfile({version:1,selections:[{kind:'exam',id:'eg_16'}]});
 f.bookings.set('exam',{title:'Statistics exam',date:'2027-02-11',eventType:'Provim',mode:'submission',roomId:'',groupIds:['eg_16'],teacherIds:[],periodIds:['p1']});
 f.bookings.set('other',{title:'Other exam',date:'2027-02-12',eventType:'Provim',mode:'online',roomId:'',groupIds:['eg_17'],teacherIds:[],periodIds:['p1']});
 const result=f.api.connectFacultySchedule(profile);assert.equal(result.count,1);assert.equal([...f.events.values()][0].summary,'Statistics exam');
 const state=f.api.facultyPersonalCalendarStatus(profile);assert.deepEqual(Array.from(state.requested),['Psikologji-1BA']);
 const queries=f.sourceRequests.filter(r=>r.url.endsWith(':runQuery'));assert(queries.length);assert(queries.every(r=>JSON.parse(r.payload).structuredQuery.where.compositeFilter.filters[1].fieldFilter.value.stringValue==='2027-02-15'));
});
