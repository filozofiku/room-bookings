import {readFileSync,mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firestoreRest} from '../mailer/firestore-rest.js';
import {processScheduleChanges} from '../mailer/schedule-change-email.js';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`);
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,getDoc,getDocs,collection,setDoc,updateDoc,deleteDoc,writeBatch,serverTimestamp,Timestamp}=require('firebase/firestore');
const output='/tmp/fet-subscriptions-client';mkdirSync(output,{recursive:true});
await build({entryPoints:['src/schedule-change-events.js'],outdir:output,bundle:true,format:'esm',platform:'node',plugins:[{name:'test-sdk',setup(b){b.onResolve({filter:/^firebase\/firestore$/},()=>({path:require.resolve('firebase/firestore'),external:true}));}}]});
const {recordReservationChange,recordRegularChange}=await import(pathToFileURL(output+'/schedule-change-events.js'));
test('student subscriptions enforce verified email ownership and private worker delivery',async()=>{
 const project='demo-student-subscriptions',env=await initializeTestEnvironment({projectId:project,firestore:{rules:readFileSync('firestore.rules','utf8')}});await env.clearFirestore();
 const student=env.authenticatedContext('ana',{email:'ana@student.uni-pr.edu',email_verified:true}).firestore();
 const stranger=env.authenticatedContext('bob',{email:'bob@student.uni-pr.edu',email_verified:true}).firestore();
 const faculty=env.authenticatedContext('faculty',{email:'faculty@uni-pr.edu',email_verified:true}).firestore();
 const worker=env.authenticatedContext('cancellation-mail-worker',{cancellationMailWorker:true}).firestore();
 const owner=env.authenticatedContext('owner',{name:'Owner'}).firestore(),anon=env.unauthenticatedContext().firestore();
 const seed=(path,data)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),data));
 const selected=JSON.stringify({kind:'rooms',name:'Room 1'}),path='scheduleSubscriptions/ana';
 const subscription={email:'ana@student.uni-pr.edu',active:true,selections:{[selected]:serverTimestamp()},createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
 try{
  await assertSucceeds(setDoc(doc(faculty,'scheduleSubscriptions/faculty'),{...subscription,email:'faculty@uni-pr.edu'}));
  await assertFails(setDoc(doc(faculty,'users/faculty'),{active:true,role:'teacher'}));
  await assertFails(getDocs(collection(faculty,'reservations')));
  for(const claims of [{email:'ana@student.uni-pr.edu',email_verified:false},{email:'ana@student.uni-pr.edu.evil',email_verified:true},{email:'ana@gmail.com',email_verified:true}]){
   const rejected=env.authenticatedContext('ana',claims).firestore();await assertFails(setDoc(doc(rejected,path),{...subscription,email:claims.email}));
  }
  await assertFails(setDoc(doc(anon,path),subscription));await assertFails(setDoc(doc(stranger,path),subscription));
  await assertFails(setDoc(doc(student,path),{...subscription,email:'bob@student.uni-pr.edu'}));
  await assertSucceeds(setDoc(doc(student,path),subscription));await assertSucceeds(getDoc(doc(student,path)));
  await assertFails(getDoc(doc(stranger,path)));await assertFails(getDoc(doc(anon,path)));await assertFails(getDocs(collection(student,'scheduleSubscriptions')));
  await assertSucceeds(getDocs(collection(worker,'scheduleSubscriptions')));
  await assertFails(updateDoc(doc(student,path),{createdAt:Timestamp.fromMillis(0),updatedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(student,path),{selections:Object.fromEntries(Array.from({length:151},(_,i)=>[String(i),serverTimestamp()])),updatedAt:serverTimestamp()}));
  await seed('users/owner',{active:true,role:'teacher'});
  await seed('resourceCatalog/current',{rooms:{r1:'Room 1'},groups:{},teachers:{}});await seed('periods/p1',{start:'09:00',end:'09:15'});
  await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-09-01',endDate:'2026-12-31',periodOrder:{p1:0},validPeriodRanges:['p1']});
  await seed('calendarDays/2026-12-21',{bookingAllowed:true,fetActive:false});
  const booking={title:'Panel',date:'2026-12-21',roomId:'',periodIds:['p1'],groupIds:[],teacherIds:[],eventType:'Panel',isPublic:false,mode:'physical',onlineUrl:'',description:'',creatorName:'Owner',createdAt:serverTimestamp(),ownerUid:'owner'};
  const batch=writeBatch(owner),{ownerUid,...published}=booking;
  batch.set(doc(owner,'reservations/event'),booking);batch.set(doc(owner,'publicBookings/event'),published);recordReservationChange(batch,owner,'event','created',booking);
  await assertSucceeds(batch.commit());
  const change='scheduleChangeEvents/event__created';
  await assertFails(getDoc(doc(student,change)));await assertFails(getDoc(doc(owner,change)));await assertSucceeds(getDoc(doc(worker,change)));
  const saved=(await getDoc(doc(worker,change))).data();
  await assertFails(setDoc(doc(student,'scheduleChangeEvents/forged'),{...saved,occurredAt:serverTimestamp()}));
  await assertFails(setDoc(doc(owner,'scheduleChangeEvents/replay'),{...saved,occurredAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(owner,change),{status:'sent'}));await assertFails(updateDoc(doc(worker,change),{after:{title:'Forged'}}));
  const specific=JSON.stringify({kind:'activities',name:'event',title:'Panel',booking:true,id:'event',date:booking.date,source:{kind:'reservations',name:'te-gjitha'},lesson:{d:0,start:'09:00',end:'09:15',t:'Panel',a:'',r:'',p:'',g:''}});
  // Preserve the original subscription start, before the real booking change.
  await updateDoc(doc(student,path),{selections:{[specific]:(await getDoc(doc(student,path))).data().createdAt},updatedAt:serverTimestamp()});
  const payload={sub:'cancellation-mail-worker',user_id:'cancellation-mail-worker',aud:project,iss:'https://securetoken.google.com/'+project,iat:0,exp:4102444800,cancellationMailWorker:true};
  const token=Buffer.from(JSON.stringify({alg:'none',typ:'JWT'})).toString('base64url')+'.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.';
  const db=firestoreRest(project,token,fetch,'http://'+process.env.FIRESTORE_EMULATOR_HOST),sent=[];
  await processScheduleChanges({db,token:'test-lease',send:async mail=>sent.push(mail)});
  assert.deepEqual(sent.map(m=>m.to),['ana@student.uni-pr.edu']);
  await processScheduleChanges({db,token:'second-lease',send:async mail=>sent.push(mail)});assert.equal(sent.length,1);
  const original=(await getDoc(doc(owner,'reservations/event'))).data(),edited={...original,title:'Updated panel',revision:1,updatedAt:serverTimestamp()};
  const edit=writeBatch(owner),{ownerUid:editedOwner,...editedPublic}=edited;
  edit.set(doc(owner,'reservations/event'),edited);edit.set(doc(owner,'publicBookings/event'),editedPublic);
  edit.set(doc(owner,'modificationNotifications/event__1'),{reservationId:'event',before:original,booking:edited,previousKeys:[],modifiedBy:'owner',modifierName:'Owner',createdAt:serverTimestamp(),status:'recorded'});
  recordReservationChange(edit,owner,'event','edited',edited,original);await assertSucceeds(edit.commit());
  await processScheduleChanges({db,token:'edit-lease',send:async mail=>sent.push(mail)});assert.equal(sent.length,2);assert.match(sent[1].text,/Panel[\s\S]*Updated panel/);
  const latest=(await getDoc(doc(owner,'reservations/event'))).data(),cancel=writeBatch(owner);
  cancel.delete(doc(owner,'reservations/event'));cancel.delete(doc(owner,'publicBookings/event'));recordReservationChange(cancel,owner,'event','cancelled',latest);await assertSucceeds(cancel.commit());
  await processScheduleChanges({db,token:'cancel-lease',send:async mail=>sent.push(mail)});assert.equal(sent.length,3);assert.match(sent[2].subject,/anulua/);
  await assertFails(getDoc(doc(student,change+'/deliveries/ana')));
  await assertSucceeds(updateDoc(doc(student,path),{active:false,selections:{},updatedAt:serverTimestamp()}));
  await assertSucceeds(deleteDoc(doc(student,path)));
 }finally{await env.cleanup();}
});

test('regular change snapshots must commit with the actual cancellation or restoration',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-regular-subscriptions',firestore:{rules:readFileSync('firestore.rules','utf8')}});await env.clearFirestore();
 const owner=env.authenticatedContext('owner',{name:'Owner'}).firestore();
 const seed=(path,data)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),data));
 const date='2026-12-21',lesson={weekday:'1',roomId:'',groupIds:[],teacherIds:['t1'],periodIds:['p1'],keys:['t1__p1'],publicInfo:{subject:'Course',tag:'Ligjërata',start:'09:00',end:'09:15',room:'',teachers:['Owner'],groups:[]}};
 try{
  await seed('users/owner',{active:true,role:'teacher',teacherIds:['t1']});await seed('settings/control',{bookingOpen:true,startDate:'2026-09-01',endDate:'2026-12-31'});
  await seed('regularClasses/class-1',lesson);await seed('calendarDays/'+date,{weekday:'1',fetActive:true,bookingAllowed:true});
  const entry={by:'t1',at:serverTimestamp(),class:lesson.publicInfo,reason:'Unavailable'};
  const orphan=writeBatch(owner);recordRegularChange(orphan,owner,'class-1',date,lesson,null,entry);await assertFails(orphan.commit());
  const batch=writeBatch(owner);batch.update(doc(owner,'calendarDays/'+date),{cancelledClasses:{'class-1':entry},releasedKeys:lesson.keys,changedClassId:'class-1',classChangeBy:'t1',classChangeAt:serverTimestamp()});recordRegularChange(batch,owner,'class-1',date,lesson,null,entry);await assertSucceeds(batch.commit());
  const before=(await getDoc(doc(owner,'calendarDays/'+date))).data().cancelledClasses['class-1'];
  const restore=writeBatch(owner);restore.update(doc(owner,'calendarDays/'+date),{cancelledClasses:{},releasedKeys:[],changedClassId:'class-1',classChangeBy:'t1',classChangeAt:serverTimestamp()});recordRegularChange(restore,owner,'class-1',date,lesson,before,null);await assertSucceeds(restore.commit());
 }finally{await env.cleanup();}
});
