import {readSavedSchedules,saveSchedules,isSavedActivity} from '../public-schedule/schedule-preferences.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {combinedAgenda,activityKey,deduplicateActivities} from '../public-schedule/personal-agenda.js';
import {activitySnapshot,compareSchedules,createScheduleObserver,selectionKey} from '../public-schedule/schedule-changes.js';
import {buildScheduleSearch,searchSchedules} from '../public-schedule/schedule-search.js';

const dates=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'];
const times=['08:00','08:15','08:30','08:45','09:00'];
const event={d:0,s:0,e:2,t:'Psikologji edukimi',a:'Ligjërata',p:'Teacher One',g:'Whole year',r:'Salla 127'};
const saved=[{kind:'subgroups',name:'Group 1 Automatic Subgroup'},{kind:'teachers',name:'Teacher One'},{kind:'rooms',name:'Salla 127'}];
const data={days:['E hënë','E martë','E mërkurë','E enjte','E premte','E shtunë','E diel'],times,
 subgroups:[{n:saved[0].name,l:'Group 1',e:[event]}],teachers:[{n:'Teacher One',l:'Teacher One',e:[event]},{n:'Teacher Other',l:'Teacher Other',e:[]}],
 rooms:[{n:'Salla 127',l:'Salla 127',e:[event]},{n:'Salla 101',l:'Salla 101',e:[]}]};
const days=Object.fromEntries(dates.map(date=>[date,{fetActive:true}]));
const booking={id:'new',title:'Booked course',date:dates[0],room:'Salla 127',slots:[{start:'08:30',end:'09:00'}],teachers:['Teacher One'],groups:['Group 1'],groupNames:['Group 1 Automatic Subgroup']};
const snapshot=(patch={})=>activitySnapshot({...event,date:dates[0],savedSources:[saved[0]],...patch},times);
function storage(){const map=new Map();return {map,getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};}

