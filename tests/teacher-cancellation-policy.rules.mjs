import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {slotKeys} from '../src/booking-resources.js';
import {firestoreRest,timestamp} from '../mailer/firestore-rest.js';
import {deliverCancellation} from '../mailer/cancellation-email.js';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`);
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,writeBatch,serverTimestamp}=require('firebase/firestore');

test('ordinary cancellations notify other teachers atomically without expanding cancellation rights',async()=>{
 const project='demo-cancellation-policy',env=await initializeTestEnvironment({projectId:project,firestore:{rules:readFileSync('firestore.rules','utf8')}});await env.clearFirestore();
 const owner=env.authenticatedContext('a',{name:'Teacher A'}).firestore(),other=env.authenticatedContext('b',{name:'Teacher B'}).firestore(),unrelated=env.authenticatedContext('c',{name:'Teacher C'}).firestore();
 const seed=(path,data)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),data)),date='2026-12-07';
 const booking={title:'Shared activity',date,roomId:'',periodIds:['p1'],groupIds:[],teacherIds:['ta','tb'],ownerUid:'a',creatorName:'Teacher A',createdAt:new Date('2026-12-01T09:00Z'),mode:'physical',onlineUrl:'',eventType:'Panel',isPublic:false,description:''};
 const lesson={weekday:'1',roomId:'',periodIds:['p1'],groupIds:[],teacherIds:['ta','tb'],keys:slotKeys(booking),publicInfo:{subject:'Shared class',start:'09:00',end:'09:15',room:'',teachers:['Teacher A','Teacher B'],groups:[]}};
 const identity=db=>db===owner?{uid:'a',name:'Teacher A'}:db===other?{uid:'b',name:'Teacher B'}:{uid:'c',name:'Teacher C'};
 function cancelBooking(db,{include=true,notice={}}={}){
  const actor=identity(db),batch=writeBatch(db);batch.delete(doc(db,'reservations/event'));batch.delete(doc(db,'publicBookings/event'));
  batch.set(doc(db,'eventDays',date),{bookings:{},changedReservationId:'event'});
  if(include)batch.set(doc(db,'teacherNotifications/event__cancelled'),{kind:'teacher-cancelled',source:'reservation',entityId:'event',booking,actorUid:actor.uid,actorName:actor.name,reason:'Cancelled by creator',createdAt:serverTimestamp(),status:'pending',...notice});
  return batch.commit();
 }
 function cancelClass(db,{include=true,notice={},current=lesson}={}){
  const actor=identity(db),batch=writeBatch(db),entry={by:'ta',at:serverTimestamp(),class:current.publicInfo,reason:'Teaching cancelled',...(include?{notificationId:'shared-class-notice'}:{})};
  batch.update(doc(db,'calendarDays',date),{cancelledClasses:{'class-1':entry},releasedKeys:current.keys,changedClassId:'class-1',classChangeBy:'ta',classChangeAt:serverTimestamp()});
  if(include)batch.set(doc(db,'teacherNotifications/shared-class-notice'),{kind:'teacher-cancelled',source:'regular',entityId:'class-1',booking:{title:current.publicInfo.subject,date,roomId:current.roomId,periodIds:current.periodIds,teacherIds:current.teacherIds,ownerUid:actor.uid},actorUid:actor.uid,actorName:actor.name,reason:entry.reason,createdAt:serverTimestamp(),status:'pending',...notice});
  return batch.commit();
 }
 try{
  for(const [uid,tid,name] of [['a','ta','Teacher A'],['b','tb','Teacher B'],['c','tc','Teacher C']])await seed('users/'+uid,{active:true,role:'teacher',teacherIds:[tid],email:uid+'@uni-pr.edu'});
  await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-01-01',endDate:'2026-12-31',periodOrder:{p1:0},validPeriodRanges:['p1']});await seed('calendarDays/'+date,{weekday:'1',fetActive:false,bookingAllowed:true});
  await seed('resourceCatalog/current',{rooms:{},groups:{},teachers:{ta:'Teacher A',tb:'Teacher B',tc:'Teacher C'}});await seed('periods/p1',{start:'09:00',end:'09:15'});
  await seed('reservations/event',booking);const {ownerUid,...published}=booking;await seed('publicBookings/event',published);await seed('eventDays/'+date,{bookings:Object.fromEntries(slotKeys(booking).map(key=>[key,'event'])),changedReservationId:'event'});
  await assertFails(cancelBooking(owner,{include:false}));
  await assertFails(cancelBooking(other)); // Being selected is not permission to cancel someone else's reservation.
  for(const notice of [{actorUid:'b'},{actorName:'Forged'},{booking:{...booking,teacherIds:['tc']}},{recipients:['evil@example.test']},{status:'sent'}])await assertFails(cancelBooking(owner,{notice}));
  await assertSucceeds(cancelBooking(owner));assert.equal((await getDoc(doc(owner,'teacherNotifications/event__cancelled'))).data().status,'pending');
  await seed('regularClasses/class-1',lesson);await seed('calendarDays/'+date,{weekday:'1',fetActive:true,bookingAllowed:true});
  await assertFails(cancelClass(owner,{include:false}));await assertFails(cancelClass(unrelated));
  for(const notice of [{actorUid:'b'},{actorName:'Forged'},{reason:'Forged'},{booking:{title:'Forged',date}},{entityId:'class-2'}])await assertFails(cancelClass(owner,{notice}));
  await assertSucceeds(cancelClass(owner));assert.equal((await getDoc(doc(owner,'calendarDays',date))).data().cancelledClasses['class-1'].notificationId,'shared-class-notice');
  const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url'),token=part({alg:'none',typ:'JWT'})+'.'+part({sub:'cancellation-mail-worker',user_id:'cancellation-mail-worker',aud:project,iss:'https://securetoken.google.com/'+project,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,cancellationMailWorker:true,firebase:{sign_in_provider:'custom',identities:{}}})+'.';
  const db=firestoreRest(project,token,fetch,`http://${process.env.FIRESTORE_EMULATOR_HOST}`),sent=[],deps={db,auth:{getUser:async()=>{throw Error('Owner must not receive self-notifications');}},send:async mail=>sent.push(mail),now:Date.now,timestamp,token:'lease'};
  for(const id of ['event__cancelled','shared-class-notice']){await deliverCancellation(db.doc('teacherNotifications/'+id),deps);await deliverCancellation(db.doc('teacherNotifications/'+id),deps);}
  assert.equal(sent.length,2);assert(sent.every(mail=>mail.to==='b@uni-pr.edu'&&mail.text.includes('anuluar nga Teacher A')));
  const own={...lesson,teacherIds:['ta'],keys:['ta__p1'],publicInfo:{...lesson.publicInfo,teachers:['Teacher A']}};await seed('regularClasses/class-1',own);await seed('calendarDays/'+date,{weekday:'1',fetActive:true,bookingAllowed:true});
  await assertSucceeds(cancelClass(owner,{include:false,current:own})); // Self-only cancellation does not require an email job.
 }finally{await env.cleanup();}
});
