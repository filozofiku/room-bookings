import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {slotKeys} from '../src/booking-resources.js';
import {firestoreRest,timestamp} from '../mailer/firestore-rest.js';
import {deliverCancellation} from '../mailer/cancellation-email.js';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`);
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,updateDoc,runTransaction,serverTimestamp}=require('firebase/firestore');
test('creator and elevated edits atomically notify selected teachers, including removal, with authentic room changes',async()=>{
 const project='demo-teacher-modifications',env=await initializeTestEnvironment({projectId:project,firestore:{rules:readFileSync('firestore.rules','utf8')}});await env.clearFirestore();
 const owner=env.authenticatedContext('owner',{name:'Jon Konjufca'}).firestore(),manager=env.authenticatedContext('manager',{name:'Manager'}).firestore(),other=env.authenticatedContext('teacher',{name:'Zamira Hyseni'}).firestore();
 const seed=(path,value)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),value)),date='2026-12-07';
 const initial={title:'Shëndeti mendor në komunitet',date,roomId:'r02',periodIds:['p1'],groupIds:[],teacherIds:['tz'],ownerUid:'owner',creatorName:'Jon Konjufca',createdAt:new Date('2026-12-01T10:00Z'),eventType:'Panel',isPublic:false,mode:'physical',onlineUrl:'',description:''};
 const edit=(context,patch={},options={})=>runTransaction(context,async tx=>{
  const ref=doc(context,'reservations/event'),before=(await tx.get(ref)).data(),dayRef=doc(context,'eventDays',date),locks={...(await tx.get(dayRef)).data().bookings};
  const booking={...before,...patch,revision:(before.revision||0)+1,updatedAt:serverTimestamp()},actorUid=context===owner?'owner':context===manager?'manager':'teacher',actorName=context===owner?'Jon Konjufca':context===manager?'Manager':'Zamira Hyseni';
  slotKeys(before).forEach(k=>delete locks[k]);slotKeys(booking).forEach(k=>locks[k]='event');
  tx.set(ref,booking);const {ownerUid,...published}=booking;tx.set(doc(context,'publicBookings/event'),published);tx.set(dayRef,{bookings:locks,changedReservationId:'event'});
  tx.set(doc(context,'modificationNotifications','event__'+booking.revision),{reservationId:'event',before,booking,previousKeys:slotKeys(before),modifiedBy:actorUid,modifierName:actorName,status:actorUid==='owner'?'recorded':'pending',createdAt:serverTimestamp()});
  if(options.include!==false)tx.set(doc(context,'teacherNotifications','event__edit__'+booking.revision),{kind:'teacher-modified',source:'reservation',entityId:'event',before,booking,actorUid,actorName,reason:'',status:'pending',createdAt:serverTimestamp(),...options.notice});
 });
 try{
  await seed('users/owner',{active:true,role:'teacher',teacherIds:['tj'],email:'jon@uni-pr.edu'});await seed('users/manager',{active:true,role:'teacher',canCancelAll:true,email:'manager@uni-pr.edu'});await seed('users/teacher',{active:true,role:'teacher',teacherIds:['tz'],email:'zamira@uni-pr.edu'});
  await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-01-01',endDate:'2026-12-31',periodOrder:{p1:0},validPeriodRanges:['p1']});await seed('calendarDays/'+date,{bookingAllowed:true,fetActive:false});
  await seed('resourceCatalog/current',{rooms:{r02:'Salla 02',r108:'Salla 108'},groups:{},teachers:{tj:'Jon Konjufca',tz:'Zamira Hyseni'}});
  await seed('rooms/r02',{name:'Salla 02'});await seed('rooms/r108',{name:'Salla 108'});await seed('periods/p1',{start:'09:00',end:'09:15'});
  await seed('reservations/event',initial);const {ownerUid,...published}=initial;await seed('publicBookings/event',published);await seed('eventDays/'+date,{bookings:Object.fromEntries(slotKeys(initial).map(k=>[k,'event'])),changedReservationId:'event'});
  await assertFails(edit(owner,{roomId:'r108'},{include:false}));
  for(const notice of [{actorUid:'manager'},{actorName:'Fake'},{recipients:['evil@example.test']},{before:{...initial,roomId:'r108'}},{kind:'teacher-created'},{status:'sent'}])await assertFails(edit(owner,{roomId:'r108'},{notice}));
  await assertFails(edit(other,{roomId:'r108'}));await assertSucceeds(edit(owner,{roomId:'r108'}));
  assert.equal((await getDoc(doc(owner,'modificationNotifications/event__1'))).data().status,'recorded');assert.equal((await getDoc(doc(owner,'teacherNotifications/event__edit__1'))).data().status,'pending');
  const oldWorker=env.authenticatedContext('cancellation-mail-worker',{cancellationMailWorker:true}).firestore();
  await assertFails(updateDoc(doc(oldWorker,'teacherNotifications/event__edit__1'),{status:'sending',attempts:1,leaseToken:'old-worker',leaseUntil:new Date(Date.now()+300000)}));
  const part=v=>Buffer.from(JSON.stringify(v)).toString('base64url'),token=part({alg:'none',typ:'JWT'})+'.'+part({sub:'cancellation-mail-worker',user_id:'cancellation-mail-worker',aud:project,iss:'https://securetoken.google.com/'+project,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,cancellationMailWorker:true,firebase:{sign_in_provider:'custom',identities:{}}})+'.';
  const db=firestoreRest(project,token,fetch,`http://${process.env.FIRESTORE_EMULATOR_HOST}`),sent=[],deps={db,auth:{getUser:async()=>{throw Error('Owner delivery not needed');}},send:async mail=>sent.push(mail),now:Date.now,timestamp,token:'lease'};
  await deliverCancellation(db.doc('teacherNotifications/event__edit__1'),deps);await deliverCancellation(db.doc('teacherNotifications/event__edit__1'),deps);
  assert.equal(sent.length,1);assert.equal(sent[0].to,'zamira@uni-pr.edu');for(const text of ['ndryshuar nga Jon Konjufca','Më parë: Salla 02','Tani: Salla 108'])assert(sent[0].text.includes(text));
  await assertFails(edit(manager,{title:'Elevated change'},{include:false}));await assertSucceeds(edit(manager,{title:'Elevated change'}));
  await assertFails(edit(owner,{teacherIds:[]},{include:false}));await assertSucceeds(edit(owner,{teacherIds:[]}));
  await assertFails(setDoc(doc(owner,'teacherNotifications/forged'),{kind:'teacher-modified',source:'reservation',entityId:'event',before:initial,booking:initial,actorUid:'owner',actorName:'Jon Konjufca',reason:'',status:'pending',createdAt:serverTimestamp()}));
 }finally{await env.cleanup();}
});
