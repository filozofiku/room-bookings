import {collection,doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {canScheduleDepartment} from './teaching-model.js';
import {changeOccupancy} from './booking-occupancy.js';
import {PLANNING_WEEKDAYS,planningRoomAllowed,planPeriodIds,changePlanningUsage} from './teaching-plan-model.js';
const dayRef=(db,term,weekday)=>doc(db,'teachingPlanDays',term+'__'+weekday);
const usageRef=(db,activity)=>doc(db,'teachingUsage',activity.semesterId+'__'+activity.id);
const authorize=(profile,term,activity)=>{if(!term?.enabled||term.mode!=='planning'||activity.semesterId!==term.semesterId||!term.cohorts?.[activity.cohortId]||activity.legacyClassId!==''||!canScheduleDepartment(profile,activity.departmentId))throw Error('Nuk keni autorizim për këtë planifikim.');};
function audit(tx,db,id,before,after,user){const record=after||before,action=after?(before?'edited':'created'):'cancelled',suffix=after?String(after.revision):'cancelled__'+before.revision;tx.set(doc(db,'teachingPlanEvents',id+'__'+suffix),{action,sessionId:id,semesterId:record.semesterId,departmentId:record.departmentId,before:before||null,after:after||null,actorUid:user.uid,createdAt:serverTimestamp()});}
export async function saveTeachingPlanSession(db,input,user,editing=null){
 const ref=editing?doc(db,'teachingPlans',editing.id):doc(collection(db,'teachingPlans'));
 return runTransaction(db,async tx=>{
  const [profile,config,definition,prior]=await Promise.all([tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'teachingConfig','current')),tx.get(doc(db,'teachingActivities',input.teachingActivityId)),editing?tx.get(ref):Promise.resolve(null)]);
  const term=config.data(),activity={id:definition.id,...definition.data()},before=prior?.data();authorize(profile.data(),term,activity);
  if(!Object.hasOwn(PLANNING_WEEKDAYS,input.weekday))throw Error('Zgjidhni ditën e javës.');
  if(!planningRoomAllowed(term,input.roomId,input.weekday))throw Error('Salla nuk është e disponueshme për këtë ditë të planifikimit.');
  if(editing&&(!prior?.exists()||(before.revision||0)!==editing.revision||before.teachingActivityId!==activity.id))throw Error('Planifikimi është ndryshuar. Rifreskoni listën.');
  const periodIds=planPeriodIds(term,input.startPeriodId,input.academicHours),target=dayRef(db,term.semesterId,input.weekday);
  const [day,oldDay,usage]=await Promise.all([tx.get(target),before&&before.weekday!==input.weekday?tx.get(dayRef(db,term.semesterId,before.weekday)):Promise.resolve(null),tx.get(usageRef(db,activity))]);
  const oldState=before?(before.weekday===input.weekday?day.data():oldDay.data()):null;
  const destination=before?.weekday===input.weekday?changeOccupancy(oldState||{},ref.id,before,null):day.data()||{};
  const data={title:activity.title,...(activity.titleEn?{titleEn:activity.titleEn}:{}),weekday:input.weekday,roomId:input.roomId,academicHours:Number(input.academicHours),periodIds,teacherIds:activity.teacherIds,groupIds:activity.groupIds,eventType:'Mësim',mode:'physical',teachingActivityId:activity.id,cohortId:activity.cohortId,cohortName:activity.cohortName,departmentId:activity.departmentId,semesterId:activity.semesterId,lessonType:activity.lessonType,courseType:activity.courseType,ownerUid:before?.ownerUid||user.uid,creatorName:before?.creatorName||profile.data().bookingName||user.displayName||'Mësimdhënës',createdAt:before?.createdAt||serverTimestamp(),revision:before?(before.revision||0)+1:0,updatedAt:serverTimestamp()};
  const next=changeOccupancy(destination,ref.id,null,data,activity);
  tx.set(ref,data);tx.set(target,next);
  if(before&&before.weekday!==data.weekday)tx.set(dayRef(db,term.semesterId,before.weekday),changeOccupancy(oldState,ref.id,before,null));
  tx.set(usageRef(db,activity),changePlanningUsage(usage.data(),ref.id,before,data));audit(tx,db,ref.id,before,data,user);return {id:ref.id,...data};
 });
}
export async function cancelTeachingPlanSession(db,id,user){
 return runTransaction(db,async tx=>{
  const ref=doc(db,'teachingPlans',id),[profile,config,snapshot]=await Promise.all([tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'teachingConfig','current')),tx.get(ref)]);const before=snapshot.data();if(!before)throw Error('Planifikimi nuk ekziston.');
  const [definition,day,usage]=await Promise.all([tx.get(doc(db,'teachingActivities',before.teachingActivityId)),tx.get(dayRef(db,before.semesterId,before.weekday)),tx.get(usageRef(db,{id:before.teachingActivityId,semesterId:before.semesterId}))]);authorize(profile.data(),config.data(),definition.data());
  tx.set(dayRef(db,before.semesterId,before.weekday),changeOccupancy(day.data(),id,before,null));tx.set(usageRef(db,{id:before.teachingActivityId,semesterId:before.semesterId}),changePlanningUsage(usage.data(),id,before,null));audit(tx,db,id,before,null,user);tx.delete(ref);
 });
}
