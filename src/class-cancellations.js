import {occupancyLocks} from './booking-occupancy.js';
import {collection,doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {BookingError} from './booking-ui.js';
import {recordRegularChange} from './schedule-change-events.js';

export function classCancellationReasonError(reason){
  if(typeof reason!=='string'||!reason.trim())return 'Jepni arsyen e anulimit të mësimit.';
  if(reason.trim().length>500)return 'Arsyeja e anulimit mund të ketë deri në 500 karaktere.';
  return '';
}

export async function setClassCancelled(db,classId,date,cancelled,user,reason=''){
  const noticeRef=doc(collection(db,'teacherNotifications'));
  if(cancelled){
    const error=classCancellationReasonError(reason);
    if(error)throw new BookingError(error);
  }
  return runTransaction(db,async tx=>{
    const dayRef=doc(db,'calendarDays',date);
    const [profile,control,regular,daySnap,occupancy]=await Promise.all([
      tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'settings','control')),
      tx.get(doc(db,'regularClasses',classId)),tx.get(dayRef),cancelled?null:tx.get(doc(db,'eventDays',date))
    ]);
    const teacherIds=profile.data()?.teacherIds||[],lesson=regular.data(),day=daySnap.data();
    const elevated=profile.data()?.canCancelAll===true;
    if(!profile.data()?.active || !['teacher','admin'].includes(profile.data()?.role) || !lesson || (!elevated&&!lesson.teacherIds.some(id=>teacherIds.includes(id))))throw new BookingError('Mund të ndryshoni vetëm mësimin tuaj.');
    if(!control.data()?.bookingOpen)throw new BookingError('Rezervimet janë pezulluar.');
    if(!day?.fetActive || String(day.weekday)!==lesson.weekday || date<control.data().startDate || date>control.data().endDate)throw new BookingError('Kjo orë mësimore nuk është e planifikuar për datën e zgjedhur.');
    const cancelledClasses={...day.cancelledClasses};
    if(Boolean(cancelledClasses[classId])===cancelled)return;
    if(!cancelled&&cancelledClasses[classId]?.moveReservationId&&(await tx.get(doc(db,'reservations',cancelledClasses[classId].moveReservationId))).exists())throw new BookingError('Anuloni fillimisht rezervimin zëvendësues për ta rikthyer mësimin origjinal.');
    if(!cancelled && lesson.keys.some(key=>occupancyLocks(occupancy.data()||{})[key]))throw new BookingError('Mësimi nuk mund të rikthehet: salla, grupi ose mësimdhënësi është rezervuar ndërkohë.');
    const released=new Set(day.releasedKeys||[]);
    const by=lesson.teacherIds.find(id=>teacherIds.includes(id))||lesson.teacherIds[0];
    const notifyOthers=elevated||lesson.teacherIds.some(id=>!teacherIds.includes(id));
    if(cancelled){
      cancelledClasses[classId]={by,at:serverTimestamp(),class:lesson.publicInfo,reason:reason.trim(),...(notifyOthers?{notificationId:noticeRef.id}:{})};
      if(notifyOthers)tx.set(noticeRef,{kind:'teacher-cancelled',source:'regular',entityId:classId,
        booking:{title:lesson.publicInfo.subject,date,roomId:lesson.roomId,periodIds:lesson.periodIds,teacherIds:lesson.teacherIds,ownerUid:user.uid},
        actorUid:user.uid,actorName:profile.data().bookingName||user.displayName||'Mësimdhënës',reason:reason.trim(),createdAt:serverTimestamp(),status:'pending'});
      lesson.keys.forEach(key=>released.add(key));
    }else{
      delete cancelledClasses[classId];lesson.keys.forEach(key=>released.delete(key));
    }
    recordRegularChange(tx,db,classId,date,lesson,day.cancelledClasses?.[classId],cancelledClasses[classId]);
    tx.update(dayRef,{cancelledClasses,releasedKeys:[...released].sort(),changedClassId:classId,classChangeBy:by,classChangeAt:serverTimestamp()});
  });
}
