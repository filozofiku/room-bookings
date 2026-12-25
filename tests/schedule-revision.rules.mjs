import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,getDocs,collection,deleteDoc,serverTimestamp,Timestamp} from 'firebase/firestore';
test('public version is readable, authenticated timestamp-only writes prevent forged revisions',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-fet-exams',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('firestore.rules','utf8')}});
 try{
  await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{await setDoc(doc(c.firestore(),'users/teacher'),{active:true,role:'teacher'});await setDoc(doc(c.firestore(),'users/inactive'),{active:false,role:'teacher'});});
  const teacher=env.authenticatedContext('teacher').firestore(),anonymous=env.unauthenticatedContext().firestore(),inactive=env.authenticatedContext('inactive').firestore();
  const ref=db=>doc(db,'publicSchedule/current');
  await assertFails(setDoc(ref(anonymous),{updatedAt:serverTimestamp()}));await assertFails(setDoc(ref(inactive),{updatedAt:serverTimestamp()}));
  await assertSucceeds(setDoc(ref(teacher),{updatedAt:serverTimestamp()}));assert((await assertSucceeds(getDoc(ref(anonymous)))).data().updatedAt);
  await assertFails(getDocs(collection(anonymous,'publicSchedule')));await assertFails(deleteDoc(ref(teacher)));
  await assertFails(setDoc(ref(teacher),{updatedAt:Timestamp.fromMillis(1)}));await assertFails(setDoc(ref(teacher),{updatedAt:serverTimestamp(),private:'extra'}));await assertFails(setDoc(doc(teacher,'publicSchedule/other'),{updatedAt:serverTimestamp()}));
 }finally{await env.cleanup();}
});
