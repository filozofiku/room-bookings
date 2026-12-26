import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {calendarProfile,encodeCalendarProfile,decodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
import {personalEvents} from '../calendar-service/personal.js';
import {synchronizePersonal,sameCalendarEvent,PERSONAL_PROFILE} from '../calendar-sync/personal.js';
import {calendarCollection,calendarInstant} from '../src/calendar-export.js';
import {googleEvent} from '../calendar-sync/core.js';
import {profileForSavedSchedules} from '../public-schedule/personal-calendar.js';
const id=(kind,name)=>kind+'_'+createHash('sha256').update(name).digest('hex').slice(0,12);
const teacher=id('t','Teacher'),group=id('g','Year Automatic Subgroup'),room=id('r','Room 1'),otherRoom=id('r','Room 2');
const profile=calendarProfile({version:1,selections:[{kind:'teacher',id:teacher},{kind:'group',id:group},{kind:'room',id:room}]});
function source(){return {resourceVersion:1,semesterStart:'2026-12-21',semesterEnd:'2026-12-31',holidays:[],classes:[{id:'class-1',d:0,title:'Course',tag:'Lecture',start:'09:00',end:'09:15',teacher:'Teacher',groups:'Year',room:'Room 1',teacherIds:[teacher],groupIds:[group],roomId:room,updatedAt:'2026-12-18T00:00:00Z'}],catalog:{rooms:{[room]:'Room 1',[otherRoom]:'Room 2'},teachers:{[teacher]:'Teacher'},groupNames:{[group]:'Year Automatic Subgroup'}},periods:[{id:'p1',start:'09:00',end:'09:15'}],days:Object.fromEntries(['2026-12-21','2026-12-28'].map(date=>[date,{fetActive:true,updatedAt:'2026-12-18T00:00:00Z'}])),bookings:[{id:'new',title:'New reservation',date:'2026-12-22',roomId:room,teacherIds:[teacher],groupIds:[group],periodIds:['p1'],updatedAt:'2026-12-18T00:00:00Z'}]};}
test('compact profiles preserve 150 resources without exposing names or emails; malformed inputs are rejected',()=>{
 const full={version:1,selections:Array.from({length:150},(_,n)=>({kind:'teacher',id:id('t','Teacher '+n)}))},token=encodeCalendarProfile(full);
 assert(token.length<1500);assert.deepEqual(decodeCalendarProfile(token),calendarProfile(full));assert.deepEqual(decodeCalendarProfile(encodeCalendarProfile({version:1,selections:[]})).selections,[]);
 for(const invalid of ['',token+'A',token+'=',token.slice(0,-1),'../private','____'])assert.throws(()=>decodeCalendarProfile(invalid));
 assert.throws(()=>encodeCalendarProfile({version:1,selections:[{kind:'teacher',id:'https://evil.test'}]}));
});
test('whole schedules include new matching classes and bookings and deduplicate overlapping selections',()=>{
 const data=source();assert.equal(personalEvents(profile,data).length,2);
 data.classes.push({...data.classes[0],id:'class-2',start:'10:00',end:'10:15'});data.bookings.push({...data.bookings[0],id:'second',date:'2026-12-23'});
 assert.equal(personalEvents(profile,data).length,4);
 const individual={version:1,selections:[{kind:'class',id:'class-1'}]};assert.deepEqual(personalEvents(individual,data).map(e=>e.id),['class-1']);
});
test('cancellation, restoration, room changes and moved replacements retain the original class selection',()=>{
 const data=source(),single={version:1,selections:[{kind:'class',id:'class-1'}]};
 data.days['2026-12-21'].cancelledClasses={'class-1':{moveReservationId:'move'}};
 data.bookings.push({...data.bookings[0],id:'move',roomId:otherRoom,teacherIds:[],groupIds:[],classMove:{classId:'class-1',original:{roomId:room}}});
 const events=personalEvents(single,data);assert.equal(events.length,2);assert.deepEqual(events.find(e=>e.kind==='class').exclusions,['2026-12-21']);assert.equal(events.find(e=>e.kind==='booking').room,'Room 2');
 data.days['2026-12-21'].cancelledClasses={};assert.deepEqual(personalEvents(single,data).find(e=>e.kind==='class').exclusions,[]);
 data.classes[0].roomId=otherRoom;data.classes[0].room='Room 2';assert.equal(personalEvents(single,data).find(e=>e.kind==='class').room,'Room 2');
});
test('incomplete source data fails instead of producing an empty/deleted calendar',()=>{
 const data=source();delete data.days['2026-12-28'];assert.throws(()=>personalEvents(profile,data),/date is unavailable/);
 assert.throws(()=>personalEvents(profile,{...source(),resourceVersion:undefined}),/catalog/);
 const invalid=source();invalid.periods=[];assert.throws(()=>personalEvents(profile,invalid),/periods/);
});
test('combined ICS contains one calendar, stable distinct UIDs and dated teaching exclusions',()=>{
 const data=source();data.days['2026-12-21'].fetActive=false;const events=personalEvents(profile,data).map(e=>({...e,id:e.kind+':'+e.id})),ics=calendarCollection(events);
 assert.equal((ics.match(/BEGIN:VCALENDAR/g)||[]).length,1);assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,2);assert.match(ics,/UID:class:class-1/);assert.match(ics,/UID:booking:new/);assert.match(ics,/EXDATE;TZID=Europe\/Tirane:20261221T090000/);assert.match(ics,/DTSTART:20261222T080000Z/);
});
test('saved canonical names resolve to resource IDs and only explicitly chosen activities',()=>{
 const data=source();const result=profileForSavedSchedules([{kind:'teachers',name:'Teacher'},{kind:'subgroups',name:'Year Automatic Subgroup'},{kind:'activities',booking:true,id:'new'}],{resources:data.catalog,classes:data.classes});
 assert.deepEqual(result.selections.map(s=>s.kind).sort(),['booking','group','teacher']);
});
function fixture(){
 const properties=new Map(),events=new Map(),calls=[],calendars=new Map();let failure=null,sourceValue=source();
 const props={getProperty:k=>properties.get(k)||null,setProperty:(k,v)=>properties.set(k,v),deleteProperty:k=>properties.delete(k)};
 const digest=s=>createHash('sha256').update(s).digest('hex');
 const api=(url,method='GET',body,allowed=[])=>{
  calls.push({url,method,body});if(failure&&failure(url,method))throw Object.assign(Error('Google unavailable'),{status:503});
  if(url==='/calendars'&&method==='POST'){calendars.set('mine',{id:'mine',...body});return calendars.get('mine');}
  if(url==='/calendars/mine')return calendars.get('mine')||null;
  if(url.startsWith('/users/me/calendarList/'))return {};
  if(url.includes('/events?')&&method==='GET')return {items:[...events.values()]};
  const identifier=method==='POST'?body.id:url.split('/events/')[1]?.split('?')[0];
  if(method==='DELETE'){events.delete(identifier);return null;}
  if(method==='POST'||method==='PATCH'){
   const actual={id:identifier,...body,start:{...body.start,dateTime:calendarInstant(body.start.dateTime.slice(0,10),body.start.dateTime.slice(11,16)).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z')},end:{...body.end,dateTime:calendarInstant(body.end.dateTime.slice(0,10),body.end.dateTime.slice(11,16)).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z')}};events.set(identifier,actual);return actual;
  }throw Error('Unexpected request '+method+' '+url);
 };
 properties.set(PERSONAL_PROFILE,encodeCalendarProfile(profile));
 return {properties,events,calls,props,api,digest,source:()=>sourceValue,setSource:value=>sourceValue=value,fail:fn=>failure=fn,run:options=>synchronizePersonal({props,api,digest,sourceReader:()=>sourceValue,...options})};
}
test('Google synchronization creates a separate calendar once and avoids repeated writes for unchanged data',()=>{
 const f=fixture();f.run();assert.equal(f.events.size,2);const writes=f.calls.filter(c=>c.method!=='GET').length;f.run();assert.equal(f.calls.filter(c=>c.method!=='GET').length,writes);assert.equal(f.calls.filter(c=>c.url==='/calendars'&&c.method==='POST').length,1);
 assert(f.calls.filter(c=>/events/.test(c.url)&&c.method!=='GET').every(c=>c.url.includes('sendUpdates=none')));
});
test('new matching events are added, edited events patched and only obsolete app-managed events removed',()=>{
 const f=fixture();f.run();f.events.set('manual',{id:'manual',summary:'Keep me'});const data=source();data.bookings=[];data.classes[0].room='Room 2';data.classes[0].roomId=otherRoom;f.setSource(data);f.run();assert.equal(f.events.size,2);assert(f.events.has('manual'));assert.equal([...f.events.values()].find(e=>e.extendedProperties?.private?.facultySelection==='class:class-1').location,'Room 2');
});
test('failed/partial syncs preserve existing events and bounded batches finish on later runs',()=>{
 const f=fixture();f.run();const data=source();data.bookings=[];delete data.days['2026-12-28'];f.setSource(data);assert.throws(()=>f.run());assert.equal(f.events.size,2);
 const g=fixture();assert.equal(g.run({maxWrites:1}).pending,true);assert.equal(g.events.size,1);g.run({maxWrites:1});assert.equal(g.events.size,2);g.run({maxWrites:1});assert.equal(g.run({maxWrites:1}).pending,false);
});
test('an explicitly cleared selection removes managed events and ends the personal connection',()=>{
 const f=fixture();f.run();f.properties.set(PERSONAL_PROFILE,encodeCalendarProfile({version:1,selections:[]}));f.run();assert.equal(f.events.size,0);assert.equal(f.properties.has(PERSONAL_PROFILE),false);
});
test('Google UTC EXDATE normalization does not trigger perpetual writes',()=>{
 const event=personalEvents(profile,source())[1]||personalEvents(profile,source())[0];const body=googleEvent({...event,weekly:true,until:'2026-12-31',exclusions:['2026-12-21','2026-12-28']}),existing={...body,start:{dateTime:'2026-12-21T08:00:00Z'},end:{dateTime:'2026-12-21T08:15:00Z'},recurrence:[body.recurrence[0],'EXDATE:20261221T080000Z,20261228T080000Z']};
 body.start.dateTime='2026-12-21T09:00:00';body.end.dateTime='2026-12-21T09:15:00';assert(sameCalendarEvent(existing,body));
});

