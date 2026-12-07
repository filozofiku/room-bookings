import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firestoreRest,timestamp} from '../mailer/firestore-rest.js';
import {deliverPublicWeek,preparePublicWeek} from '../mailer/public-event-email.js';
import {deliverCancellation} from '../mailer/cancellation-email.js';
import {slotKeys,validPeriodRanges} from '../src/booking-resources.js';
const require = createRequire(process.env.TEST_MODULES_DIR ? `${process.env.TEST_MODULES_DIR}/package.json` : import.meta.url);
const {initializeTestEnvironment, assertSucceeds, assertFails} = require('@firebase/rules-unit-testing');
const {doc,getDoc,getDocs,collection,deleteDoc,setDoc,serverTimestamp,runTransaction} = require('firebase/firestore');
test('resource reservations: atomic publication, optional resources, conflicts, authorization, and races',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-fet-public',firestore:{rules:readFileSync('firestore.rules','utf8')}});
 await env.clearFirestore();
 const date='2026-10-23', roomId='r_123456abcdef';
 const periods=Array.from({length:18},(_,i)=>({id:`p${String(i+1).padStart(2,'0')}`}));
 const groups=Object.fromEntries(Array.from({length:57},(_,i)=>[`g_${String(i).padStart(12,'0')}`,`Group ${i}`]));
 const teachers=Object.fromEntries(Array.from({length:93},(_,i)=>[`t_${String(i).padStart(12,'0')}`,`Teacher ${i}`]));
 const base={title:'Panel',date,roomId,periodIds:['p01'],groupIds:Object.keys(groups).slice(0,2),teacherIds:Object.keys(teachers).slice(0,2),eventType:'Panel',isPublic:false,mode:'physical',onlineUrl:'',creatorName:'Teacher'};
 const db=env.authenticatedContext('teacher',{name:'Teacher'}).firestore(), other=env.authenticatedContext('other',{name:'Other'}).firestore(), anon=env.unauthenticatedContext().firestore();
 const manager=env.authenticatedContext('manager',{name:'Manager'}).firestore();
 const seed=async(path,data)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),data));
 const create=async(id,override={},options={})=>{
  await env.withSecurityRulesDisabled(async ctx=>{await deleteDoc(doc(ctx.firestore(),'teacherNotifications',id+'__created'));await deleteDoc(doc(ctx.firestore(),'teacherNotifications',id+'__cancelled'));});
  return runTransaction(options.db||db,async tx=>{
   const context=options.db||db, d={...base,...override}, ref=doc(context,'eventDays',date);
   const snap=await tx.get(ref), bookings=snap.exists()?{...snap.data().bookings}:{};
   const booking={...d,ownerUid:'teacher',createdAt:serverTimestamp(),...options.private};
   if(booking.teacherIds?.length)tx.set(doc(context,'teacherNotifications',id+'__created'),{kind:'teacher-created',source:'reservation',entityId:id,booking,actorUid:booking.ownerUid,actorName:booking.creatorName,reason:'',createdAt:serverTimestamp(),status:'pending'});
   tx.set(doc(context,'reservations',id),booking);
   if(options.publish!==false)tx.set(doc(context,'publicBookings',id),{...d,createdAt:serverTimestamp(),...options.public});
   const keys=slotKeys(d);
   keys.forEach(key=>bookings[key]=id);
   if(options.tamper)options.tamper(bookings,keys);
   if(keys.length && options.locks!==false)tx.set(ref,{bookings,changedReservationId:id});
 });};
 const cancel=(id,options={})=>runTransaction(options.db||db,async tx=>{
   const context=options.db||db, ref=doc(context,'eventDays',date), snap=await tx.get(ref), booking=await tx.get(doc(context,'reservations',id));
   const bookings=snap.exists()?{...snap.data().bookings}:{}, keys=slotKeys(booking.data());
   keys.forEach(key=>delete bookings[key]);
   if (context===manager && options.notification!==false) tx.set(doc(context,'cancellationNotifications',id),{booking:booking.data(),reason:options.reason ?? 'Anulim për nevoja të fakultetit.',cancelledBy:'manager',createdAt:serverTimestamp(),status:'pending',...options.notice});
   if(booking.data().teacherIds?.length)tx.set(doc(context,'teacherNotifications',id+'__cancelled'),{kind:'teacher-cancelled',source:'reservation',entityId:id,booking:booking.data(),actorUid:context===manager?'manager':'teacher',actorName:context===manager?'Manager':'Teacher',reason:options.reason??'Anulim për nevoja të fakultetit.',createdAt:serverTimestamp(),status:'pending'});
   tx.delete(doc(context,'reservations',id));
   if(options.publish!==false)tx.delete(doc(context,'publicBookings',id));
   if(keys.length && options.locks!==false)tx.set(ref,{bookings,changedReservationId:id});
 });
 try{
  await seed('users/manager',{active:true,role:'admin',canCancelAll:true});
  await seed('users/teacher',{active:true,role:'teacher'});await seed('users/other',{active:true,role:'teacher'});
  await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-09-01',endDate:'2026-12-31',periodOrder:Object.fromEntries(periods.map((p,i)=>[p.id,i])),validPeriodRanges:validPeriodRanges(periods)});
  await seed('resourceCatalog/current',{rooms:{[roomId]:'Salla 014'},groups,teachers});
  await seed(`calendarDays/${date}`,{weekday:'5',bookingAllowed:true,fetActive:true});
  await seed('weeklyResources/5',{busyKeys:[]});
  for(const missing of [{groupIds:[]},{teacherIds:[]},{groupIds:[],teacherIds:[]}]) {
   await assertFails(create('makeup-missing',{eventType:'Zëvendësim i mësimit',...missing}));
  }
  const makeup={eventType:'Zëvendësim i mësimit',title:'Course',lessonType:'lecture',courseType:'obligatory',replacementDate:'2026-10-22',courseSource:{weeklyRoomId:'1__course-room',periodId:'p01'},groupIds:base.groupIds.slice(0,1),teacherIds:base.teacherIds.slice(0,1)};
  await seed('weeklyRooms/1__course-room',{activities:{p01:{subject:'Course'}}});
  await seed('calendarDays/2026-10-22',{weekday:'4',bookingAllowed:true,fetActive:true});
  for(const invalid of [{lessonType:''},{lessonType:'seminar'},{lessonType:123},{courseType:''},{courseType:'optional'},{courseType:[]},{replacementDate:''},{replacementDate:'2026-02-30'},{replacementDate:'2025-10-22'},{courseSource:{}},{courseSource:{weeklyRoomId:'1__missing',periodId:'p01'}},{title:'Invented course'},{titleEn:'Invented English title'},{isPublic:true,description:Array(100).fill('word').join(' ')}])await assertFails(create('makeup-invalid',{...makeup,...invalid}));
  await assertFails(create('public-colloquium',{eventType:'Kolokium',isPublic:true,description:Array(100).fill('word').join(' ')}));
  await assertSucceeds(create('private-colloquium',{eventType:'Kolokium'}));await assertSucceeds(cancel('private-colloquium'));
  await assertSucceeds(create('makeup',makeup));
  await assertSucceeds(cancel('makeup'));
  for(const translation of [{titleEn:123},{titleEn:'x'.repeat(121)},{descriptionEn:[]},{descriptionEn:'word'},{descriptionEn:Array(501).fill('word').join(' ')}])await assertFails(create('bad-translation',translation));
  await assertSucceeds(create('english-title',{titleEn:'English title'}));
  assert.equal((await getDoc(doc(anon,'publicBookings/english-title'))).data().titleEn,'English title');
  await assertSucceeds(cancel('english-title'));
  const bilingual={isPublic:true,description:Array(100).fill('shqip').join(' '),titleEn:'English title',descriptionEn:Array(100).fill('English').join(' ')};
  await assertSucceeds(create('bilingual',bilingual));
  assert.equal((await getDoc(doc(anon,'publicBookings/bilingual'))).data().descriptionEn,bilingual.descriptionEn);
  await assertSucceeds(cancel('bilingual'));
  await assertFails(create('private-translation',{descriptionEn:bilingual.descriptionEn}));
  await assertFails(create('copied-translation',{...bilingual,titleEn:Array(100).fill('English').join(' ')}));
  for(let n=1;n<=16;n++){
   await assertSucceeds(create('valid',{periodIds:periods.slice(0,n).map(p=>p.id)}));
   await assertSucceeds(cancel('valid'));
  }
  await assertSucceeds(create('all-resources',{periodIds:periods.slice(0,16).map(p=>p.id),groupIds:Object.keys(groups),teacherIds:Object.keys(teachers)}));
  await assertSucceeds(cancel('all-resources'));
  await assertSucceeds(create('managed',{periodIds:periods.slice(0,16).map(p=>p.id),groupIds:Object.keys(groups),teacherIds:Object.keys(teachers)}));
  await assertSucceeds(create('keep',{periodIds:['p17']}));
  await assertFails(cancel('managed',{db:manager,locks:false}));
  await assertFails(cancel('managed',{db:manager,publish:false}));
  await assertFails(cancel('managed',{db:manager,notification:false}));
  await assertFails(cancel('managed',{db:manager,reason:''}));
  await assertFails(cancel('managed',{db:manager,reason:' \n\t '}));
  await assertFails(cancel('managed',{db:manager,notice:{cancelledBy:'teacher'}}));
  await assertFails(cancel('managed',{db:manager,notice:{status:'sent'}}));
  await assertFails(cancel('managed',{db:manager,notice:{booking:{...base,ownerUid:'someone-else'}}}));
  await assertFails(setDoc(doc(manager,'cancellationNotifications','managed'),{booking:base,reason:'Fake',cancelledBy:'manager',createdAt:serverTimestamp(),status:'pending'}));
  await assertSucceeds(cancel('managed',{db:manager}));
  assert.equal((await getDoc(doc(db,'cancellationNotifications','managed'))).data().reason,'Anulim për nevoja të fakultetit.');
  await assertFails(getDoc(doc(anon,'cancellationNotifications','managed')));
  await assertFails(getDoc(doc(other,'cancellationNotifications','managed')));
  await assertFails(setDoc(doc(manager,'cancellationNotifications','managed'),{reason:'Changed'},{merge:true}));
  const worker=env.authenticatedContext('cancellation-mail-worker',{cancellationMailWorker:true}).firestore();
  const impostor=env.authenticatedContext('fake-worker',{cancellationMailWorker:true}).firestore();
  await assertSucceeds(getDocs(collection(worker,'cancellationNotifications')));
  await assertSucceeds(getDoc(doc(worker,'users','teacher')));
  await assertSucceeds(getDocs(collection(worker,'users')));
  await assertFails(getDoc(doc(worker,'reservations','keep')));
  await assertFails(deleteDoc(doc(worker,'reservations','keep')));
  await assertFails(setDoc(doc(worker,'users','teacher'),{canCancelAll:true},{merge:true}));
  await assertFails(getDoc(doc(impostor,'cancellationNotifications','managed')));
  for(const patch of [{reason:'tampered'},{booking:base},{cancelledBy:'worker'},{createdAt:new Date()},{extra:true}])
    await assertFails(setDoc(doc(worker,'cancellationNotifications','managed'),patch,{merge:true}));
  await assertFails(deleteDoc(doc(worker,'cancellationNotifications','managed')));
  await assertFails(setDoc(doc(worker,'cancellationNotifications','new'),{status:'pending'}));
  await seed('users/teacher',{active:true,role:'teacher',email:'teacher@example.test'});
  for(const [i,p] of periods.entries())await seed(`periods/${p.id}`,{start:`${String(8+Math.floor(i/4)).padStart(2,'0')}:${String(i%4*15).padStart(2,'0')}`,end:`${String(8+Math.floor((i+1)/4)).padStart(2,'0')}:${String((i+1)%4*15).padStart(2,'0')}`});
  await seed(`rooms/${roomId}`,{name:'Salla 014'});
  const jwtPart=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=jwtPart({alg:'none',typ:'JWT'})+'.'+jwtPart({sub:'cancellation-mail-worker',user_id:'cancellation-mail-worker',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,aud:'demo-fet-public',iss:'https://securetoken.google.com/demo-fet-public',cancellationMailWorker:true,firebase:{sign_in_provider:'custom',identities:{}}})+'.';
  const rest=firestoreRest('demo-fet-public',token,fetch,`http://${process.env.FIRESTORE_EMULATOR_HOST}`);
  assert.ok((await rest.pending()).some(r=>r.id==='managed'));
  let deliveries=0;
  const delivery={db:rest,auth:{getUser:async uid=>(await rest.doc(`users/${uid}`).get()).data()},send:async mail=>{assert.equal(mail.to,'teacher@example.test');assert.match(mail.text,/Arsyeja e anulimit/);deliveries++;},now:Date.now,timestamp,token:'test-lease'};
  await deliverCancellation(rest.doc('cancellationNotifications/managed'),delivery);
  await deliverCancellation(rest.doc('cancellationNotifications/managed'),delivery);
  assert.equal(deliveries,1);
  await seed('mailSettings/publicEvents',{enabled:true,recipients:['recipient@example.test']});
  for(const context of [anon,db,manager]){
    await (context===manager?assertSucceeds:assertFails)(getDoc(doc(context,'mailSettings','publicEvents')));
    await assertFails(setDoc(doc(context,'publicEventDeliveries','forged'),{status:'sent'}));
  }
  await assertSucceeds(getDoc(doc(worker,'mailSettings','publicEvents')));
  await assertFails(setDoc(doc(worker,'mailSettings','publicEvents'),{recipients:['attacker@example.test']}));
  const publicEvent={...base,isPublic:true,roomId:'',periodIds:['p01'],date:'2026-10-26'};
  await seed('publicBookings/public-event',publicEvent);
  let publicEmails=0;
  const publicDeps={db:rest,periods:[{id:'p01',start:'08:00',end:'08:15'}],rooms:[],catalog:{},now:()=>Date.parse('2026-10-26T07:00:00Z'),token:'12345678-1234-1234-1234-123456789012',send:async()=>{publicEmails++;}};
  const week=await preparePublicWeek(rest,publicDeps.now(),publicDeps.periods);
  await deliverPublicWeek(week,'recipient@example.test',publicDeps);
  await deliverPublicWeek(week,'recipient@example.test',publicDeps);
  assert.equal(publicEmails,1);
  await assert.rejects(deliverPublicWeek(week,'attacker@example.test',publicDeps));
  await assertFails(getDocs(collection(db,'publicEventDeliveries')));
  const receipts=await getDocs(collection(worker,'publicEventDeliveries'));
  assert.equal(receipts.size,1);
  await assertFails(setDoc(doc(worker,'publicEventDeliveries',receipts.docs[0].id),{recipient:'attacker@example.test'},{merge:true}));
  assert.ok((await rest.upcoming('2026-10-26')).some(d=>d.id==='public-event'));

  assert.equal((await rest.doc('cancellationNotifications/managed').get()).data().status,'sent');
  assert.ok(Object.values((await getDoc(doc(db,'eventDays',date))).data().bookings).every(id=>id==='keep'));
  await assertFails(setDoc(doc(db,'users','teacher'),{active:true,role:'admin',canCancelAll:true}));
  await assertFails(create('forged-owner',{}, {db:manager}));
  await seed('users/manager',{active:false,role:'admin',canCancelAll:true});
  await assertFails(cancel('keep',{db:manager}));
  await seed('users/manager',{active:true,role:'admin',canCancelAll:false});
  await assertFails(cancel('keep',{db:manager}));
  await seed('users/manager',{active:true,role:'admin',canCancelAll:true});
  await assertSucceeds(cancel('keep',{db:manager}));
  await assertSucceeds(create('roomless-managed',{roomId:'',groupIds:[],teacherIds:[]}));
  await assertSucceeds(cancel('roomless-managed',{db:manager}));
  for(const selected of [['p01,p02'],['p01','p03'],['p02','p01'],['p01','p01'],['p99'],[],periods.slice(0,17).map(p=>p.id)])await assertFails(create('bad',{periodIds:selected}));
  for(const override of [{roomId:'unknown'},{groupIds:['unknown']},{teacherIds:['unknown']},{groupIds:[base.groupIds[0],base.groupIds[0]]},{eventType:'Unknown'},{isPublic:'yes'},{mode:'online',onlineUrl:'javascript:alert(1)'},{mode:'online',onlineUrl:''},{mode:'physical',onlineUrl:'https://example.test'},{creatorName:'Forged'}])await assertFails(create('bad',override));
  for(const options of [{locks:false},{publish:false},{public:{title:'Forged'}},{public:{ownerUid:'teacher'}},{public:{creatorName:'Forged'}},{private:{createdAt:new Date(0)}},{tamper:(b,k)=>delete b[k[0]]},{tamper:(b,k)=>b[k[0]]='other'},{tamper:b=>b['extra__p01']='bad'}])await assertFails(create('bad',{},options));
  await assertFails(create('bad',{}, {db:other}));
  await assertFails(setDoc(doc(anon,'publicBookings','fake'),base));
  await assertFails(setDoc(doc(db,'publicBookings','fake'),base));
  for(const eventType of ['Mbledhje','Tryezë','Diskutim','Punëtori','Ligjëratë e ftuar','Ceremoni','Kolokium','Ekspozitë']){
    await assertSucceeds(create('new-type',{eventType}));
    await assertSucceeds(cancel('new-type'));
  }
  for(const description of [undefined,'',Array(99).fill('word').join(' '),' '.repeat(100),'a'.repeat(99),' '+ 'a'.repeat(99)+' ']) {
    await assertFails(create('description',{isPublic:true,...(description===undefined?{}:{description})}));
  }
  const longTitle=Array(20).fill('Panel').join(' ');
  for(const description of [longTitle,' '+longTitle.toUpperCase().replaceAll(' ','\n\t')+' ']) {
    await assertFails(create('description',{isPublic:true,title:longTitle,description}));
  }
  await assertSucceeds(create('description',{isPublic:true,description:Array(100).fill('fjalë').join(' ')}));
  await assertSucceeds(cancel('description'));
  await assertSucceeds(create('description',{isPublic:true,description:Array(500).fill('fjalë').join(' ')}));
  await assertSucceeds(cancel('description'));
  await assertFails(create('description',{isPublic:true,description:Array(501).fill('fjalë').join(' ')}));
  await assertFails(create('description',{isPublic:true,description:Array(501).fill('fjalë').join('\n')}));
  await assertFails(create('description',{isPublic:false,description:'Përshkrim i fshehur'}));
  await assertSucceeds(create('optional',{roomId:'',groupIds:[],teacherIds:[],mode:'online',onlineUrl:'https://example.test/event'}));
  assert.equal((await getDoc(doc(anon,'publicBookings','optional'))).data().isPublic,false);
  await assertFails(getDoc(doc(anon,'reservations','optional')));
  await assertSucceeds(cancel('optional'));
  // Conflicts are independent of room choice, for each resource type and each source.
  for(const field of ['roomId','groupIds','teacherIds']){
   const selected={roomId:'',groupIds:[],teacherIds:[],[field]:base[field]};
   await assertSucceeds(create('occupied',selected));
   await assertFails(create('overlap',selected));
   await assertSucceeds(create('adjacent',{...selected,periodIds:['p02']}));
   await assertFails(cancel('occupied',{locks:false}));await assertFails(cancel('occupied',{publish:false}));await assertFails(cancel('occupied',{db:other}));
   await assertSucceeds(cancel('occupied'));await assertSucceeds(cancel('adjacent'));
   await seed('weeklyResources/5',{busyKeys:slotKeys({...base,...selected})});
   await assertFails(create('fet',selected));
   await seed('weeklyResources/5',{busyKeys:[]});
  }
  const race=await Promise.allSettled([create('race-a'),create('race-b')]);
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  await cancel(race[0].status==='fulfilled'?'race-a':'race-b');
  // Old room-only records remain cancellable after occupancy migration.
  await seed('reservations/legacy',{title:'Old',date,roomId,periodIds:['p01'],ownerUid:'teacher'});
  await seed(`eventDays/${date}`,{bookings:{[`${roomId}__p01`]:'legacy'},changedReservationId:'legacy'});
  await assertSucceeds(cancel('legacy'));
  await assertFails(setDoc(doc(db,'eventDays',date),{bookings:{},changedReservationId:'fake'}));
  await seed('settings/control',{bookingOpen:false,slotStorage:'resources-v2'});
  await assertFails(create('paused'));
 }finally{await env.cleanup();}
});
