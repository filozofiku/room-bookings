import {collection,doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {changeOccupancy,occupancyConflict,exclusiveKeys} from './booking-occupancy.js';
import {isTeaching,canScheduleDepartment,DEPARTMENTS,validateElectivePair,usageOverlaps,changeTeachingUsage,teachingFetKeys,teachingActivityNames} from './teaching-model.js';
import {recordActivity} from './activity-events.js';
import {notifyTeachers,notifyTeacherModification} from './teacher-notifications.js';
import {SPECIAL_ROOMS} from './booking-resources.js';
const usageRef=(db,activity)=>doc(db,'teachingUsage',activity.semesterId+'__'+activity.id);
const assertStaff=(profile,department)=>{if(!canScheduleDepartment(profile,department))throw Error('Nuk keni autorizim për këtë departament.');};
export async function createTeachingActivity(db,input,user){
 const names=teachingActivityNames(input);
 const ref=doc(collection(db,'teachingActivities'));
 return runTransaction(db,async tx=>{
  const [profile,config,catalog]=await Promise.all([tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'teachingConfig','current')),tx.get(doc(db,'resourceCatalog','current'))]);
  const term=config.data(),cohort=term?.cohorts?.[input.cohortId];if(!cohort)throw Error('Zgjidhni grupin e studentëve.');assertStaff(profile.data(),cohort.departmentId);
  if(!['lecture','exercises'].includes(input.lessonType)||!['obligatory','elective'].includes(input.courseType)||!input.teacherIds?.length||input.teacherIds.some(id=>!catalog.data()?.teachers[id]))throw Error('Plotësoni saktë aktivitetin, llojin dhe mësimdhënësit.');
  const activity={...names,cohortId:input.cohortId,cohortName:cohort.name,departmentId:cohort.departmentId,semesterId:term.semesterId,teacherIds:[...new Set(input.teacherIds)].sort(),groupIds:cohort.groupIds,lessonType:input.lessonType,courseType:input.courseType,legacyClassId:'',allowedPeerIds:[],allowedWeeklyPeerIds:[],createdBy:user.uid,createdAt:serverTimestamp()};
  tx.set(ref,activity);tx.set(usageRef(db,{...activity,id:ref.id}),{slots:{},weeklySlots:[]});return {id:ref.id,...activity};
 });
}
export async function setElectivePair(db,firstId,secondId,allow,user){
 if(firstId===secondId)throw Error('Zgjidhni dy aktivitete të ndryshme.');const log=doc(collection(db,'teachingPolicyEvents'));
 return runTransaction(db,async tx=>{
  const [profile,firstSnap,secondSnap]=await Promise.all([tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'teachingActivities',firstId)),tx.get(doc(db,'teachingActivities',secondId))]);
  if(profile.data()?.canCancelAll!==true)throw Error('Vetëm përdoruesit me autorizim të lartë mund të ndryshojnë çiftet.');
  const first={id:firstId,...firstSnap.data()},second={id:secondId,...secondSnap.data()};validateElectivePair(first,second);
  const [left,right]=await Promise.all([tx.get(usageRef(db,first)),tx.get(usageRef(db,second))]);
  if(!allow&&usageOverlaps(left.data(),right.data()))throw Error('Çifti ka aktivitete të mbivendosura. Ndryshoni oraret para heqjes së autorizimit.');
  for(const [activity,peer] of [[first,second],[second,first]]){
   const peers=new Set(activity.allowedPeerIds),weekly=new Set(activity.allowedWeeklyPeerIds);allow?peers.add(peer.id):peers.delete(peer.id);if(peer.legacyClassId)allow?weekly.add(peer.legacyClassId):weekly.delete(peer.legacyClassId);
   tx.update(doc(db,'teachingActivities',activity.id),{allowedPeerIds:[...peers].sort(),allowedWeeklyPeerIds:[...weekly].sort(),policyChangeId:log.id,updatedBy:user.uid,updatedAt:serverTimestamp()});
  }
  tx.set(log,{activityIds:[firstId,secondId],semesterId:first.semesterId,cohortId:first.cohortId,allowed:allow,actorUid:user.uid,createdAt:serverTimestamp()});
 });
}
export async function setTeachingAccess(db,targetUid,departmentId,role,user){
 if(departmentId&&!Object.hasOwn(DEPARTMENTS,departmentId)||!['','chair','secretary'].includes(role))throw Error('Zgjidhni departamentin dhe rolin.');
 const log=doc(collection(db,'teachingAccessEvents'));
 return runTransaction(db,async tx=>{
  const [actor,target]=await Promise.all([tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'users',targetUid))]);if(actor.data()?.active!==true||actor.data()?.canCancelAll!==true)throw Error('Nuk keni autorizim.');
  if(!target.exists()||target.data()?.active!==true||!['teacher','admin'].includes(target.data()?.role))throw Error('Llogaria duhet të jetë e miratuar për rezervime.');
  const departments=departmentId?[departmentId]:[],departmentRole=departmentId?role:'';
  tx.update(doc(db,'users',targetUid),{teachingDepartmentIds:departments,departmentRole,teachingAccessEventId:log.id});
  tx.set(log,{targetUid,teachingDepartmentIds:departments,departmentRole,actorUid:user.uid,createdAt:serverTimestamp()});
 });
}
export async function saveTeachingSession(db,input,user,editing=null){
 const ref=editing?doc(db,'reservations',editing.id):doc(collection(db,'reservations'));
 return runTransaction(db,async tx=>{
  const [profileSnap,controls,config,activitySnap,beforeSnap]=await Promise.all([tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'settings','control')),tx.get(doc(db,'teachingConfig','current')),tx.get(doc(db,'teachingActivities',input.teachingActivityId)),...(editing?[tx.get(ref)]:[])]);
  const profile=profileSnap.data(),settings=controls.data(),term=config.data(),activity={id:activitySnap.id,...activitySnap.data()},before=beforeSnap?.data();assertStaff(profile,activity.departmentId);
  if(!activitySnap.exists()||!term?.enabled||term.semesterId!==activity.semesterId||term.regularClassesVersion!==(settings.regularClassesVersion||''))throw Error('Orari mësimor nuk është konfiguruar. Kontaktoni administratorin.');
  if(!settings.bookingOpen||input.date<term.startDate||input.date>term.endDate)throw Error('Data është jashtë semestrit ose rezervimet janë pezulluar.');
  if(editing&&(!isTeaching(before)||(before.revision||0)!==editing.revision||before.teachingActivityId!==activity.id))throw Error('Rezervimi është ndryshuar. Rifreskoni listën.');
  if(profile.canCancelAll!==true&&(profile.requiresApproval===true||SPECIAL_ROOMS.includes(input.roomId)))throw Error('Për këtë rezervim nevojitet një përdorues me autorizim të lartë.');
  const [calendar,newDay,oldDay,usage,students]=await Promise.all([tx.get(doc(db,'calendarDays',input.date)),tx.get(doc(db,'eventDays',input.date)),...(before&&before.date!==input.date?[tx.get(doc(db,'eventDays',before.date))]:[Promise.resolve(null)]),tx.get(usageRef(db,activity)),editing?tx.get(doc(db,'studentNotifications',ref.id)):Promise.resolve({data:()=>null})]);
  const day=calendar.data();if(!day?.bookingAllowed)throw Error('Rezervimet janë të mbyllura për këtë datë.');
  const [weekly,weeklyGroups]=day.fetActive?await Promise.all([tx.get(doc(db,'weeklyResources',String(day.weekday))),tx.get(doc(db,'weeklyTeachingGroups',String(day.weekday)))]):[null,null];
  const oldState=before?(before.date===input.date?newDay.data():oldDay.data()):null;
  const destination=before?.date===input.date?changeOccupancy(oldState||{},ref.id,before,null):newDay.data()||{};
  const data={title:activity.title,...(activity.titleEn?{titleEn:activity.titleEn}:{}),date:input.date,roomId:input.mode==='online'?'':input.roomId,periodIds:input.periodIds,teacherIds:activity.teacherIds,groupIds:activity.groupIds,eventType:'Mësim',teachingActivityId:activity.id,cohortId:activity.cohortId,cohortName:activity.cohortName,departmentId:activity.departmentId,semesterId:activity.semesterId,lessonType:activity.lessonType,courseType:activity.courseType,mode:input.mode||'physical',isPublic:false,description:'',location:'',onlineUrl:input.mode==='online'?input.onlineUrl||'':'',ownerUid:before?.ownerUid||user.uid,creatorName:before?.creatorName||profile.bookingName||user.displayName||'Mësimdhënës',createdAt:before?.createdAt||serverTimestamp()};
  const busy=day.fetActive?teachingFetKeys(data,weekly.data()?.busyKeys||[],weeklyGroups.data(),day,activity):[];
  const conflict=occupancyConflict(data,destination,busy,day.releasedKeys||[],activity);if(conflict)throw Error(conflict);
  const booking=before?{...data,revision:(before.revision||0)+1,updatedAt:serverTimestamp()}:data;
  if(before?.studentEmails?.length||students.data()?.recipients?.length)throw Error('Ky rezervim ka listë individuale studentësh. Kontaktoni administratorin.');
  const {ownerUid,...published}=booking;tx.set(ref,booking);tx.set(doc(db,'publicBookings',ref.id),published);
  if(before&&before.date!==input.date)tx.set(doc(db,'eventDays',before.date),changeOccupancy(oldState,ref.id,before,null));
  tx.set(doc(db,'eventDays',input.date),changeOccupancy(destination,ref.id,null,booking,activity));
  tx.set(usageRef(db,activity),changeTeachingUsage(usage.data(),ref.id,before,booking));
  if(before){notifyTeacherModification(tx,db,ref.id,before,booking,user);tx.set(doc(db,'modificationNotifications',`${ref.id}__${booking.revision}`),{reservationId:ref.id,before,booking,previousKeys:exclusiveKeys(before,oldState),modifiedBy:user.uid,modifierName:user.displayName||'Mësimdhënës',createdAt:serverTimestamp(),status:before.ownerUid===user.uid?'recorded':'pending'});}
  else notifyTeachers(tx,db,ref.id,booking,user.uid,'created');
  recordActivity(tx,db,before?'edited':'created',ref.id,booking,user,before?{before}:{method:'direct'});return {id:ref.id,...booking};
 });
}
export async function cancelTeachingSession(db,id,user){
 return runTransaction(db,async tx=>{
  const [profile,record,students]=await Promise.all([tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'reservations',id)),tx.get(doc(db,'studentNotifications',id))]);
  const booking=record.data();if(!isTeaching(booking))throw Error('Rezervimi nuk ekziston.');assertStaff(profile.data(),booking.departmentId);
  if(booking.studentEmails?.length||students.data()?.recipients?.length)throw Error('Ky rezervim ka listë individuale studentësh. Kontaktoni administratorin.');
  const [day,usage,settings]=await Promise.all([tx.get(doc(db,'eventDays',booking.date)),tx.get(usageRef(db,{semesterId:booking.semesterId,id:booking.teachingActivityId})),tx.get(doc(db,'settings','control'))]);if(!settings.data()?.bookingOpen)throw Error('Rezervimet janë pezulluar.');
  tx.set(doc(db,'eventDays',booking.date),changeOccupancy(day.data(),id,booking,null));tx.set(usageRef(db,{semesterId:booking.semesterId,id:booking.teachingActivityId}),changeTeachingUsage(usage.data(),id,booking,null));
  if(booking.ownerUid!==user.uid)tx.set(doc(db,'cancellationNotifications',id),{booking,reason:'Anulim nga përgjegjësi i departamentit',cancelledBy:user.uid,cancellerName:user.displayName||'Mësimdhënës',createdAt:serverTimestamp(),status:'pending'});
  notifyTeachers(tx,db,id,booking,user.uid,'cancelled');recordActivity(tx,db,'cancelled',id,booking,user);tx.delete(doc(db,'reservations',id));tx.delete(doc(db,'publicBookings',id));
 });
}