test('combined week deduplicates the same class across groups, teachers and rooms, including bookings',()=>{
 const rows=combinedAgenda(saved,data,{dates,days,rows:[booking],ready:true});assert.equal(rows.length,2);assert.equal(rows[0].savedSources.length,3);assert.equal(rows[1].savedSources.length,3);
 assert.equal(combinedAgenda([saved[2]],data,{dates,days,rows:[booking],ready:true}).length,2,'saved rooms contribute classes and reservations');
 assert.equal(combinedAgenda(saved,data,{dates,days:{...days,[dates[0]]:{fetActive:false}},ready:true}).length,0,'holidays do not show regular teaching');
 assert.equal(combinedAgenda(saved,data,{dates,days:{...days,[dates[0]]:null},ready:true}).length,0,'a confirmed absent calendar date is not scheduled teaching');
 assert.equal(combinedAgenda([{kind:'teachers',name:'Not in current timetable'}],data,{dates,days,ready:true}).length,0);
});
test('deduplication preserves distinct booking IDs, parallel roomless lessons and different teaching types',()=>{
 const rows=deduplicateActivities([{...event,booking:true,id:'a'},{...event,booking:true,id:'b'},{...event,r:'',p:'A',g:'Group A'},{...event,r:'',p:'B',g:'Group B'},{...event,a:'Ushtrime'},{...event,a:'Ligjërata'}]);
 assert.equal(rows.length,6);assert.notEqual(activityKey(rows[0]),activityKey(rows[1]));
});
test('dated cancellation remains visible once and preserves the official reason in a combined agenda',()=>{
 const cancellation={class:{subject:event.t,start:'08:00',end:'08:30',room:event.r,teachers:['Teacher One'],groups:[saved[0].name]},reason:'Teacher unavailable'};
 const rows=combinedAgenda(saved,data,{dates,days:{...days,[dates[0]]:{fetActive:true,cancelledClasses:{'class-1':cancellation}}},ready:true});
 assert.equal(rows.length,1);assert.equal(rows[0].cancelled,true);assert.equal(rows[0].cancellationReason,'Teacher unavailable');
});
test('change comparison recognises rooms, cancellations, timing, added and removed activities',()=>{
 assert.equal(compareSchedules([snapshot()],[snapshot({r:'Salla 101'})])[0].kind,'room');
 assert.equal(compareSchedules([snapshot()],[snapshot({cancelled:true})])[0].kind,'cancelled');
 assert.equal(compareSchedules([snapshot()],[snapshot({date:dates[1],s:2,e:4})])[0].kind,'rescheduled');
 assert.equal(compareSchedules([],[snapshot()])[0].kind,'added');
 const removed=compareSchedules([snapshot()],[])[0];assert.equal(removed.kind,'removed');assert.equal(removed.after,null,'absence alone does not confirm cancellation');
 assert.equal(compareSchedules([snapshot({cancelled:true})],[snapshot()])[0].kind,'restored');
});
test('stable reservation IDs identify combined title, room and timing edits without pairing unrelated classes',()=>{
 const first=snapshot({booking:true,id:'id1'}),last=snapshot({booking:true,id:'id1',t:'New title',r:'Salla 101',s:2,e:4,date:dates[1]});
 const changes=compareSchedules([first],[last]);assert.equal(changes.length,1);assert.equal(changes[0].before.id,changes[0].after.id);
 const parallel=snapshot({g:'Different group',r:'Salla 101'});assert.deepEqual(compareSchedules([snapshot()],[parallel]).map(c=>c.kind).sort(),['added','removed']);
 const ambiguous=[snapshot(),snapshot({s:2,e:4})],moved=[snapshot({date:dates[1]}),snapshot({date:dates[2]})];assert.equal(compareSchedules(ambiguous,moved).filter(c=>c.kind==='rescheduled').length,0);
});
test('an atomic move uses one before-to-after entry with the replacement, instead of a cancellation plus an addition',()=>{
 const source=snapshot({cancelled:true,moveReservationId:'replacement'}),replacement=snapshot({booking:true,id:'replacement',r:'Salla 101',s:2,e:4});
 const changes=compareSchedules([snapshot()],[source,replacement],{replacements:[replacement]});assert.equal(changes.length,1);assert.equal(changes[0].kind,'moved');assert.equal(changes[0].after.room,'Salla 101');
});
test('local comparisons use the last visit, retain a fixed baseline during live updates and support acknowledgement',()=>{
 const store=storage(),input={saved,week:dates[0],events:[snapshot()],verified:true,now:1000};const first=createScheduleObserver(store);
 assert.equal(first.observe(input).changes.length,0);
 const visit=createScheduleObserver(store),changed={...input,events:[snapshot({r:'Salla 101'})],now:2000};
 assert.equal(visit.observe(changed).changes[0].kind,'room');assert.equal(visit.observe({...changed,now:3000}).changes.length,1);
 assert.equal(visit.acknowledge({...changed,now:4000}).changes.length,0);
 assert.equal(createScheduleObserver(store).observe({...changed,now:5000}).changes.length,0);
});
test('incomplete data and a different saved selection cannot create false changes or overwrite a valid baseline',()=>{
 const store=storage(),watch=createScheduleObserver(store),input={saved,week:dates[0],events:[snapshot()],verified:true,now:1000};watch.observe(input);
 const before=JSON.stringify([...store.map]);assert.equal(watch.observe({...input,verified:false,events:[]}).state,'unverified');assert.equal(JSON.stringify([...store.map]),before);
 assert.equal(createScheduleObserver(store).observe({...input,events:[snapshot({r:'Salla 101'})],now:2000}).changes[0].kind,'room');
 assert.equal(watch.observe({...input,saved:[saved[0]],events:[],now:2000}).changes.length,0);
 assert.equal(selectionKey(saved),selectionKey([...saved].reverse()));
});
test('storage failures and corrupt snapshots keep browsing usable and local storage remains bounded',()=>{
 const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}},input={saved,week:dates[0],events:[snapshot()],verified:true};
 const result=createScheduleObserver(blocked).observe(input);assert.equal(result.stored,false);assert.equal(result.changes.length,0);
 const store=storage();store.setItem('faculty-schedule-observations-v1','{"version":1,"entries":[{"scope":"bad"}]}');const watch=createScheduleObserver(store);
 for(let i=0;i<8;i++)watch.observe({...input,week:'2026-12-'+String(i+1).padStart(2,'0')});
 assert.equal(JSON.parse(store.getItem('faculty-schedule-observations-v1')).entries.length,4);
 assert.equal(watch.observe({...input,events:Array.from({length:1001},()=>snapshot())}).state,'large');
});
test('one search finds courses, groups, teachers, rooms and current-week bookings with clear kinds',()=>{
 const index=buildScheduleSearch(data),room=searchSchedules(index,'127');assert.equal(room.rows[0].kind,'rooms');assert.equal(room.rows[0].name,'Salla 127');
 assert.equal(searchSchedules(index,'psikologji edukimi').rows[0].kind,'course');
 assert.equal(searchSchedules(index,'Teacher One').rows[0].kind,'teachers');assert.equal(searchSchedules(index,'Group 1').rows[0].kind,'subgroups');
 assert.equal(searchSchedules(index,'ligjerata').rows[0]?.kind,undefined,'classification does not accidentally masquerade as a title');
 assert.equal(searchSchedules(index,'Booked course',{bookings:[{...event,booking:true,id:'booking',t:'Booked course'}]}).rows[0].kind,'activity');
 assert.equal(searchSchedules(index,'does not exist').total,0);assert.equal(searchSchedules(index,'').total,0);
 const translated=buildScheduleSearch(data,v=>v==='Psikologji edukimi'?'Educational psychology':v);assert.equal(searchSchedules(translated,'educational psychology').rows[0].kind,'course');assert.equal(searchSchedules(translated,'Psikologji edukimi').rows[0].kind,'course');
});

