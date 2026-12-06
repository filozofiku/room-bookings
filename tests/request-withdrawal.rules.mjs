import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import {test} from 'node:test';import assert from 'node:assert/strict';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,getDoc,setDoc,updateDoc,deleteDoc,writeBatch,serverTimestamp}=require('firebase/firestore');
test('owners may withdraw proposals, preserve the original booking and cancel only unsent request notifications',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-fet-withdrawals',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('firestore.rules','utf8')}});
 try{
  await env.clearFirestore();const owner=env.authenticatedContext('owner',{name:'Owner'}).firestore(),other=env.authenticatedContext('other').firestore(),admin=env.authenticatedContext('admin',{name:'Admin'}).firestore();
  const booking={title:'Panel',date:'2026-12-08',roomId:'r1',periodIds:['p01'],groupIds:[],teacherIds:[],ownerUid:'owner',creatorName:'Owner',createdAt:new Date('2026-12-01T10:00Z'),eventType:'Panel',mode:'physical',isPublic:false,onlineUrl:'',location:'',description:''};
  const seed=(path,data)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),data));
  for(const [uid,profile] of Object.entries({owner:{active:true,role:'teacher'},other:{active:true,role:'teacher'},admin:{active:true,role:'admin',canCancelAll:true}}))await seed('users/'+uid,profile);
  await seed('reservations/original',booking);await seed('eventDays/2026-12-08',{bookings:{r1__p01:'original'}});
  for(const edit of [false,true]){
   const id=edit?'edit':'new',collection=edit?'reservationEditRequests':'reservationRequests';
   const request=edit?{ownerUid:'owner',reservationId:'original',booking:{...booking,date:'2026-12-09'},expectedRevision:0,createdAt:booking.createdAt}:booking;
   await seed(collection+'/'+id,request);
   await seed('requestNotifications/'+id,{booking,kind:'request-submitted',status:edit?'sending':'pending',leaseToken:'worker'});
   if(!edit)await seed('studentNotifications/'+id,{booking,recipients:['private@student.uni-pr.edu'],kind:'students',status:'awaiting-approval'});
   await assertFails(updateDoc(doc(other,collection,id),{withdrawnAt:serverTimestamp()}));
   await assertFails(updateDoc(doc(admin,collection,id),{withdrawnAt:serverTimestamp()}));
   await assertFails(updateDoc(doc(owner,collection,id),{withdrawnAt:serverTimestamp(),...(edit?{expectedRevision:7}:{title:'Changed'})}));
   await assertFails(updateDoc(doc(owner,collection,id),{withdrawnAt:new Date('2000-01-01')}));
   await assertFails(updateDoc(doc(owner,'requestNotifications',id),{withdrawnAt:serverTimestamp(),status:'cancelled'}));
   const batch=writeBatch(owner);batch.update(doc(owner,collection,id),{withdrawnAt:serverTimestamp()});
   batch.update(doc(owner,'requestNotifications',id),{withdrawnAt:serverTimestamp(),status:'cancelled'});
   if(!edit)batch.update(doc(owner,'studentNotifications',id),{status:'cancelled'});
   await assertSucceeds(batch.commit());assert((await getDoc(doc(owner,collection,id))).data().withdrawnAt);
   assert.equal((await getDoc(doc(owner,'requestNotifications',id))).data().status,'cancelled');
   assert.equal((await getDoc(doc(owner,'reservations','original'))).data().title,'Panel');
   await assertFails(updateDoc(doc(owner,collection,id),{withdrawnAt:serverTimestamp()}));await assertFails(deleteDoc(doc(owner,collection,id)));
   const reject=writeBatch(admin);reject.delete(doc(admin,collection,id));reject.set(doc(admin,'requestDecisions',id),{booking:edit?request.booking:booking,...(edit?{reservationId:'original'}:{}),outcome:'rejected',reason:'Too late',decidedBy:'admin',deciderName:'Admin',createdAt:serverTimestamp(),status:'pending'});
   await assertFails(reject.commit());
  }
  const worker=env.authenticatedContext('cancellation-mail-worker',{cancellationMailWorker:true}).firestore();
  await assertFails(updateDoc(doc(worker,'requestNotifications','edit'),{status:'sending',attempts:2}));
  await assertFails(updateDoc(doc(worker,'requestNotifications','edit'),{status:'retrying'}));
  await assertFails(updateDoc(doc(worker,'requestNotifications','edit'),{status:'failed'}));
  await assertSucceeds(updateDoc(doc(worker,'requestNotifications','edit'),{status:'skipped'}));
  await assertFails(updateDoc(doc(other,'requestNotifications','edit'),{status:'pending'}));
 }finally{await env.cleanup();}
});
