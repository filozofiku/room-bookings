import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,writeBatch,runTransaction,serverTimestamp} from 'firebase/firestore';
import {EXAM_GROUPS} from '../public-schedule/exams.js';
import {slotKeys,validPeriodRanges,conflictMessage} from '../src/booking-resources.js';
import {recordActivity} from '../src/activity-events.js';
import {updateReservation} from '../src/update-reservation.js';
import {submitReservationRequest,decideReservationRequest,submitReservationEditRequest,decideReservationEditRequest} from '../src/reservation-requests.js';
test('exam reservations enforce full-day cohorts atomically across roles, modes, edits and approvals',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-fet-exams',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('firestore.rules','utf8')}});
 const owner=env.authenticatedContext('owner',{name:'Owner'}).firestore(),manager=env.authenticatedContext('manager',{name:'Manager'}).firestore(),other=env.authenticatedContext('other',{name:'Other'}).firestore();
 const user={uid:'owner',displayName:'Owner'},admin={uid:'manager',displayName:'Manager'};
 const date='2027-01-15',nextDate='2027-01-16';
 const periods=Array.from({length:16},(_,i)=>({id:`p${String(i+1).padStart(2,'0')}`}));
 const base={title:'Exam',date,roomId:'r_one',periodIds:['p01'],groupIds:['eg_26'],teacherIds:[],eventType:'Provim',isPublic:false,mode:'physical',onlineUrl:'',description:'',location:'',ownerUid:'owner',creatorName:'Owner'};
 const seed=(path,data)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),data));
 async function reset(){
  await env.clearFirestore();
  await seed('users/owner',{active:true,role:'teacher'});await seed('users/other',{active:true,role:'teacher'});await seed('users/manager',{active:true,role:'admin',canCancelAll:true});
  await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-09-01',endDate:'2026-12-31',auditLoggingRequired:true,scheduleRevisionRequired:true,periodOrder:Object.fromEntries(periods.map((p,i)=>[p.id,i])),validPeriodRanges:validPeriodRanges(periods)});
  await seed('resourceCatalog/current',{groups:{g_one:'Teaching subgroup'},teachers:{},rooms:{r_one:'Salla 014',r_two:'Salla 101',r_9c3ca97a27ce:'Salla 102'}});
  for(const day of [date,nextDate,'2027-02-15','2027-01-14','2027-02-16'])await seed('calendarDays/'+day,{weekday:'5',bookingAllowed:true,fetActive:false});
 }
 async function create(db,id,data=base,{omitDaily=false,overwrite=false}={}){
  // Read-and-write the shared day document just as the booking client does.
  return runTransaction(db,async tx=>{
   const ref=doc(db,'eventDays',data.date),snap=await tx.get(ref),locks={...snap.data()?.bookings};
   if(!overwrite&&conflictMessage(data,locks,[]))throw Error('exam-conflict');
   const booking={...data,createdAt:serverTimestamp()},{ownerUid,...published}=booking;
   tx.set(doc(db,'reservations',id),booking);tx.set(doc(db,'publicBookings',id),published);
   recordActivity(tx,db,'created',id,booking,{uid:data.ownerUid,displayName:data.creatorName},{method:'direct'});
   for(const key of slotKeys(data).filter(key=>!omitDaily||!key.endsWith('__exam_day')))locks[key]=id;
   tx.set(ref,{bookings:locks,changedReservationId:id});
  });
 }
 async function cancel(id){
  return runTransaction(owner,async tx=>{
   const ref=doc(owner,'reservations',id),snap=await tx.get(ref),booking=snap.data();
   const dayRef=doc(owner,'eventDays',booking.date),day=await tx.get(dayRef),locks={...day.data().bookings};
   slotKeys(booking).forEach(key=>delete locks[key]);tx.set(dayRef,{bookings:locks,changedReservationId:id});
   tx.delete(ref);tx.delete(doc(owner,'publicBookings',id));recordActivity(tx,owner,'cancelled',id,booking,user);
  });
 }
 try{
  await reset();
  for(const patch of [{groupIds:[]},{groupIds:['g_one']},{groupIds:['eg_37']},{groupIds:['eg_26','eg_26']},{mode:'physical',roomId:''},{mode:'online'},{mode:'submission'},{mode:'other'},{date:'2027-01-14'},{date:'2027-02-16'},{eventType:'Panel'},{mode:'submission',onlineUrl:'https://example.test'}])await assertFails(create(owner,'invalid',{...base,...patch}));
  await assertFails(create(owner,'missing-lock',base,{omitDaily:true}));
  await assertSucceeds(create(owner,'first',{...base,groupIds:['eg_26','eg_27']}));
  for(const mode of ['physical','online','submission'])await assertFails(create(other,'collision',{...base,ownerUid:'other',creatorName:'Other',mode,roomId:mode==='physical'?'r_two':'',groupIds:['eg_27'],periodIds:['p03']},{overwrite:true}));
  await assertSucceeds(create(manager,'distinct',{...base,ownerUid:'manager',creatorName:'Manager',groupIds:['eg_28'],periodIds:['p03']}));
  await assertSucceeds(create(other,'next-day',{...base,date:nextDate,ownerUid:'other',creatorName:'Other'}));
  await assert.rejects(updateReservation(owner,'first',0,{...base,date:nextDate,groupIds:['eg_26','eg_27']},user),/tashmë një provim/);
  await assertSucceeds(updateReservation(owner,'first',0,{...base,groupIds:['eg_29'],mode:'submission',roomId:''},user));
  const locks=(await getDoc(doc(owner,'eventDays',date))).data().bookings;
  assert.ok(!locks.eg_26__exam_day&&!locks.eg_27__exam_day);assert.equal(locks.eg_29__exam_day,'first');
  await assertSucceeds(cancel('first'));assert.ok(!(await getDoc(doc(owner,'eventDays',date))).data().bookings.eg_29__exam_day);
  await assertSucceeds(create(owner,'freed',{...base,groupIds:['eg_29'],mode:'online',roomId:'',periodIds:['p04']}));
  await reset();
  const concurrent=await Promise.allSettled([create(owner,'race-a',base),create(other,'race-b',{...base,ownerUid:'other',creatorName:'Other',roomId:'r_two',periodIds:['p04']})]);
  assert.equal(concurrent.filter(result=>result.status==='fulfilled').length,1);
  await reset();
  // Pending requests never take locks; approval rechecks confirmed daily locks.
  const requested={...base,roomId:'r_9c3ca97a27ce'};
  const id=await assertSucceeds(submitReservationRequest(owner,requested,user));
  await assertSucceeds(create(manager,'late',{...base,ownerUid:'manager',creatorName:'Manager',roomId:'r_two',periodIds:['p04']}));
  await assert.rejects(decideReservationRequest(manager,id,'approved','Reviewed',admin),/tashmë një provim/);
  assert.ok((await getDoc(doc(owner,'reservationRequests',id))).exists());
  await reset();
  const proposal=await submitReservationRequest(owner,requested,user);
  await assertSucceeds(decideReservationRequest(manager,proposal,'approved','Reviewed',admin));
  assert.equal((await getDoc(doc(owner,'eventDays',date))).data().bookings.eg_26__exam_day,proposal);
  const edit=await submitReservationEditRequest(owner,proposal,0,{...base,studentEmails:[],date:nextDate,roomId:'r_two',mode:'physical'},user);
  await assertSucceeds(decideReservationEditRequest(manager,edit,'approved','Reviewed',admin));
  assert.ok(!(await getDoc(doc(owner,'eventDays',date))).data().bookings.eg_26__exam_day);
  assert.equal((await getDoc(doc(owner,'eventDays',nextDate))).data().bookings.eg_26__exam_day,proposal);
  await reset();
  await assertSucceeds(create(owner,'all-groups',{...base,groupIds:Object.keys(EXAM_GROUPS),periodIds:periods.map(p=>p.id)}));
  await assertSucceeds(updateReservation(owner,'all-groups',0,{...base,groupIds:Object.keys(EXAM_GROUPS),periodIds:periods.map(p=>p.id),title:'Updated',studentEmails:['one@student.uni-pr.edu']},user));
  await assertSucceeds(updateReservation(owner,'all-groups',1,{...base,date:nextDate,groupIds:Object.keys(EXAM_GROUPS),periodIds:periods.map(p=>p.id),studentEmails:['one@student.uni-pr.edu']},user));
  assert.ok(!(await getDoc(doc(owner,'eventDays',date))).data().bookings.eg_36__exam_day);
  assert.equal((await getDoc(doc(owner,'eventDays',nextDate))).data().bookings.eg_36__exam_day,'all-groups');
  await assertSucceeds(create(manager,'last-day',{...base,date:'2027-02-15',mode:'online',roomId:'',ownerUid:'manager',creatorName:'Manager'}));
 }finally{await env.cleanup();}
});
