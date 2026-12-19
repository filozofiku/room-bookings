import {readFileSync}from'node:fs';import{createRequire}from'node:module';import{test}from'node:test';import assert from'node:assert/strict';
const require=createRequire(import.meta.url),{initializeTestEnvironment,assertFails,assertSucceeds}=require('@firebase/rules-unit-testing');const{doc,setDoc,getDoc,getDocs,collection,serverTimestamp,deleteDoc}=require('firebase/firestore');
test('subscriber reporting exposes aggregate counts only; private registry and student subscriptions are worker-only',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-fet-subscription-reporting',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('firestore.rules','utf8')}});
 try{
 const manager=env.authenticatedContext('manager').firestore(),teacher=env.authenticatedContext('teacher').firestore(),inactive=env.authenticatedContext('inactive').firestore(),anon=env.unauthenticatedContext().firestore();
 const worker=env.authenticatedContext('reporting-worker',{reportingWorker:true}).firestore(),registry=env.authenticatedContext('calendar-reporting-worker',{calendarReportingWorker:true}).firestore(),fake=env.authenticatedContext('imposter',{calendarReportingWorker:true,reportingWorker:true}).firestore();
 const student=env.authenticatedContext('student',{email:'student@student.uni-pr.edu',email_verified:true}).firestore();
 await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{for(const [id,data]of[['manager',{active:true,role:'teacher',canCancelAll:true}],['teacher',{active:true,role:'teacher'}],['inactive',{active:false,role:'admin',canCancelAll:true}]])await setDoc(doc(c.firestore(),'users',id),data);});
 const subscription={email:'student@student.uni-pr.edu',active:true,selections:{'chosen':serverTimestamp()},createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
 await assertSucceeds(setDoc(doc(student,'scheduleSubscriptions','student'),subscription));
 await assertSucceeds(getDocs(collection(worker,'scheduleSubscriptions')));await assertSucceeds(getDoc(doc(student,'scheduleSubscriptions','student')));
 for(const user of [manager,teacher,inactive,anon,registry,fake]){await assertFails(getDocs(collection(user,'scheduleSubscriptions')));await assertFails(getDoc(doc(user,'scheduleSubscriptions','student')));}
 const id='00000000-0000-4000-8000-000000000001',row={active:true,identity:'student',source:'google-calendar',updatedAt:serverTimestamp()};
 await assertSucceeds(setDoc(doc(registry,'calendarSubscriberReports',id),row));await assertSucceeds(getDocs(collection(worker,'calendarSubscriberReports')));
 for(const user of [manager,teacher,inactive,anon,student,fake,registry])await assertFails(getDocs(collection(user,'calendarSubscriberReports')));
 for(const user of [manager,teacher,inactive,anon,student,fake,worker])await assertFails(setDoc(doc(user,'calendarSubscriberReports',id),row));
 await assertFails(setDoc(doc(registry,'calendarSubscriberReports',id),{...row,email:'private@student.uni-pr.edu'}));await assertFails(setDoc(doc(registry,'calendarSubscriberReports',id),{...row,identity:'made-up'}));await assertFails(deleteDoc(doc(registry,'calendarSubscriberReports',id)));
 const snapshot={status:'ready',emailActive:1,calendarActive:1,calendarUnclassified:0,lastSuccessAt:serverTimestamp(),updatedAt:serverTimestamp()};
 await assertSucceeds(setDoc(doc(worker,'reportSettings','subscriptions'),snapshot));await assertSucceeds(getDoc(doc(manager,'reportSettings','subscriptions')));
 for(const user of [teacher,inactive,anon,student,registry,fake])await assertFails(getDoc(doc(user,'reportSettings','subscriptions')));
 for(const user of [manager,teacher,anon,student,registry,fake])await assertFails(setDoc(doc(user,'reportSettings','subscriptions'),snapshot));
 await assertFails(setDoc(doc(worker,'reportSettings','subscriptions'),{...snapshot,emailActive:-1}));await assertFails(setDoc(doc(worker,'reportSettings','subscriptions'),{...snapshot,calendarActive:1.5}));await assertFails(setDoc(doc(worker,'reportSettings','subscriptions'),{...snapshot,emails:['private@student.uni-pr.edu']}));
 await assertFails(setDoc(doc(registry,'users','student'),{active:true,canCancelAll:true}));await assertFails(setDoc(doc(worker,'scheduleSubscriptions','student'),subscription));
 assert.equal((await getDocs(collection(worker,'scheduleSubscriptions'))).size,1);
 }finally{await env.cleanup();}
});