test('saved exam cohorts produce portable calendar selections and include only matching exams beyond teaching dates',()=>{
 const item={kind:'exams',name:'Psikologji-1BA',groupId:'eg_16'},data=source();
 const selection=profileForSavedSchedules([item],{resources:data.catalog,classes:data.classes});assert.deepEqual(selection.selections,[{kind:'exam',id:'eg_16'}]);
 assert.deepEqual(decodeCalendarProfile(encodeCalendarProfile(selection)),selection);
 assert.throws(()=>calendarProfile({version:1,selections:[{kind:'exam',id:'eg_99'}]}));
 const exam={...data.bookings[0],id:'exam',date:'2027-02-11',eventType:'Provim',groupIds:['eg_16','eg_17']};
 data.bookings.push(exam,{...exam,id:'unrelated',groupIds:['eg_18']},{...exam,id:'regular',eventType:'Panel'});
 const events=personalEvents(selection,data);assert.deepEqual(events.map(e=>e.id),['exam']);assert.equal(events[0].date,'2027-02-11');
 data.bookings.push({...exam,id:'later-exam',date:'2027-02-12'});assert.equal(personalEvents(selection,data).length,2,'new exams enter an existing cohort subscription');
 data.bookings=data.bookings.filter(e=>e.id!=='exam');assert.deepEqual(personalEvents(selection,data).map(e=>e.id),['later-exam'],'cancellations leave the subscribed calendar');
});
