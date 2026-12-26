import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {sharedDay,changeOccupancy,occupancyConflict,examSessionKey} from '../src/booking-occupancy.js';
import {recordActivity} from '../src/activity-events.js';
import {notifyTeachers} from '../src/teacher-notifications.js';
import {validPeriodRanges} from '../src/booking-resources.js';
import {EXAM_GROUPS} from '../public-schedule/exams.js';
import {applyReservationEdit,updateReservation} from '../src/update-reservation.js';
import {submitReservationRequest,decideReservationRequest,submitReservationEditRequest,decideReservationEditRequest} from '../src/reservation-requests.js';
test('shared exam rooms enforce owners, exact claims, daily cohorts, approvals and safe release',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-shared-exams',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('firestore.rules','utf8')}});
 const user={uid:'a',displayName:'A'},other={uid:'b',displayName:'B'},admin={uid:'admin',displayName:'Admin'};
 const db=env.authenticatedContext('a',{name:'A'}).firestore(),bdb=env.authenticatedContext('b',{name:'B'}).firestore(),adb=env.authenticatedContext('admin',{name:'Admin'}).firestore();
 const date='2027-01-15',next='2027-01-16',periods=Array.from({length:16},(_,i)=>({id:'p'+String(i+1).padStart(2,'0')}));
 const base={title:'Exam',date,roomId:'r1',teacherIds:['t1'],groupIds:['eg_01'],periodIds:['p01','p02'],eventType:'Provim',mode:'physical',onlineUrl:'',location:'',description:'',isPublic:false,ownerUid:'a',creatorName:'A'};
 const seed=(path,data)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),data));
 const state=async day=>(await getDoc(doc(db,'eventDays',day||date))).data();
 async function reset(){await env.clearFirestore();for(const [id,teacherIds,elevated] of [['a',['t1'],false],['b',['t2'],false],['admin',[],true]])await seed('users/'+id,{active:true,role:'teacher',teacherIds,canCancelAll:elevated});await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',auditLoggingRequired:true,scheduleRevisionRequired:true,startDate:'2026-09-01',endDate:'2027-02-15',periodOrder:Object.fromEntries(periods.map((p,i)=>[p.id,i])),validPeriodRanges:validPeriodRanges(periods)});await seed('resourceCatalog/current',{rooms:{r1:'Room 1',r2:'Room 2',r_9c3ca97a27ce:'Salla 102'},groups:{g1:'Group'},teachers:{t1:'Teacher 1',t2:'Teacher 2'}});for(const day of [date,next]){await seed('calendarDays/'+day,{bookingAllowed:true,fetActive:false,weekday:'5'});await seed('eventDays/'+day,{...sharedDay(),changedReservationId:''});}}
 async function create(client,id,data=base,{forge,raw=false}={}){return runTransaction(client,async tx=>{console.log('Checking exam creation:',id);const ref=doc(client,'eventDays',data.date),old=(await tx.get(ref)).data();const booking={...data,createdAt:serverTimestamp()},{ownerUid,...published}=booking;let changed=changeOccupancy(raw?sharedDay():old,id,null,booking);if(forge)changed=forge(changed,old);tx.set(doc(client,'reservations',id),booking);tx.set(doc(client,'publicBookings',id),published);recordActivity(tx,client,'created',id,booking,{uid:data.ownerUid,displayName:data.creatorName},{method:'direct'});notifyTeachers(tx,client,id,booking,data.ownerUid,'created');tx.set(ref,changed);});}
 async function cancel(id){return runTransaction(db,async tx=>{const ref=doc(db,'reservations',id),booking=(await tx.get(ref)).data(),dayRef=doc(db,'eventDays',booking.date),day=(await tx.get(dayRef)).data();tx.set(dayRef,changeOccupancy(day,id,booking,null));tx.delete(ref);tx.delete(doc(db,'publicBookings',id));if(booking.studentEmails?.length)tx.set(doc(db,'studentChangeNotifications',id+'__cancel'),{reservationId:id,booking,recipients:booking.studentEmails,kind:'students',eventAction:'cancelled',reason:'',createdAt:serverTimestamp(),status:'pending'});recordActivity(tx,db,'cancelled',id,booking,user);notifyTeachers(tx,db,id,booking,user.uid,'cancelled');});}
 try{
  await reset();await assertSucceeds(create(db,'one'));const second={...base,groupIds:['eg_02'],periodIds:['p02','p03']};await assertSucceeds(create(db,'two',second));assert.equal(Object.keys((await state()).examRooms[examSessionKey(base)].bookings).length,2);
  await assert.rejects(create(bdb,'other',{...base,ownerUid:'b',creatorName:'B',teacherIds:['t2'],groupIds:['eg_03']}),/Salla/);
  await assert.rejects(create(db,'same-day',{...base,roomId:'r2',periodIds:['p04']}),/tashmë një provim/);
  await assert.rejects(create(db,'two-rooms',{...base,roomId:'r2',groupIds:['eg_03']}),/Mësimdhënësi/);
  await assertSucceeds(create(bdb,'later',{...base,ownerUid:'b',creatorName:'B',teacherIds:['t2'],groupIds:['eg_03'],periodIds:['p04']}));
  await assertSucceeds(cancel('one'));assert.match(occupancyConflict({...base,ownerUid:'b',groupIds:['eg_04'],periodIds:['p02']},await state()),/Salla/);
  await assertSucceeds(updateReservation(db,'two',0,{...second,title:'Updated'},user));await assertSucceeds(updateReservation(db,'two',1,{...second,date:next},user));assert.equal((await state()).examRooms[examSessionKey(base)],undefined);
  await assertSucceeds(create(bdb,'freed',{...base,ownerUid:'b',creatorName:'B',teacherIds:['t2'],groupIds:['eg_04']}));
  await reset();await assertSucceeds(create(db,'original'));await assertFails(create(db,'forged',{...base,groupIds:['eg_02']},{forge:changed=>({...changed,examBusy:{...changed.examBusy,[examSessionKey(base)]:'r1__p01'}})}));
  await assertFails(create(db,'tamper',{...base,groupIds:['eg_02']},{forge:changed=>{delete changed.examRooms[examSessionKey(base)].bookings.original;return changed;}}));
  // Bypass the client conflict check: the backend must reject a foreign owner.
  await assertFails(create(bdb,'forged-owner',{...base,ownerUid:'b',creatorName:'B',groupIds:['eg_03'],teacherIds:['t2']},{raw:true,forge:(changed,old)=>({...changed,bookings:{...old.bookings,...changed.bookings},examRooms:{...old.examRooms,...changed.examRooms},examBusy:{...old.examBusy,...changed.examBusy}})}));
  await reset();await seed('users/a',{active:true,role:'teacher',teacherIds:['t1'],requiresApproval:true});
  const request=await submitReservationRequest(db,base,user);await assertSucceeds(decideReservationRequest(adb,request,'approved','Reviewed',admin));
  const request2=await submitReservationRequest(db,{...base,groupIds:['eg_02']},user);await assertSucceeds(decideReservationRequest(adb,request2,'approved','Reviewed',admin));
  const edit=await submitReservationEditRequest(db,request2,0,{...base,groupIds:['eg_02'],date:next,studentEmails:[]},user);await assertSucceeds(decideReservationEditRequest(adb,edit,'approved','Reviewed',admin));
  assert(Object.hasOwn((await state()).examRooms[examSessionKey(base)].bookings,request));
  const foreignRequest=await submitReservationRequest(bdb,{...base,ownerUid:'b',creatorName:'B',teacherIds:['t2'],groupIds:['eg_03'],roomId:'r_9c3ca97a27ce'},other);await assertSucceeds(create(adb,'late',{...base,ownerUid:'admin',creatorName:'Admin',teacherIds:[],groupIds:['eg_04'],roomId:'r_9c3ca97a27ce'}));await assert.rejects(decideReservationRequest(adb,foreignRequest,'approved','Reviewed',admin),/Salla/);
  await reset();const race=await Promise.allSettled([create(db,'race-a'),create(bdb,'race-b',{...base,ownerUid:'b',creatorName:'B',teacherIds:['t2'],groupIds:['eg_02']})]);assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  await reset();await assertSucceeds(create(db,'original'));
  await assertFails(create(db,'downgrade',{...base,groupIds:['eg_02']},{forge:(changed,old)=>changeOccupancy({bookings:old.bookings},'downgrade',null,{...base,groupIds:['eg_02']})}));
  await reset();const online={...base,mode:'online',roomId:''};await assertSucceeds(create(db,'online',online));await assertSucceeds(create(bdb,'foreign',{...online,ownerUid:'b',creatorName:'B',teacherIds:['t2'],groupIds:['eg_02']}));
  await assertFails(runTransaction(db,async tx=>{const before=(await tx.get(doc(db,'reservations/online'))).data(),students=await tx.get(doc(db,'studentNotifications/online'));const proxy={get:ref=>tx.get(ref),delete:ref=>tx.delete(ref),update:(...args)=>tx.update(...args),set:(ref,value)=>{if(ref.path==='eventDays/'+date){value={...value,bookings:{...value.bookings}};delete value.bookings.eg_02__exam_day;value.bookings.eg_03__exam_day='foreign';}tx.set(ref,value);}};await applyReservationEdit(proxy,db,'online',before,{...online,groupIds:['eg_03'],periodIds:['p03','p04']},user,students);}));
  assert.equal((await state()).bookings.eg_02__exam_day,'foreign');
  // Moving an existing assignment deadline into a physical exam must succeed.
  await reset();await assertSucceeds(create(db,'physical'));
  const submission={...base,title:'Assignment',mode:'submission',roomId:'',groupIds:['eg_02'],periodIds:['p03']};
  await assertSucceeds(create(db,'submission',submission));
  const overlapping={...submission,periodIds:['p01']};
  await assertSucceeds(updateReservation(db,'submission',0,overlapping,user));
  assert.deepEqual((await getDoc(doc(db,'reservations/submission'))).data().teacherIds,['t1']);
  assert.equal((await state()).bookings.t1__p01,undefined);
  assert.match((await state()).examBusy[examSessionKey(base)],/t1__p01/);
  await assert.rejects(create(db,'duplicate-group',{...submission,periodIds:['p04']}),/tashmë një provim/);
  await assert.rejects(create(db,'live-online',{...overlapping,mode:'online',groupIds:['eg_03']}),/Mësimdhënësi/);
  await assertSucceeds(cancel('submission'));assert.match((await state()).examBusy[examSessionKey(base)],/t1__p01/);
  const laterSubmission={...submission,groupIds:['eg_03']};await assertSucceeds(create(db,'switch-mode',laterSubmission));
  await assertSucceeds(updateReservation(db,'switch-mode',0,{...laterSubmission,mode:'online'},user));
  assert.equal((await state()).bookings.t1__p03,'switch-mode');
  await assertSucceeds(updateReservation(db,'switch-mode',1,laterSubmission,user));assert.equal((await state()).bookings.t1__p03,undefined);

  await reset();await seed('eventDays/'+date,{...sharedDay(),examRoomStorage:'sessions-v1',changedReservationId:''});
  await assertSucceeds(create(db,'v1-assignment',submission));assert.equal((await state()).bookings.t1__p03,'v1-assignment');
  for(const n of [1,8,15]){await reset();const wide={...base,groupIds:Object.keys(EXAM_GROUPS),periodIds:periods.slice(0,n).map(p=>p.id),teacherIds:['t1','t2']};await assertSucceeds(create(db,'wide-'+n,wide));await assertSucceeds(updateReservation(db,'wide-'+n,0,{...wide,date:next},user));}
  await reset();const maximal={...base,groupIds:Object.keys(EXAM_GROUPS),periodIds:periods.map(p=>p.id)};await assertSucceeds(create(db,'max',maximal));await assertSucceeds(updateReservation(db,'max',0,{...maximal,title:'Updated'},user));await assertSucceeds(updateReservation(db,'max',1,{...maximal,date:next,studentEmails:['one@student.uni-pr.edu']},user));await assertSucceeds(cancel('max'));
 }finally{await env.cleanup();}
});