test('a co-taught roomless lesson is combined through shared teachers or groups',()=>{
 const rows=deduplicateActivities([{...event,r:'',p:'Teacher One',g:'Group A'},{...event,r:'',p:'Teacher Two',g:'Group A'},{...event,r:'',p:'Teacher One · Teacher Two',g:''}]);assert.equal(rows.length,1);assert.equal(rows[0].p,'Teacher One · Teacher Two');
});

test('exam cohorts use the shared result list, saved selections, personal week and Today matching',()=>{
 const item={kind:'exams',name:'Psikologji-1BA',groupId:'eg_16'};
 const result=searchSchedules(buildScheduleSearch(data),'Psikologji-1BA',{kind:'exams'});
 assert.equal(result.total,1);assert.deepEqual(result.rows[0].target,item);
 assert.equal(searchSchedules(buildScheduleSearch(data),'Psikologji-1BA').total,0,'exam groups stay separate from teaching timetable searches');
 const saved=storage();assert(saveSchedules([item],saved));assert.deepEqual(readSavedSchedules(saved),[item]);
 const exam={...booking,eventType:'Provim',mode:'physical',groupIds:['eg_16','eg_17'],groups:['Psikologji-1BA','Psikologji-2BA']};
 const rows=combinedAgenda([item],data,{dates,days,rows:[exam,{...exam,id:'other',groupIds:['eg_18']},{...exam,id:'teaching',eventType:'Panel'}],ready:true});
 assert.equal(rows.length,1);assert.equal(rows[0].id,exam.id);assert(isSavedActivity(rows[0],[item],data));assert.deepEqual(rows[0].savedSources,[item]);
 assert(!isSavedActivity({...rows[0],a:'Panel'},[item],data));
 assert.deepEqual(readSavedSchedules({getItem:()=>JSON.stringify([{...item,groupId:'eg_99'}])}),[]);
});
