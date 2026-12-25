import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {reconcileClasses,classKey,parseClasses} from '../public-schedule/build-calendar-classes.mjs';
const source=readFileSync(new URL('../calendar-service/Calendar.gs',import.meta.url),'utf8');
const encode=v=>v===null?{nullValue:null}:typeof v==='string'?{stringValue:v}:typeof v==='boolean'?{booleanValue:v}:typeof v==='number'?{integerValue:String(v)}:Array.isArray(v)?{arrayValue:{values:v.map(encode)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,v])=>[k,encode(v)]))}};
function service({cached=false}={}){
 const data=new Map(),calls=[],cache=new Map();let clock=Date.now();
 class Clock extends Date{static now(){return clock;}}
 const response=(status,body)=>({getResponseCode:()=>status,getContentText:()=>JSON.stringify(body)});
 const fetch=url=>{calls.push(url);if(url.endsWith('/publicSchedule/current'))return response(200,{fields:{updatedAt:{timestampValue:'2026-12-20T00:00:00Z'}}});if(url.includes('/calendarDays/')&&!data.has(url))return response(200,{fields:encode({fetActive:true}).mapValue.fields,updateTime:'2026-09-15T00:00:00Z'});if(!data.has(url))return response(404,{});const value=data.get(url);if(value.error)return response(value.error,{});return response(200,value);};
 const ctx=vm.createContext({Intl,Date:Clock,URL,console,...(cached?{CacheService:{getScriptCache:()=>({get:key=>cache.get(key),put:(key,value)=>cache.set(key,value)})}}:{}),UrlFetchApp:{fetch,fetchAll:requests=>requests.map(r=>fetch(r.url))},ContentService:{MimeType:{ICAL:'text/calendar'},createTextOutput:body=>({setMimeType:type=>({body,type})})}});
 vm.runInContext(source,ctx);
 const prefix='https://firestore.googleapis.com/v1/projects/filozofiku/databases/(default)/documents/';
 const put=(path,fields,updatedAt='2026-11-08T10:00:00Z')=>data.set(prefix+path,{fields:encode(fields).mapValue.fields,updateTime:updatedAt});
 return {data,calls,put,prefix,cache,tick:ms=>{clock+=ms;},fresh:parameter=>ctx.FacultyCalendar.eventFor(parameter),get:parameter=>ctx.doGet({parameter})};
}
test('standalone Apps Script serves current single reservations, edits, locations and cancellations',()=>{
 const s=service();s.put('periods/p1',{start:'10:00',end:'10:15'});s.put('periods/p2',{start:'10:15',end:'10:30'});s.put('rooms/r1',{name:'Salla 101'});
 const booking={title:'Titulli, fillestar',date:'2026-11-09',periodIds:['p1','p2'],roomId:'r1',description:'Përshkrim\norigjinal'};
 s.put('publicBookings/id1',booking);const first=s.get({booking:'id1'});assert.equal(first.type,'text/calendar');assert.match(first.body,/UID:id1@filozofiku.github.io/);assert.match(first.body,/DTSTART:20261109T090000Z/);assert.match(first.body,/DTEND:20261109T093000Z/);assert.doesNotMatch(first.body,/RRULE|student|ownerUid/);
 s.put('publicBookings/id1',{...booking,title:'Titull i ndryshuar',date:'2026-11-10',roomId:'',location:'Biblioteka',onlineUrl:'https://example.org/event'},'2026-11-08T11:00:00Z');const changed=s.get({booking:'id1'}).body;assert.match(changed,/UID:id1@filozofiku.github.io/);assert.match(changed,/SUMMARY:Titull i ndryshuar/);assert.match(changed,/LOCATION:Biblioteka/);assert.match(changed,/20261110T090000Z/);assert.match(changed,/https:\/\/example.org\/event/);assert.notEqual(changed.match(/SEQUENCE:(\d+)/)[1],first.body.match(/SEQUENCE:(\d+)/)[1]);
 s.data.delete(s.prefix+'publicBookings/id1');const removed=s.get({booking:'id1'}).body;assert.match(removed,/BEGIN:VCALENDAR/);assert.doesNotMatch(removed,/BEGIN:VEVENT/);
 assert(s.calls.every(url=>/\/(publicBookings|periods|rooms|publicSchedule)\//.test(url)));
});
test('weekly classes end inclusively on 31 December, keep local times across DST and exclude holidays',()=>{
 const s=service(),url='https://filozofiku.github.io/calendar-classes.json';
 const event={id:'class-1',d:4,start:'09:45',end:'11:15',title:'Hyrje në Histori',tag:'Ligjërata',teacher:'Enver Hoxhaj',groups:'Histori-1BA',room:'Salla 05',updatedAt:'2026-11-08T10:00:00Z'};
 s.put('calendarDays/2026-11-13',{fetActive:false});s.data.set(url,{semesterStart:'2026-09-15',semesterEnd:'2026-12-31',holidays:['2026-12-25'],classes:[event]});const body=s.get({class:'class-1'}).body;
 assert.match(body,/DTSTART;TZID=Europe\/Tirane:20260918T094500/);assert.match(body,/RRULE:FREQ=WEEKLY;UNTIL=20261231T225959Z/);assert.match(body,/EXDATE;TZID=Europe\/Tirane:20261225T094500/);assert.match(body,/EXDATE;TZID=Europe\/Tirane:20261113T094500/);assert.match(body,/BEGIN:VTIMEZONE/);assert.match(body,/TZOFFSETTO:\+0200/);assert.match(body,/TZOFFSETTO:\+0100/);
 s.data.set(url,{semesterStart:'2026-09-15',semesterEnd:'2026-12-31',classes:[{...event,room:'Salla 201',start:'11:00',end:'12:30'}]});const changed=s.get({class:'class-1'}).body;assert.match(changed,/UID:class-1@/);assert.match(changed,/LOCATION:Salla 201/);assert.match(changed,/DTSTART;TZID=Europe\/Tirane:20260918T110000/);
 s.data.set(url,{classes:[]});assert.doesNotMatch(s.get({class:'class-1'}).body,/BEGIN:VEVENT/);
});
test('source failures do not masquerade as cancellations and parameters cannot access private sources',()=>{
 const s=service();s.data.set(s.prefix+'publicBookings/id1',{error:503});assert.throws(()=>s.get({booking:'id1'}),/unavailable/);assert.throws(()=>s.get({class:'class-1'}),/unavailable/);
 for(const p of [{},{booking:'id1',class:'class-1'},{booking:'../reservations/private'},{class:'https://example.org'},{booking:['id1','id2']}])assert.throws(()=>s.get(p));
 assert(!s.calls.some(url=>url.includes('/reservations/')));
});
test('a dated cancellation excludes only that class occurrence and restoration removes the exception',()=>{
 const s=service(),url='https://filozofiku.github.io/calendar-classes.json';
 const event={id:'class-1',d:4,start:'09:45',end:'11:15',title:'Course',tag:'Ligjërata',teacher:'Teacher',groups:'Group',room:'Room',updatedAt:'2026-11-01T00:00:00Z'};
 const info={subject:event.title,start:event.start,end:event.end,room:event.room,teachers:[event.teacher],groups:['Group Automatic Subgroup']};
 s.data.set(url,{semesterStart:'2026-09-15',semesterEnd:'2026-12-31',holidays:['2026-12-25'],classes:[event]});
 const before=s.get({class:event.id}).body;
 s.put('calendarDays/2026-11-20',{fetActive:true,cancelledClasses:{'class-1':{by:'t',class:info}}},'2026-11-20T08:00:00Z');
 // A different class on another date must not exclude this class.
 s.put('calendarDays/2026-11-27',{fetActive:true,cancelledClasses:{'class-other':{class:{...info,teachers:['Other teacher']}}}},'2026-11-20T08:00:00Z');
 const cancelled=s.get({class:event.id}).body;
 assert.match(cancelled,/EXDATE;TZID=Europe\/Tirane:20261120T094500/);
 assert.doesNotMatch(cancelled,/EXDATE[^\r\n]*20261127/);
 assert.match(cancelled,/EXDATE;TZID=Europe\/Tirane:20261225T094500/);
 assert.match(cancelled,/RRULE:FREQ=WEEKLY/);assert.match(cancelled,/UID:class-1@filozofiku.github.io/);
 assert.equal((cancelled.match(/BEGIN:VEVENT/g)||[]).length,1);
 assert.notEqual(cancelled.match(/SEQUENCE:(\d+)/)[1],before.match(/SEQUENCE:(\d+)/)[1]);
 s.put('calendarDays/2026-11-20',{fetActive:true,cancelledClasses:{}},'2026-11-21T08:00:00Z');
 const restored=s.get({class:event.id}).body;
 assert.doesNotMatch(restored,/EXDATE[^\r\n]*20261120/);assert.match(restored,/UID:class-1@filozofiku.github.io/);
 assert.notEqual(restored.match(/SEQUENCE:(\d+)/)[1],cancelled.match(/SEQUENCE:(\d+)/)[1]);
});
test('cancellation matching supports retained calendar IDs and multiple teachers',()=>{
 const s=service(),event={id:'class-legacy',d:0,start:'10:00',end:'11:00',title:'Co-taught class',teacher:'Teacher B',groups:'Year',room:'',updatedAt:'2026-11-01T00:00:00Z'};
 s.data.set('https://filozofiku.github.io/calendar-classes.json',{semesterStart:'2026-09-15',semesterEnd:'2026-12-31',classes:[event]});
 s.put('calendarDays/2026-11-23',{fetActive:true,cancelledClasses:{'class-123':{class:{subject:event.title,start:event.start,end:event.end,room:'',teachers:['Teacher A','Teacher B'],groups:['Group A','Group B']}}}});
 assert.match(s.get({class:event.id}).body,/EXDATE;TZID=Europe\/Tirane:20261123T100000/);
});
test('the feed deployment permits anonymous readers while calendar sync remains user-owned',()=>{
 const feed=JSON.parse(readFileSync(new URL('../calendar-service/appsscript.json',import.meta.url)));
 const sync=JSON.parse(readFileSync(new URL('../calendar-sync/appsscript.json',import.meta.url)));
 assert.deepEqual(feed.webapp,{access:'ANYONE_ANONYMOUS',executeAs:'USER_DEPLOYING'});
 assert.equal(sync.webapp.executeAs,'USER_ACCESSING');
});
test('class identities survive moves and title changes, without merging distinct weekly sessions',()=>{
 const one={d:1,start:'10:00',end:'11:00',title:'Histori',tag:'Ligjërata',groups:'Histori-1BA',teacher:'Arta',room:'Salla 1'},two={...one,d:3};
 const previous=[{...one,id:'class-1'},{...two,id:'class-2'}];
 const moved={...one,d:2,start:'11:00',end:'12:00',room:'Salla 2'};const next=reconcileClasses([moved,two],previous);assert.equal(next[0].id,'class-1');assert.equal(next[1].id,'class-2');
 const renamed={...two,title:'Histori e re'};assert.equal(reconcileClasses([one,renamed],previous)[1].id,'class-2');assert.notEqual(classKey(moved),classKey(one));
});
test('all published classes retain their FET IDs and match the HTML used by the site',()=>{
 const catalog=JSON.parse(readFileSync(new URL('../public-schedule/calendar-classes.json',import.meta.url)));
 assert(catalog.classes.length>0);assert.equal(new Set(catalog.classes.map(e=>e.id)).size,catalog.classes.length);assert(catalog.classes.every(e=>/^class-(?:\d+|[a-f0-9]{24})$/.test(e.id)&&e.key===classKey(e)));
 assert.equal(catalog.resourceVersion,1);assert(catalog.classes.every(e=>Array.isArray(e.teacherIds)&&e.teacherIds.length&&Array.isArray(e.groupIds)&&typeof e.roomId==='string'));
});

test('public source cache expires, manual reads refresh immediately and source failures are never cached',()=>{
 const s=service({cached:true});s.put('periods/p1',{start:'10:00',end:'11:00'});s.put('rooms/r1',{name:'Room'});
 const booking={title:'Original',date:'2026-12-10',periodIds:['p1'],roomId:'r1'};s.put('publicBookings/one',booking);
 assert.match(s.get({booking:'one'}).body,/SUMMARY:Original/);assert.equal(s.calls.length,4);
 s.get({booking:'one'});assert.equal(s.calls.length,5);
 s.put('publicBookings/one',{...booking,title:'Changed'});
 assert.equal(s.fresh({booking:'one'}).title,'Changed');assert.equal(s.calls.length,9);
 assert.match(s.get({booking:'one'}).body,/SUMMARY:Changed/);assert.equal(s.calls.length,10);
 s.tick(21600001);s.data.set(s.prefix+'publicBookings/one',{error:429});
 assert.throws(()=>s.get({booking:'one'}),/unavailable/);assert.throws(()=>s.get({booking:'one'}),/unavailable/);
 s.put('publicBookings/one',{...booking,title:'Recovered'});assert.match(s.get({booking:'one'}).body,/SUMMARY:Recovered/);
 s.tick(21600001);s.data.delete(s.prefix+'publicBookings/one');assert.doesNotMatch(s.get({booking:'one'}).body,/BEGIN:VEVENT/);
 s.put('publicBookings/one',booking);assert.match(s.get({booking:'one'}).body,/SUMMARY:Original/);
 assert([...s.cache.keys()].every(key=>/^calendar-source:v2:2026-12-20T00:00:00Z:(publicBookings|periods|rooms|publicSchedule)\//.test(key)));
});
test('cache eviction, unavailable cache and large public documents still permit fresh reads',()=>{
 const s=service({cached:true});s.put('publicBookings/one',{title:'Large',date:'2026-12-10',periodIds:['p1'],description:'x'.repeat(26000)});s.put('periods/p1',{start:'10:00',end:'11:00'});
 s.get({booking:'one'});assert(!s.cache.has('calendar-source:v1:publicBookings/one'));
 s.cache.clear();s.cache.set=()=>{throw Error('cache unavailable');};
 assert.match(s.get({booking:'one'}).body,/SUMMARY:Large/);
 s.data.set(s.prefix+'publicBookings/bad',{fields:{}});assert.throws(()=>s.get({booking:'bad'}),/Invalid calendar source/);
 assert(!s.cache.has('calendar-source:v1:publicBookings/bad'));
});
