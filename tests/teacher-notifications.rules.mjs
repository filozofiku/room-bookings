import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firestoreRest,timestamp} from '../mailer/firestore-rest.js';
import {deliverCancellation} from '../mailer/cancellation-email.js';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`);
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,getDocs,collection,writeBatch,serverTimestamp,updateDoc}=require('firebase/firestore');
test('elevated teaching cancellations and delegated reservations require authentic private teacher notices',async()=>{
 const project='demo-teacher-notices',env=await initializeTestEnvironment({projectId:project,firestore:{rules:readFileSync('firestore.rules','utf8')}});await env.clearFirestore();
 const owner=env.authenticatedContext('owner',{name:'Owner'}).firestore(),manager=env.authenticatedContext('manager',{name:'Manager'}).firestore(),other=env.authenticatedContext('other',{name:'Other'}).firestore(),admin=env.authenticatedContext('admin',{name:'Admin'}).firestore(),anon=env.unauthenticatedContext().firestore();
 const seed=(path,data)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),data));
 const date='2026-12-07';
 const lesson={weekday:'1',roomId:'',groupIds:[],teacherIds:['t1'],periodIds:['p1'],keys:['t1__p1'],publicInfo:{subject:'Course',start:'09:00',end:'09:15',room:'',teachers:['Other'],groups:[]}};
 const booking={title:'Activity',date,roomId:'',periodIds:['p1'],groupIds:[],teacherIds:['t1'],ownerUid:'owner',creatorName:'Owner',eventType:'Panel',isPublic:false,mode:'physical',onlineUrl:'',description:'',createdAt:serverTimestamp()};
 const notice=(kind,b=booking,patch={})=>({kind:'teacher-'+kind,source:'reservation',entityId:'event',booking:b,actorUid:kind==='created'?'owner':'manager',actorName:kind==='created'?'Owner':'Manager',reason:kind==='created'?'':'Reason',createdAt:serverTimestamp(),status:'pending',...patch});
 const create=(include=true,patch={})=>{
  const batch=writeBatch(owner),{ownerUid,...publicBooking}=booking;
  batch.set(doc(owner,'reservations/event'),booking);batch.set(doc(owner,'publicBookings/event'),publicBooking);batch.set(doc(owner,'eventDays',date),{bookings:{t1__p1:'event'},changedReservationId:'event'});
  if(include)batch.set(doc(owner,'teacherNotifications/event__created'),notice('created',booking,patch));return batch.commit();
 };
 const cancel=async(include=true,patch={})=>{
  const b=(await getDoc(doc(manager,'reservations/event'))).data(),batch=writeBatch(manager);
  batch.delete(doc(manager,'reservations/event'));batch.delete(doc(manager,'publicBookings/event'));batch.set(doc(manager,'eventDays',date),{bookings:{},changedReservationId:'event'});
  batch.set(doc(manager,'cancellationNotifications/event'),{booking:b,reason:'Reason',cancelledBy:'manager',cancellerName:'Manager',status:'pending',createdAt:serverTimestamp()});
  if(include)batch.set(doc(manager,'teacherNotifications/event__cancelled'),notice('cancelled',b,patch));return batch.commit();
 };
 const cancelClass=(context,id='class-notice',patch={},include=true)=>{
  const batch=writeBatch(context),entry={by:'t1',at:serverTimestamp(),class:lesson.publicInfo,reason:'Reason',notificationId:id};
  batch.update(doc(context,'calendarDays',date),{cancelledClasses:{'class-1':entry},releasedKeys:lesson.keys,changedClassId:'class-1',classChangeBy:'t1',classChangeAt:serverTimestamp()});
  if(include)batch.set(doc(context,'teacherNotifications',id),notice('cancelled',{title:'Course',date,roomId:'',periodIds:['p1'],teacherIds:['t1'],ownerUid:'manager'},{source:'regular',entityId:'class-1',...patch}));return batch.commit();
 };
 try{
  await seed('users/owner',{active:true,role:'teacher',teacherIds:['to'],email:'owner@uni-pr.edu'});
  await seed('users/other',{active:true,role:'teacher',teacherIds:['t1'],email:'other@uni-pr.edu'});
  await seed('users/manager',{active:true,role:'teacher',canCancelAll:true,email:'manager@uni-pr.edu'});
  await seed('users/admin',{active:true,role:'admin',canCancelAll:false,email:'admin@uni-pr.edu'});
  await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-09-01',endDate:'2026-12-31',periodOrder:{p1:0},validPeriodRanges:['p1']});
  await seed('resourceCatalog/current',{rooms:{},groups:{},teachers:{t1:'Other',to:'Owner'}});
  await seed('periods/p1',{start:'09:00',end:'09:15'});await seed('calendarDays/'+date,{weekday:'1',fetActive:false,bookingAllowed:true});
  await assertFails(create(false));
  for(const patch of [{actorUid:'manager'},{actorName:'Forged'},{recipients:['evil@example.test']},{booking:{...booking,title:'Forged'}},{status:'sent'}])await assertFails(create(true,patch));
  await assertSucceeds(create());await assertFails(getDocs(collection(owner,'users')));await assertSucceeds(getDocs(collection(manager,'users')));
  await assertFails(getDoc(doc(other,'teacherNotifications/event__created')));await assertFails(getDoc(doc(anon,'teacherNotifications/event__created')));await assertSucceeds(getDoc(doc(owner,'teacherNotifications/event__created')));
  await assertFails(cancel(false));await assertFails(cancel(true,{actorUid:'owner'}));await assertFails(cancel(true,{actorName:'Fake'}));await assertFails(cancel(true,{reason:'Fake'}));await assertSucceeds(cancel());
  await seed('calendarDays/'+date,{weekday:'1',fetActive:true,bookingAllowed:true});await seed('regularClasses/class-1',lesson);
  await assertFails(cancelClass(owner));await assertFails(cancelClass(admin));await assertFails(cancelClass(manager,'class-notice',{},false));
  for(const patch of [{actorUid:'owner'},{actorName:'Forged'},{entityId:'class-2'},{reason:'Forged'},{booking:{title:'Forged',date}}])await assertFails(cancelClass(manager,'class-notice',patch));
  await assertSucceeds(cancelClass(manager));
  const day=(await getDoc(doc(anon,'calendarDays',date))).data();assert.equal(day.cancelledClasses['class-1'].notificationId,'class-notice');
  await assertFails(setDoc(doc(manager,'teacherNotifications/extra'),notice('cancelled',undefined,{source:'regular',entityId:'class-1'})));
  // Exercise the real restricted REST worker, including private identity queries.
  const part=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const token=part({alg:'none',typ:'JWT'})+'.'+part({sub:'cancellation-mail-worker',user_id:'cancellation-mail-worker',aud:project,iss:'https://securetoken.google.com/'+project,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,cancellationMailWorker:true,firebase:{sign_in_provider:'custom',identities:{}}})+'.';
  const db=firestoreRest(project,token,fetch,`http://${process.env.FIRESTORE_EMULATOR_HOST}`),messages=[];
  const deps={db,auth:{getUser:async()=>{throw Error('Unexpected owner delivery');}},send:async mail=>messages.push(mail),now:Date.now,timestamp,token:'lease'};
  for(const id of ['event__created','event__cancelled','class-notice']){await deliverCancellation(db.doc('teacherNotifications/'+id),deps);await deliverCancellation(db.doc('teacherNotifications/'+id),deps);}
  assert.equal(messages.length,2);assert(messages.every(m=>m.to==='other@uni-pr.edu'&&m.text.includes('anuluar nga Manager')));
  const worker=env.authenticatedContext('cancellation-mail-worker',{cancellationMailWorker:true}).firestore();
  const tracked=(await getDoc(doc(worker,'teacherNotifications/class-notice'))).data();
  assert.deepEqual(tracked.teacherRecipients.t1.emails,['other@uni-pr.edu']);
  await assertFails(updateDoc(doc(manager,'teacherNotifications/class-notice'),{teacherRecipients:{t1:{emails:['forged@example.test']}}}));
  await assertFails(updateDoc(doc(owner,'teacherNotifications/event__cancelled'),{teacherRecipients:{t1:{emails:['forged@example.test']}}}));
  await assertFails(getDoc(doc(anon,'teacherNotifications/class-notice')));
  await assertFails(setDoc(doc(worker,'teacherNotifications/class-notice'),{actorName:'Forged'},{merge:true}));await assertFails(setDoc(doc(worker,'users/other'),{email:'evil@example.test'},{merge:true}));
 }finally{await env.cleanup();}
});
