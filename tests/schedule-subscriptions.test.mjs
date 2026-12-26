import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timestamp} from '../mailer/firestore-rest.js';
import {isStudentEmail,subscriptionKey,identifySubscribedClass,examSubscription,subscriptionSelections} from '../public-schedule/student-subscription-model.js';
import {matchesSelection,subscribedToChange,scheduleChangeEmail,processScheduleChanges} from '../mailer/schedule-change-email.js';

const catalog={rooms:{r1:'Room 1',r2:'Room 2'},teachers:{t1:'Teacher'},groups:{g1:'Group'},groupNames:{g1:'Group Automatic Subgroup'}};
const periods=[{id:'p1',start:'09:00',end:'09:15'},{id:'p2',start:'09:15',end:'09:30'}];
const booking={title:'Course',date:'2026-12-21',roomId:'r1',teacherIds:['t1'],groupIds:['g1'],periodIds:['p1'],isPublic:false};
const event={source:'reservation',entityId:'event',action:'created',before:null,after:booking,occurredAt:timestamp(200),status:'pending'};
const group={kind:'subgroups',name:'Group Automatic Subgroup'},room={kind:'rooms',name:'Room 1'},teacher={kind:'teachers',name:'Teacher'};
const individual={kind:'activities',name:'class',title:'Course',booking:false,source:group,lesson:{d:0,start:'09:00',end:'09:15',t:'Course',a:'Ligjërata',r:'Room 1',p:'Teacher',g:'Group'}};
const selection=(items,patch={})=>({email:'ana@student.uni-pr.edu',active:true,createdAt:timestamp(100),updatedAt:timestamp(100),selections:Object.fromEntries(items.map(item=>[subscriptionKey(item),timestamp(100)])),...patch});
test('only exact student domains are accepted',()=>{
 for(const email of ['a@student.uni-pr.edu','A.Name@STUDENT.UNI-PR.EDU'])assert(isStudentEmail(email));
 for(const email of ['@student.uni-pr.edu','a@uni-pr.edu','a@student.uni-pr.edu.evil','a@otherstudent.uni-pr.edu','a@gmail.com',' a@student.uni-pr.edu','a..b@student.uni-pr.edu','a@student.uni-pr.edu\n'])assert(!isStudentEmail(email),email);
});
test('matching covers groups, rooms, teachers and specific bookings; both sides of edits receive changes',()=>{
 for(const item of [group,room,teacher])assert(matchesSelection(item,event,catalog,periods));
 assert(!matchesSelection({...group,name:'Other group'},event,catalog,periods));
 assert(matchesSelection({...individual,booking:true,id:'event'},event,catalog,periods));
 assert(!matchesSelection({...individual,booking:true,id:'other'},event,catalog,periods));
 const edit={...event,action:'edited',before:booking,after:{...booking,roomId:'r2',groupIds:[],teacherIds:[]}};
 for(const item of [group,room,teacher,{kind:'rooms',name:'Room 2'}])assert(matchesSelection(item,edit,catalog,periods));
});
test('individual teaching subscriptions retain stable class IDs across repeated timetable and move edits',()=>{
 const item=identifySubscribedClass(individual,[{id:'class-1',d:0,start:'09:00',end:'09:15',title:'Course',tag:'Ligjërata',room:'Room 1',teacher:'Teacher'}]);
 assert.deepEqual(item.classIds,['class-1']);
 assert(matchesSelection(item,{source:'timetable',entityId:'class-1'}));
 assert(!matchesSelection(item,{source:'timetable',entityId:'class-2'}));
 const moved={...event,after:{...booking,title:'Course renamed',date:'2026-12-22',roomId:'r2',classMove:{classId:'class-1',original:booking}}};
 assert(matchesSelection(item,moved,catalog,periods));
 assert(matchesSelection(item,{...moved,action:'cancelled',before:moved.after,after:null},catalog,periods));
 assert(!matchesSelection(item,event,catalog,periods),'unrelated reservation sharing the course title is excluded');
});
test('new selections receive only subsequent changes; existing selections keep their start time',()=>{
 assert(subscribedToChange(selection([group]),event,catalog,periods));
 assert(!subscribedToChange(selection([group],{active:false}),event,catalog,periods));
 assert(subscribedToChange(selection([group],{email:'faculty@uni-pr.edu'}),event,catalog,periods));
 assert(!subscribedToChange(selection([group],{email:'invalid address'}),event,catalog,periods));
 assert(!subscribedToChange(selection([group],{createdAt:timestamp(300)}),event,catalog,periods));
 assert(!subscribedToChange(selection([group],{selections:{[subscriptionKey(group)]:timestamp(300)}}),event,catalog,periods));
 assert(subscribedToChange(selection([group],{updatedAt:timestamp(400)}),event,catalog,periods));
});
function fixture(){
 const records=new Map([['scheduleChangeEvents/change',event],['scheduleSubscriptions/ana',selection([group,room,teacher])],['scheduleSubscriptions/bob',selection([room],{email:'bob@student.uni-pr.edu'})],['resourceCatalog/current',catalog],...periods.map(p=>['periods/'+p.id,p])]);
 const snapshot=path=>({id:path.split('/').at(-1),data:()=>records.get(path)}),sent=[];let hook=()=>{},fail='';let chain=Promise.resolve();
 const db={doc:path=>({path,...snapshot(path),get:async()=>snapshot(path)}),collection:name=>({get:async()=>({docs:[...records.keys()].filter(p=>p.startsWith(name+'/')&&p.split('/').length===2).map(snapshot)})}),pending:async name=>[...records].filter(([p,d])=>p.startsWith(name+'/')&&p.split('/').length===2&&d.status!=='sent').map(([p])=>db.doc(p)),runTransaction:cb=>{
  const promise=chain.then(()=>cb({get:ref=>ref.get(),update:(ref,patch)=>{records.set(ref.path,{...records.get(ref.path),...patch});if(ref.path.includes('/deliveries/')&&patch.status==='sending')hook();}}));chain=promise.catch(()=>{});return promise;
 }};
 const run=()=>processScheduleChanges({db,token:'token',now:()=>1000,send:async mail=>{if(mail.to===fail)throw Error('smtp-failed');sent.push(mail);}});
 return {records,sent,run,setFail:value=>fail=value,afterClaim:callback=>hook=callback};
}
test('overlapping subscriptions send one private email per change and repeat runs do not resend',async()=>{
 const f=fixture();await f.run();await f.run();assert.deepEqual(f.sent.map(m=>m.to),['ana@student.uni-pr.edu','bob@student.uni-pr.edu']);
 assert.equal(f.records.get('scheduleChangeEvents/change').status,'sent');assert(f.sent.every(m=>!m.text.includes('@student.uni-pr.edu')));
});
test('partial failures retry only unsent recipients and leave the event queued',async()=>{
 const f=fixture();f.setFail('bob@student.uni-pr.edu');await assert.rejects(f.run());assert.equal(f.sent.length,1);assert.equal(f.records.get('scheduleChangeEvents/change').status,'pending');
 f.setFail('');await f.run();assert.equal(f.sent.length,2);assert.equal(f.records.get('scheduleChangeEvents/change/deliveries/bob').attempts,2);
});
test('stop is rechecked after claiming queued mail; parallel workers respect receipt leases',async()=>{
 const f=fixture();f.afterClaim(()=>f.records.set('scheduleSubscriptions/ana',selection([group],{active:false})));await f.run();assert.deepEqual(f.sent.map(m=>m.to),['bob@student.uni-pr.edu']);
 const g=fixture();await Promise.allSettled([g.run(),g.run()]);await g.run();assert.equal(g.sent.length,2);
});
test('each change is retained even when a reservation is created, moved and cancelled before delivery',async()=>{
 const f=fixture();f.records.delete('scheduleSubscriptions/bob');
 f.records.set('scheduleChangeEvents/edit',{...event,action:'edited',before:booking,after:{...booking,roomId:'r2'}});
 f.records.set('scheduleChangeEvents/cancel',{...event,action:'cancelled',before:{...booking,roomId:'r2'},after:null});
 await f.run();assert.equal(f.sent.length,3);assert.match(f.sent[1].text,/Room 1[\s\S]*Room 2/);assert.match(f.sent[2].subject,/anulua/);
});
test('regular cancellations, restoration, movement and official import emails explain the change',()=>{
 const lesson={weekday:'1',publicInfo:{subject:'Course',tag:'Ligjërata',start:'09:00',end:'09:15',room:'Room 1',teachers:['Teacher'],groups:['Group Automatic Subgroup']}};
 const regular={source:'regular',entityId:'class-1',date:'2026-12-21',lesson,before:null,after:{reason:'Unavailable'},action:'cancelled'};
 assert(matchesSelection(individual,regular,catalog,periods));assert.match(scheduleChangeEmail(regular,catalog,periods).text,/Unavailable/);
 assert.match(scheduleChangeEmail({...regular,after:null,before:regular.after,action:'restored'},catalog,periods).subject,/rikthye/);
 assert.match(scheduleChangeEmail({...event,after:{...booking,roomId:'r2',classMove:{original:booking,reason:'Move reason'}}},catalog,periods).text,/Mësimi u zhvendos[\s\S]*Room 1[\s\S]*Room 2[\s\S]*Move reason/);
 assert.match(scheduleChangeEmail({source:'timetable',entityId:'class-1',before:lesson,after:null,action:'updated'},catalog,periods).text,/Më parë/);
});

