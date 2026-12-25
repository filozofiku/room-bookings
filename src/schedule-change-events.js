import {collection,doc,serverTimestamp} from 'firebase/firestore';
export function recordScheduleRevision(tx,db){tx.set(doc(db,'publicSchedule','current'),{updatedAt:serverTimestamp()});}
export function publicBooking(booking){
 if(!booking)return null;
 const {ownerUid,studentEmails,...published}=booking;return published;
}
export function recordReservationChange(tx,db,id,kind,booking,before=null){
 if(!['created','edited','cancelled'].includes(kind))return;
 recordScheduleRevision(tx,db);
 const suffix=kind==='edited'?`edit__${booking.revision}`:kind;
 tx.set(doc(db,'scheduleChangeEvents',`${id}__${suffix}`),{source:'reservation',entityId:id,action:kind,
  before:publicBooking(kind==='cancelled'?booking:before),after:kind==='cancelled'?null:publicBooking(booking),occurredAt:serverTimestamp(),status:'pending'});
}
export function recordRegularChange(tx,db,classId,date,lesson,before,after){
 recordScheduleRevision(tx,db);
 tx.set(doc(collection(db,'scheduleChangeEvents')),{source:'regular',entityId:classId,date,lesson,
  before:before||null,after:after||null,action:after?'cancelled':'restored',occurredAt:serverTimestamp(),status:'pending'});
}
