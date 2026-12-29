import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,getDocs,collection,query,where,orderBy,updateDoc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {createTeachingActivity,setElectivePair,setTeachingAccess,saveTeachingSession,cancelTeachingSession} from '../src/teaching-service.js';
import {recordActivity} from '../src/activity-events.js';
import {changeOccupancy} from '../src/booking-occupancy.js';import {validPeriodRanges} from '../src/booking-resources.js';
test('department teaching sessions and semester elective pairs are enforced atomically',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-department-teaching',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('firestore.rules','utf8')}});
 const users={chair:{uid:'chair',displayName:'History'},psy:{uid:'psy',displayName:'Psychology'},admin:{uid:'admin',displayName:'Admin'},teacher:{uid:'teacher',displayName:'Teacher'}};
 const clients=Object.fromEntries(Object.entries(users).map(([id,user])=>[id,env.authenticatedContext(id,{name:user.displayName}).firestore()]));
 const seed=(path,data)=>env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),path),data));
 const term='2026-fall',date='2026-11-16',next='2026-11-17',periods=Array.from({length:16},(_,i)=>({id:'p'+String(i+1).padStart(2,'0')}));
 const activity=(title,teacherIds=['t1'],cohortId='eg_11')=>({title,titleEn:'English '+title,teacherIds,cohortId,lessonType:'lecture',courseType:'elective'});
 const session=(id,overrides={})=>({teachingActivityId:id,date,roomId:'r1',periodIds:['p01','p02'],mode:'physical',onlineUrl:'',...overrides});
 try{
 await env.clearFirestore();await seed('settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-09-15',endDate:'2026-12-31',regularClassesVersion:'v1',auditLoggingRequired:true,scheduleRevisionRequired:true,periodOrder:Object.fromEntries(periods.map((p,i)=>[p.id,i])),validPeriodRanges:validPeriodRanges(periods)});
 await seed('teachingConfig/current',{enabled:true,semesterId:term,startDate:'2026-09-15',endDate:'2026-12-31',regularClassesVersion:'v1',cohorts:{eg_11:{name:'Histori-2BA',departmentId:'histori',groupIds:['g1','g2']},eg_16:{name:'Psikologji-1BA',departmentId:'psikologji',groupIds:['g3']}}});
 await seed('resourceCatalog/current',{rooms:{r1:'Room 1',r2:'Room 2',r3:'Room 3'},teachers:{t1:'Teacher 1',t2:'Teacher 2',t3:'Teacher 3'},groups:{g1:'History elective 1',g2:'History elective 2',g3:'Psychology'}});
 for(const [id,extra] of [['chair',{departmentRole:'chair',teachingDepartmentIds:['histori']}],['psy',{departmentRole:'secretary',teachingDepartmentIds:['psikologji']}],['admin',{canCancelAll:true}],['teacher',{}]])await seed('users/'+id,{active:true,role:'teacher',...extra});
 for(const day of [date,next]){await seed('calendarDays/'+day,{bookingAllowed:true,fetActive:false,weekday:'1'});await seed('eventDays/'+day,{bookings:{},changedReservationId:''});}
 for(let i=0;i<7;i++){await seed('weeklyResources/'+i,{busyKeys:[]});await seed('weeklyTeachingGroups/'+i,{claims:{}});}
 await assert.rejects(createTeachingActivity(clients.teacher,activity('Denied'),users.teacher));await assert.rejects(createTeachingActivity(clients.psy,activity('Wrong department'),users.psy));
 const a=await assertSucceeds(createTeachingActivity(clients.chair,activity('History A'),users.chair)),b=await assertSucceeds(createTeachingActivity(clients.chair,activity('History B',['t2']),users.chair)),c=await assertSucceeds(createTeachingActivity(clients.chair,activity('History C',['t3']),users.chair));
 await assertSucceeds(createTeachingActivity(clients.admin,activity('Psychology',['t1'],'eg_16'),users.admin));
 await assertRejectsPolicy(clients.chair,a.id,b.id,users.chair);
 const one=await assertSucceeds(saveTeachingSession(clients.chair,session(a.id),users.chair));
 await assertSucceeds(getDocs(query(collection(clients.chair,'teachingActivities'),where('departmentId','==','histori'),where('semesterId','==',term))));
 await assertSucceeds(getDocs(query(collection(clients.chair,'reservations'),where('eventType','==','Mësim'),where('departmentId','==','histori'),where('date','>=',date),where('date','<=',next),orderBy('date','asc'))));
 await assertFails(getDocs(query(collection(clients.chair,'reservations'),where('eventType','==','Mësim'),where('departmentId','==','psikologji'))));
 await assert.rejects(saveTeachingSession(clients.chair,session(b.id,{roomId:'r2'}),users.chair),/Grupi/);
 await assertSucceeds(setElectivePair(clients.admin,a.id,b.id,true,users.admin));await assertSucceeds(setElectivePair(clients.admin,b.id,c.id,true,users.admin));
 await assert.rejects(saveTeachingSession(clients.chair,session(c.id,{roomId:'r3'}),users.chair),/Grupi/);
 await assert.rejects(saveTeachingSession(clients.chair,session(b.id),users.chair),/Salla/);
 const two=await assertSucceeds(saveTeachingSession(clients.chair,session(b.id,{roomId:'r2'}),users.chair));

 // Ordinary bookings preserve teaching claims; forged removal or group overlap is rejected.
 const panelRecord={title:'Department meeting',date,roomId:'r3',periodIds:['p16'],teacherIds:[],groupIds:[],eventType:'Mbledhje',mode:'physical',onlineUrl:'',isPublic:false,description:'',location:'',ownerUid:'chair',creatorName:'History',createdAt:serverTimestamp()};
 async function panelMutation(tamper=false){return runTransaction(clients.chair,async tx=>{const state=await tx.get(doc(clients.chair,'eventDays',date));let next=changeOccupancy(state.data(),'meeting',null,panelRecord);if(tamper){next.teachingGroups={};next.teachingBusy={};}tx.set(doc(clients.chair,'eventDays',date),next);tx.set(doc(clients.chair,'reservations','meeting'),panelRecord);const {ownerUid,...published}=panelRecord;tx.set(doc(clients.chair,'publicBookings','meeting'),published);recordActivity(tx,clients.chair,'created','meeting',panelRecord,users.chair,{method:'direct'});});}
 await assertFails(panelMutation(true));await assertSucceeds(panelMutation());
 await assertSucceeds(runTransaction(clients.chair,async tx=>{const state=await tx.get(doc(clients.chair,'eventDays',date));const record=await tx.get(doc(clients.chair,'reservations','meeting'));tx.set(doc(clients.chair,'eventDays',date),changeOccupancy(state.data(),'meeting',record.data(),null));tx.delete(doc(clients.chair,'reservations','meeting'));tx.delete(doc(clients.chair,'publicBookings','meeting'));recordActivity(tx,clients.chair,'cancelled','meeting',record.data(),users.chair);}));
 await assert.rejects(setElectivePair(clients.admin,a.id,b.id,false,users.admin),/mbivendosura/);
 // Bypass the UI check: revoking a used pair is also rejected by security rules.
 await assertFails(runTransaction(clients.admin,async tx=>{const log=doc(clients.admin,'teachingPolicyEvents','forged-revoke');const snapshots=await Promise.all([a,b].map(own=>tx.get(doc(clients.admin,'teachingActivities',own.id))));for(const [index,[own,peer]] of [[a,b],[b,a]].entries()){const snap=snapshots[index];tx.update(doc(clients.admin,'teachingActivities',own.id),{allowedPeerIds:snap.data().allowedPeerIds.filter(id=>id!==peer.id),allowedWeeklyPeerIds:[],policyChangeId:log.id,updatedBy:'admin',updatedAt:serverTimestamp()});}tx.set(log,{activityIds:[a.id,b.id],semesterId:term,cohortId:'eg_11',allowed:false,actorUid:'admin',createdAt:serverTimestamp()});}));
 await assertSucceeds(saveTeachingSession(clients.chair,session(b.id,{date:next,roomId:'r2'}),users.chair,{id:two.id,revision:0}));await assertSucceeds(setElectivePair(clients.admin,a.id,b.id,false,users.admin));
 await assertSucceeds(cancelTeachingSession(clients.chair,one.id,users.chair));await assertSucceeds(cancelTeachingSession(clients.chair,two.id,users.chair));
 await assertFails(updateDoc(doc(clients.chair,'users/chair'),{canCancelAll:true}));await assertSucceeds(setTeachingAccess(clients.admin,'teacher','histori','secretary',users.admin));await assertSucceeds(createTeachingActivity(clients.teacher,activity('Secretary course'),users.teacher));
 await assertFails(updateDoc(doc(clients.teacher,'teachingActivities',a.id),{allowedPeerIds:[b.id]}));
 const large=await assertSucceeds(createTeachingActivity(clients.chair,activity('Full teaching block',['t1','t2','t3']),users.chair));
 const longSession=await assertSucceeds(saveTeachingSession(clients.chair,session(large.id,{date:next,periodIds:periods.map(p=>p.id)}),users.chair));await assertSucceeds(cancelTeachingSession(clients.chair,longSession.id,users.chair));
 // Imported weekly electives obey the same exact-pair policy, with physical resources protected.
 const legacy={...a,id:'legacy',title:'Imported elective',teacherIds:['t2'],legacyClassId:'class-1',allowedPeerIds:[],allowedWeeklyPeerIds:[],createdBy:'admin',createdAt:serverTimestamp()};delete legacy.id;
 await seed('teachingActivities/legacy',legacy);await seed('teachingUsage/'+term+'__legacy',{slots:{},weeklySlots:[date+'__p05']});
 await seed('calendarDays/'+date,{bookingAllowed:true,fetActive:true,weekday:'1'});
 await seed('weeklyResources/1',{busyKeys:['g1__p05','g2__p05','t2__p05','r2__p05']});
 await seed('weeklyTeachingGroups/1',{claims:{'class-1':'#class-1~g1__p05|#class-1~g2__p05'}});
 await assert.rejects(saveTeachingSession(clients.chair,session(a.id,{periodIds:['p05'],roomId:'r3'}),users.chair),/Grupi/);
 await assertSucceeds(setElectivePair(clients.admin,a.id,'legacy',true,users.admin));
 await assert.rejects(saveTeachingSession(clients.chair,session(a.id,{periodIds:['p05'],roomId:'r2'}),users.chair),/Salla/);
 const weeklyOverlap=await assertSucceeds(saveTeachingSession(clients.chair,session(a.id,{periodIds:['p05'],roomId:'r3'}),users.chair));
 await assert.rejects(setElectivePair(clients.admin,a.id,'legacy',false,users.admin),/mbivendosura/);
 await assertSucceeds(cancelTeachingSession(clients.chair,weeklyOverlap.id,users.chair));await assertSucceeds(setElectivePair(clients.admin,a.id,'legacy',false,users.admin));
 const race=await Promise.allSettled([saveTeachingSession(clients.chair,session(a.id),users.chair),saveTeachingSession(clients.chair,session(c.id,{roomId:'r3'}),users.chair)]);assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
 }finally{await env.cleanup();}
 async function assertRejectsPolicy(db,a,b,user){await assert.rejects(setElectivePair(db,a,b,true,user));}
});
