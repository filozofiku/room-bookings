import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {registerHooks} from 'node:module';
const root=fileURLToPath(new URL('..',import.meta.url)).replace(/\/$/,'');
const shim=`export const doc=(db,...parts)=>{const path=parts.length?parts.join('/'):db.path+'/audit-notice-'+(++globalThis.__auditId);return {path,id:path.split('/').at(-1)};};export const collection=(db,path)=>({path});export const serverTimestamp=()=>({toMillis:()=>1234});export const runTransaction=(db,callback)=>db.runTransaction(callback);`;
registerHooks({resolve(specifier,context,next){if(specifier==='firebase/firestore')return {url:'data:text/javascript,'+encodeURIComponent(shim),shortCircuit:true};return next(specifier,context);}});
globalThis.__auditId=0;
const firestore=await import('firebase/firestore');
const {setClassCancelled}=await import(root+'/src/class-cancellations.js');
const {updateReservation}=await import(root+'/src/update-reservation.js');
const {notifyTeachers}=await import(root+'/src/teacher-notifications.js');
const {recordActivity}=await import(root+'/src/activity-events.js');
const {BookingError}=await import(root+'/src/booking-ui.js');
const {changeOccupancy}=await import(root+'/src/booking-occupancy.js');
const {slotKeys}=await import(root+'/src/booking-resources.js');
const {deliverCancellation}=await import(root+'/mailer/cancellation-email.js');
const main=readFileSync(root+'/src/main.js','utf8');
const cancelSource=main.slice(main.indexOf('async function cancelReservation('),main.indexOf('function openLinkedSection(',main.indexOf('async function cancelReservation(')));
const deps=['doc','runTransaction','db','BookingError','bt','slotKeys','currentUser','canCancelAll','serverTimestamp','notifyTeachers','recordActivity','changeOccupancy'];
const makeCancel=new Function(...deps,cancelSource+'; return cancelReservation;');
const date='2026-12-07',timestamp=ms=>({toMillis:()=>ms}),actor={uid:'actor',displayName:'Teacher A',email:'a@uni-pr.edu'};
function fixture({teachers=['ta'],elevated=false,owner='actor'}={}){
 const booking={title:'Audit activity',date,roomId:'',periodIds:['p1'],groupIds:[],teacherIds:teachers,ownerUid:owner,creatorName:owner==='actor'?'Teacher A':'Teacher B',createdAt:timestamp(0),mode:'physical',onlineUrl:'',eventType:'Panel',isPublic:false,description:''};
 const store=new Map([
 ['users/actor',{active:true,role:'teacher',teacherIds:['ta'],email:'a@uni-pr.edu',canCancelAll:elevated}],
 ['users/b',{active:true,role:'teacher',teacherIds:['tb'],email:'b@uni-pr.edu'}],
 ['settings/control',{bookingOpen:true,startDate:'2026-01-01',endDate:'2026-12-31'}],
 ['calendarDays/'+date,{weekday:'1',fetActive:false,bookingAllowed:true}],
 ['resourceCatalog/current',{teachers:{ta:'Teacher A',tb:'Teacher B'},groups:{}}],
 ['reservations/event',booking],['publicBookings/event',booking],
 ['eventDays/'+date,{bookings:Object.fromEntries(slotKeys(booking).map(k=>[k,'event']))}],
 ['regularClasses/class-1',{weekday:'1',roomId:'',groupIds:[],teacherIds:teachers,periodIds:['p1'],keys:slotKeys(booking),publicInfo:{subject:'Audit class',start:'09:00',end:'09:15',room:'',teachers:teachers.map(t=>t==='ta'?'Teacher A':'Teacher B'),groups:[]}}]
 ]);
 const snap=ref=>({id:ref.id||ref.path.split('/').at(-1),exists:()=>store.has(ref.path),data:()=>store.get(ref.path)});
 const reads=[];const db={runTransaction:async callback=>{const writes=[];const result=await callback({get:async ref=>{reads.push(ref.path);return snap(ref);},set:(ref,value)=>writes.push(()=>store.set(ref.path,value)),update:(ref,value)=>writes.push(()=>store.set(ref.path,{...store.get(ref.path),...value})),delete:ref=>writes.push(()=>store.delete(ref.path))});for(const write of writes)write();return result;}};
 return {store,booking,db,reads};
}
async function deliver(f){
 const sent=[];
 const read=path=>({id:path.split('/').at(-1),path,get:async()=>({exists:f.store.has(path),data:()=>f.store.get(path)})});
 const db={doc:read,collection:name=>({
 get:async()=>({docs:name==='periods'?[{id:'p1',data:()=>({start:'09:00',end:'09:15'})}]:[...f.store].filter(([path])=>path.startsWith(name+'/')).map(([path,data])=>({id:path.split('/')[1],data:()=>data}))}),
 where:(field,op,value)=>({get:async()=>({docs:[...f.store].filter(([path,data])=>path.startsWith(name+'/')).filter(([,data])=>data[field]?.includes(value)).map(([path,data])=>({id:path.split('/')[1],data:()=>data}))})})
 }),runTransaction:async callback=>callback({get:async ref=>({exists:f.store.has(ref.path),data:()=>f.store.get(ref.path)}),update:(ref,patch)=>f.store.set(ref.path,{...f.store.get(ref.path),...patch})})};
 const queue=[...f.store.keys()].filter(path=>/^(teacherNotifications|modificationNotifications|cancellationNotifications)\//.test(path));
 for(const path of queue)await deliverCancellation(read(path),{db,auth:{getUser:async uid=>f.store.get('users/'+uid)||{}},send:async mail=>sent.push(mail.to),now:()=>10000,timestamp,token:'audit'});
 return {recipients:sent.sort(),teacherJobs:queue.filter(path=>path.startsWith('teacherNotifications/')).length};
}
const cases=[];
function scenario(name,action,options,expected){cases.push({name,action,options,expected});}
scenario('Self reservation','create',{teachers:['ta']},[]);
scenario('Reservation on behalf of another teacher','create',{teachers:['tb']},['b@uni-pr.edu']);
scenario('Reservation involving self and co-teacher','create',{teachers:['ta','tb']},['b@uni-pr.edu']);
scenario('Self edit','edit',{teachers:['ta']},[]);
scenario('Creator edits another selected teacher’s activity','edit',{teachers:['tb']},['b@uni-pr.edu']);
scenario('Edit involving self and co-teacher','edit',{teachers:['ta','tb']},['b@uni-pr.edu']);
scenario('Self reservation cancellation by ordinary owner','cancel',{teachers:['ta']},[]);
scenario('Ordinary owner cancels reservation for another teacher','cancel',{teachers:['tb']},['b@uni-pr.edu']);
scenario('Ordinary owner cancels shared reservation','cancel',{teachers:['ta','tb']},['b@uni-pr.edu']);
scenario('Elevated owner cancels reservation for another teacher','cancel',{teachers:['tb'],elevated:true},['b@uni-pr.edu']);
scenario('Elevated user cancels another teacher’s own reservation','cancel',{teachers:['tb'],elevated:true,owner:'b'},['b@uni-pr.edu']);
scenario('Ordinary teacher cancels own regular class','class',{teachers:['ta']},[]);
scenario('Ordinary teacher cancels shared regular class','class',{teachers:['ta','tb']},['b@uni-pr.edu']);
scenario('Elevated teacher cancels own regular class','class',{teachers:['ta'],elevated:true},[]);
scenario('Elevated teacher cancels shared regular class','class',{teachers:['ta','tb'],elevated:true},['b@uni-pr.edu']);
scenario('Elevated user cancels another teacher’s regular class','class',{teachers:['tb'],elevated:true},['b@uni-pr.edu']);
for(const s of cases)await test(s.name,async()=>{
 const f=fixture(s.options);
 if(s.action==='create')notifyTeachers({set:(ref,value)=>f.store.set(ref.path,value)},f.db,'event',f.booking,actor.uid,'created');
 if(s.action==='edit')await updateReservation(f.db,'event',0,{...f.booking,title:'Updated title'},actor);
 if(s.action==='cancel')await makeCancel(firestore.doc,firestore.runTransaction,f.db,BookingError,t=>t,slotKeys,actor,!!s.options.elevated,firestore.serverTimestamp,notifyTeachers,recordActivity,changeOccupancy)('event','Audit cancellation');
 if(s.action==='class'){f.store.set('calendarDays/'+date,{weekday:'1',fetActive:true,bookingAllowed:true});f.store.set('eventDays/'+date,{bookings:{}});await setClassCancelled(f.db,'class-1',date,true,actor,'Audit cancellation');}
 const observed=await deliver(f);assert.deepEqual(observed.recipients,s.expected);
});

await test('Cancellation avoids occupancy reads while restoration still checks fresh conflicts',async()=>{
 const f=fixture();f.store.set('calendarDays/'+date,{weekday:'1',fetActive:true,bookingAllowed:true});f.store.set('eventDays/'+date,{bookings:{}});
 await setClassCancelled(f.db,'class-1',date,true,actor,'Audit cancellation');
 assert.equal(f.reads.includes('eventDays/'+date),false);
 f.reads.length=0;f.store.set('eventDays/'+date,{bookings:{ta__p1:'another-reservation'}});
 await assert.rejects(setClassCancelled(f.db,'class-1',date,false,actor),/nuk mund të rikthehet/);
 assert.equal(f.reads.includes('eventDays/'+date),true);assert(f.store.get('calendarDays/'+date).cancelledClasses['class-1']);
 f.store.set('eventDays/'+date,{bookings:{}});await setClassCancelled(f.db,'class-1',date,false,actor);
 assert.equal(f.store.get('calendarDays/'+date).cancelledClasses['class-1'],undefined);
});
