import {test,before,after,beforeEach} from 'node:test';import assert from 'node:assert/strict';import {readFileSync,mkdirSync} from 'node:fs';import {createRequire} from 'node:module';import {pathToFileURL} from 'node:url';import {build} from 'esbuild';
import {validPeriodRanges,slotKeys} from '../src/booking-resources.js';
const require=createRequire(process.env.TEST_MODULES_DIR+'/package.json'),{initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');
const sdk=require('firebase/firestore'),{doc,setDoc,getDoc,getDocs,collection,writeBatch,serverTimestamp,query,where,updateDoc,deleteDoc,limit}=sdk;
const out='/tmp/fet-class-move-client';mkdirSync(out,{recursive:true});
await build({entryPoints:['src/class-moves.js','src/reservation-requests.js','src/request-links.js','src/class-cancellations.js'],outdir:out,bundle:true,format:'esm',platform:'node',plugins:[{name:'test-sdk',setup(b){b.onResolve({filter:/^firebase\/firestore$/},()=>({path:require.resolve('firebase/firestore'),external:true}));}}]});
const {submitClassMove,classMoveOriginal}=await import(pathToFileURL(out+'/class-moves.js'));const {decideReservationRequest}=await import(pathToFileURL(out+'/reservation-requests.js'));
const {linkRequests,unlinkRequests}=await import(pathToFileURL(out+'/request-links.js'));
const {setClassCancelled}=await import(pathToFileURL(out+'/class-cancellations.js'));
let env,teacher,manager,other,lesson;
const date='2026-12-07',teacherUser={uid:'teacher',displayName:'Teacher'},managerUser={uid:'manager',displayName:'Manager'};
const seed=(path,data)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),data));
const original=()=>classMoveOriginal(lesson,date);
const data=(patch={})=>({title:'Course',titleEn:'',date,roomId:'r2',periodIds:['p01','p02'],groupIds:['g1'],teacherIds:['t1'],eventType:'Zëvendësim i mësimit',mode:'physical',onlineUrl:'',location:'',description:'',descriptionEn:'',isPublic:false,studentEmails:[],courseSource:{weeklyRoomId:'1__r1',periodId:'p01'},replacementDate:date,lessonType:'lecture',courseType:'obligatory',classMove:{classId:'class-1',originalDate:date,original:original(),reason:'Room repair'},...patch});
const source=async()=>(await getDoc(doc(teacher,'calendarDays',date))).data();
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-safe-class-moves',firestore:{rules:readFileSync('firestore.rules','utf8')}});teacher=env.authenticatedContext('teacher',{name:'Teacher'}).firestore();manager=env.authenticatedContext('manager',{name:'Manager'}).firestore();other=env.authenticatedContext('other',{name:'Other'}).firestore();});
after(async()=>env.cleanup());
beforeEach(async()=>{
 await env.clearFirestore();lesson={weekday:'1',roomId:'r1',teacherIds:['t1'],groupIds:['g1'],periodIds:['p01','p02'],publicInfo:{subject:'Course',room:'Room 1',start:'09:00',end:'09:30',teachers:['Teacher'],groups:['Group 1']}};lesson.keys=slotKeys(lesson);
 await seed('users/teacher',{active:true,role:'teacher',teacherIds:['t1']});await seed('users/manager',{active:true,role:'teacher',canCancelAll:true,teacherIds:['tm']});await seed('users/other',{active:true,role:'teacher',teacherIds:['t2']});
 await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',auditLoggingRequired:true,startDate:'2026-09-01',endDate:'2026-12-31',periodOrder:{p01:0,p02:1,p03:2,p04:3},validPeriodRanges:validPeriodRanges(['p01','p02','p03','p04'].map(id=>({id})))});
 await seed('resourceCatalog/current',{rooms:{r1:'Room 1',r2:'Room 2',r3:'Room 3',r_a8ae63f60a13:'Salla 127'},teachers:{t1:'Teacher',t2:'Other',tm:'Manager'},groups:{g1:'Group 1'}});
 await seed('calendarDays/'+date,{weekday:'1',fetActive:true,bookingAllowed:true});await seed('calendarDays/2026-12-08',{weekday:'2',fetActive:true,bookingAllowed:true});
 await seed('weeklyResources/1',{busyKeys:lesson.keys});await seed('weeklyResources/2',{busyKeys:[]});await seed('weeklyRooms/1__r1',{activities:{p01:{subject:'Course'}}});await seed('regularClasses/class-1',lesson);
});
test('a direct room move cancels one occurrence and confirms its replacement atomically, using one movement notification',async()=>{
 const result=await submitClassMove(teacher,data(),teacherUser);assert.equal(result.requestOnly,false);
 const day=await source();assert.equal(day.cancelledClasses['class-1'].moveReservationId,result.id);assert.deepEqual(new Set(day.releasedKeys),new Set(lesson.keys));
 const booking=(await getDoc(doc(teacher,'reservations',result.id))).data();assert.equal(booking.roomId,'r2');assert.deepEqual(booking.periodIds,['p01','p02']);
 const notices=await getDocs(query(collection(manager,'teacherNotifications'),where('entityId','==',result.id)));assert.equal(notices.size,1);assert.equal(notices.docs[0].data().kind,'teacher-moved');
 assert.equal((await getDoc(doc(teacher,'activityEvents',result.id+'__created'))).data().actorName,'Teacher');
});
test('a destination conflict leaves the original class unchanged and creates no booking',async()=>{
 await seed('eventDays/'+date,{bookings:{r2__p01:'occupied'}});await assert.rejects(submitClassMove(teacher,data(),teacherUser),/Salla nuk është e lirë/);
 assert.equal((await source()).cancelledClasses,undefined);assert.equal((await getDocs(collection(manager,'reservations'))).size,0);
});
test('pending approval preserves the original class and rejection makes no calendar changes',async()=>{
 await seed('users/teacher',{active:true,role:'teacher',teacherIds:['t1'],requiresApproval:true});const result=await submitClassMove(teacher,data(),teacherUser);assert.equal(result.requestOnly,true);
 assert.equal((await source()).cancelledClasses,undefined);assert.equal((await getDoc(doc(teacher,'reservations',result.id))).exists(),false);
 await decideReservationRequest(manager,result.id,'rejected','Keep original room',managerUser);assert.equal((await source()).cancelledClasses,undefined);
 assert.equal((await getDoc(doc(teacher,'requestDecisions',result.id))).data().outcome,'rejected');
});
test('approval commits the move only after rechecking availability',async()=>{
 await seed('users/teacher',{active:true,role:'teacher',teacherIds:['t1'],requiresApproval:true});const result=await submitClassMove(teacher,data({date:'2026-12-08'}),teacherUser);
 await decideReservationRequest(manager,result.id,'approved','Approved',managerUser);
 assert.equal((await source()).cancelledClasses['class-1'].moveReservationId,result.id);assert.equal((await getDoc(doc(teacher,'reservations',result.id))).data().date,'2026-12-08');
});
test('a conflict appearing while approval is pending cannot cancel the original',async()=>{
 await seed('users/teacher',{active:true,role:'teacher',teacherIds:['t1'],requiresApproval:true});const result=await submitClassMove(teacher,data(),teacherUser);await seed('eventDays/'+date,{bookings:{r2__p01:'new-conflict'}});
 await assert.rejects(decideReservationRequest(manager,result.id,'approved','Approved',managerUser),/Salla nuk është e lirë/);
 assert.equal((await source()).cancelledClasses,undefined);assert.equal((await getDoc(doc(teacher,'reservationRequests',result.id))).exists(),true);
});
test('concurrent moves of the same occurrence cannot both succeed',async()=>{
 const results=await Promise.allSettled([submitClassMove(teacher,data(),teacherUser),submitClassMove(teacher,data({roomId:'r3'}),teacherUser)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal((await getDocs(collection(manager,'reservations'))).size,1);
});
test('unlinked teachers, forged source snapshots, no-op moves and restricted destination rooms are rejected',async()=>{
 await assert.rejects(submitClassMove(other,data(),{uid:'other',displayName:'Other'}),/vetëm mësimin tuaj/);
 await assert.rejects(submitClassMove(teacher,data({classMove:{...data().classMove,original:{...original(),roomId:'r3'}}}),teacherUser),/duhet të mbeten/);
 await assert.rejects(submitClassMove(teacher,data({roomId:'r1'}),teacherUser),/orar tjetër/);
 await assert.rejects(submitClassMove(teacher,data({roomId:'r_a8ae63f60a13'}),teacherUser),/102 dhe 127/);
});
test('rules reject a replacement booking without an atomic original-class change',async()=>{
 const id='forged',booking={...data(),ownerUid:'teacher',creatorName:'Teacher',createdAt:serverTimestamp()}, {ownerUid,studentEmails,...published}=booking;
 const batch=writeBatch(teacher);batch.set(doc(teacher,'reservations',id),booking);batch.set(doc(teacher,'publicBookings',id),published);
 batch.set(doc(teacher,'teacherNotifications',id+'__moved'),{kind:'teacher-moved',source:'reservation',entityId:id,booking,before:{...original(),ownerUid:'teacher'},actorUid:'teacher',actorName:'Teacher',reason:'Room repair',status:'pending',createdAt:serverTimestamp()});
 batch.set(doc(teacher,'activityEvents',id+'__created'),{kind:'created',entityId:id,ownerUid:'teacher',actorUid:'teacher',actorName:'Teacher',occurredAt:serverTimestamp(),activityDate:date,title:'Course',revision:0,method:'direct',requestedAt:null,source:'app'});
 batch.set(doc(teacher,'eventDays',date),{bookings:Object.fromEntries(slotKeys(booking).map(key=>[key,id])),changedReservationId:id});await assertFails(batch.commit());assert.equal((await source()).cancelledClasses,undefined);
});

test('a 16-period class remains within approval-rule limits and keeps its duration',async()=>{
 const ids=Array.from({length:16},(_,i)=>'p'+String(i+1).padStart(2,'0'));lesson={...lesson,periodIds:ids};lesson.keys=slotKeys(lesson);
 await seed('regularClasses/class-1',lesson);await seed('weeklyResources/1',{busyKeys:lesson.keys});
 await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',auditLoggingRequired:true,startDate:'2026-09-01',endDate:'2026-12-31',periodOrder:Object.fromEntries(ids.map((id,i)=>[id,i])),validPeriodRanges:validPeriodRanges(ids.map(id=>({id})))});
 await seed('users/teacher',{active:true,role:'teacher',teacherIds:['t1'],requiresApproval:true});
 const result=await submitClassMove(teacher,data({periodIds:ids}),teacherUser);assert(result.requestOnly);await decideReservationRequest(manager,result.id,'approved','Approved',managerUser);
 assert.deepEqual((await getDoc(doc(teacher,'reservations',result.id))).data().periodIds,ids);
});

test('explicit request links are owner-scoped, immutable and never grant decision rights',async()=>{
 const a={...data(),ownerUid:'teacher',creatorName:'Teacher'},b={...a,periodIds:['p03','p04']};
 await seed('requestNotifications/a',{booking:a,kind:'request-submitted'});await seed('requestNotifications/b',{booking:b,kind:'request-submitted'});await seed('requestNotifications/c',{booking:{...a,ownerUid:'other'},kind:'request-submitted'});
 await linkRequests(teacher,'a','b',teacherUser);await linkRequests(teacher,'b','a',teacherUser);
 assert.equal((await getDocs(query(collection(teacher,'requestLinks'),where('ownerUid','==','teacher')))).size,1);
 await assertFails(getDocs(collection(teacher,'requestLinks')));await assertFails(getDoc(doc(other,'requestLinks','a__b')));await assertSucceeds(getDoc(doc(manager,'requestLinks','a__b')));
 await assertFails(updateDoc(doc(teacher,'requestLinks','a__b'),{secondId:'c'}));await assert.rejects(linkRequests(manager,'a','c',managerUser),/njëjtit kërkues/);
 await assertFails(setDoc(doc(other,'requestLinks','b__a'),{firstId:'b',secondId:'a',ownerUid:'teacher',createdBy:'other',createdAt:serverTimestamp()}));
 await assertFails(deleteDoc(doc(other,'requestLinks','a__b')));await unlinkRequests(manager,'a__b');assert.equal((await getDoc(doc(teacher,'requestLinks','a__b'))).exists(),false);
});
test('history queries expose only the owner records unless the viewer is elevated',async()=>{
 const result=await submitClassMove(teacher,data(),teacherUser);
 await assertSucceeds(getDocs(query(collection(teacher,'activityEvents'),where('entityId','==',result.id),where('ownerUid','==','teacher'),limit(100))));
 await assertFails(getDocs(query(collection(teacher,'activityEvents'),where('entityId','==',result.id),limit(100))));
 await assertFails(getDoc(doc(other,'activityEvents',result.id+'__created')));await assertSucceeds(getDocs(query(collection(manager,'activityEvents'),where('entityId','==',result.id),limit(100))));
 await assertFails(updateDoc(doc(teacher,'activityEvents',result.id+'__created'),{actorName:'Someone else'}));
});
test('a worker must explicitly support movement mail before claiming a movement notice',async()=>{
 const result=await submitClassMove(teacher,data(),teacherUser),worker=env.authenticatedContext('cancellation-mail-worker',{cancellationMailWorker:true}).firestore(),ref=doc(worker,'teacherNotifications',result.id+'__moved');
 await assertFails(updateDoc(ref,{status:'sending',attempts:1,leaseToken:'old',leaseUntil:new Date(Date.now()+300000)}));
 await assertSucceeds(updateDoc(ref,{status:'sending',attempts:1,leaseToken:'new',leaseUntil:new Date(Date.now()+300000),deliveryVersion:3}));
});

test('restoring a moved source cannot duplicate an active replacement, even on another date',async()=>{
 const result=await submitClassMove(teacher,data({date:'2026-12-08'}),teacherUser);
 await assert.rejects(setClassCancelled(teacher,'class-1',date,false,teacherUser),/Anuloni fillimisht/);
 const day=await source();await assertFails(updateDoc(doc(teacher,'calendarDays',date),{cancelledClasses:{},releasedKeys:[],changedClassId:'class-1',classChangeBy:'t1',classChangeAt:serverTimestamp()}));
 await env.withSecurityRulesDisabled(c=>deleteDoc(doc(c.firestore(),'reservations',result.id)));await assertSucceeds(setClassCancelled(teacher,'class-1',date,false,teacherUser));assert.deepEqual((await source()).cancelledClasses,{});
});

test('Firestore map key ordering does not invalidate an unchanged original snapshot',async()=>{
 const proposed=data();proposed.classMove.original=Object.fromEntries(Object.entries(proposed.classMove.original).reverse());
 await seed('users/teacher',{active:true,role:'teacher',teacherIds:['t1'],requiresApproval:true});const result=await submitClassMove(teacher,proposed,teacherUser);await decideReservationRequest(manager,result.id,'approved','Approved',managerUser);
 assert.equal((await source()).cancelledClasses['class-1'].moveReservationId,result.id);
});