test('whole-year exam subscriptions match only confirmed exams and preserve start times across cohorts and modes',()=>{
 const first=examSubscription('eg_16'),second=examSubscription('eg_17');
 assert.equal(first.name,'Psikologji-1BA');assert.equal(subscriptionSelections(selection([first])).length,1);
 assert.equal(subscriptionSelections(selection([{...first,groupId:'eg_missing'}])).length,0);
 assert.equal(subscriptionSelections(selection([{...first,name:'Wrong group'}])).length,0);
 const exam={...booking,eventType:'Provim',mode:'physical',groupIds:['eg_16','eg_18']};
 for(const mode of ['physical','online','submission']){
  const change={...event,after:{...exam,mode}};
  assert(matchesSelection(first,change,catalog,periods));assert(!matchesSelection(second,change,catalog,periods));
  assert(subscribedToChange(selection([first]),change,catalog,periods));
  assert(!subscribedToChange(selection([first],{selections:{[subscriptionKey(first)]:timestamp(300)}}),change,catalog,periods));
 }
 assert(!matchesSelection(first,{...event,after:{...exam,eventType:'Panel'}},catalog,periods));
 assert(!matchesSelection(first,{...event,source:'regular',lesson:{}},catalog,periods));
 const edit={...event,action:'edited',before:exam,after:{...exam,groupIds:['eg_17']}};
 for(const item of [first,second])assert(matchesSelection(item,edit,catalog,periods));
 assert(matchesSelection(first,{...event,action:'cancelled',before:exam,after:null},catalog,periods));
 const email=scheduleChangeEmail({...event,after:exam},catalog,periods);
 assert.match(email.subject,/Provim i ri/);assert.match(email.text,/Psikologji-1BA/);assert.match(email.text,/Fizikisht/);assert(!email.text.includes('eg_16'));
});
test('exam email delivery deduplicates overlapping selections and honors removal before sending',async()=>{
 const f=fixture(),exam={...booking,eventType:'Provim',mode:'submission',roomId:'',groupIds:['eg_16','eg_17']};
 f.records.set('scheduleChangeEvents/change',{...event,after:exam});
 f.records.set('scheduleSubscriptions/ana',selection([examSubscription('eg_16'),examSubscription('eg_17')]));
 f.records.set('scheduleSubscriptions/bob',selection([examSubscription('eg_18')],{email:'bob@student.uni-pr.edu'}));
 await f.run();await f.run();assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,'ana@student.uni-pr.edu');assert.match(f.sent[0].text,/Dorëzim i detyrës/);
 const g=fixture();g.records.set('scheduleChangeEvents/change',{...event,after:exam});g.records.set('scheduleSubscriptions/ana',selection([examSubscription('eg_16')]));g.records.delete('scheduleSubscriptions/bob');
 g.afterClaim(()=>g.records.set('scheduleSubscriptions/ana',selection([],{active:false})));await g.run();assert.equal(g.sent.length,0);
});
