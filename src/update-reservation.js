import {changeOccupancy,exclusiveKeys,occupancyConflict} from './booking-occupancy.js';
import {doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {slotKeys,needsReapproval} from './booking-resources.js';
import {BookingError} from './booking-ui.js';
import {parseStudentEmails} from './student-emails.js';
import {recordActivity} from './activity-events.js';
import {notifyTeacherModification} from './teacher-notifications.js';
export async function updateReservation(db,id,expectedRevision,data,user){
 return runTransaction(db,async tx=>{
  const ref=doc(db,'reservations',id),snapshot=await tx.get(ref);
  if(!snapshot.exists())throw new BookingError('Rezervimi nuk ekziston më. Rifreskoni listën.');
  const before=snapshot.data();
  const students=await tx.get(doc(db,'studentNotifications',id));
  if((before.revision||0)!==expectedRevision)throw new BookingError('Rezervimi është ndryshuar ndërkohë. Hapeni përsëri për redaktim.');
  return applyReservationEdit(tx,db,id,before,data,user,students);
 });
}
export async function applyReservationEdit(tx,db,id,before,data,user,students){
 const expectedRevision=before.revision||0;
 const recipients=parseStudentEmails((data.studentEmails??before.studentEmails??students.data()?.recipients??[]).join(';'));
  const controls=await tx.get(doc(db,'settings','control'));
  const profile=await tx.get(doc(db,'users',user.uid));
  if(!profile.data()?.active || (before.ownerUid!==user.uid && !profile.data()?.canCancelAll))throw new BookingError('Nuk keni leje për ta ndryshuar këtë rezervim.');
  if(profile.data()?.requiresApproval===true)throw new BookingError('Çdo rezervim dhe ndryshim nga kjo llogari kërkon miratim.');
  if(!profile.data()?.canCancelAll && needsReapproval(before,data))throw new BookingError('Ndryshimi i sallës, datës ose orës kërkon miratim.');
  if(!controls.data()?.bookingOpen)throw new BookingError('Rezervimet janë pezulluar.');
  const calendar=await tx.get(doc(db,'calendarDays',data.date));
  if(!calendar.data()?.bookingAllowed)throw new BookingError('Rezervimet janë të mbyllura për këtë datë.');
  const day=calendar.data();
  const weekly=day.fetActive?await tx.get(doc(db,'weeklyResources',String(day.weekday))):null;
  const oldRef=doc(db,'eventDays',before.date),newRef=doc(db,'eventDays',data.date);
  const oldSnap=await tx.get(oldRef),newSnap=before.date===data.date?oldSnap:await tx.get(newRef);
  const oldState=oldSnap.data()||{},newState=newSnap.data()||{};
  const oldKeys=exclusiveKeys(before,oldState);
  const released=changeOccupancy(oldState,id,before,null);
  const destination=before.date===data.date?released:newState;
  const conflict=occupancyConflict({...data,ownerUid:before.ownerUid},destination,weekly?.data()?.busyKeys||[],day.releasedKeys||[]);
  if(conflict)throw new BookingError(conflict);
  const booking={...data,...(before.classMove?{classMove:before.classMove}:{}),studentEmails:recipients,ownerUid:before.ownerUid,creatorName:before.creatorName,createdAt:before.createdAt,revision:expectedRevision+1,updatedAt:serverTimestamp()};
  const {ownerUid,studentEmails,...published}=booking;
  if(recipients.length || (before.studentEmails??students.data()?.recipients??[]).length)tx.set(doc(db,'studentChangeNotifications',`${id}__edit__${booking.revision}`),{reservationId:id,booking,before,recipients,kind:'students',eventAction:'modified',status:recipients.length?'pending':'skipped',createdAt:serverTimestamp()});
  tx.set(doc(db,'reservations',id),booking);tx.set(doc(db,'publicBookings',id),published);
  notifyTeacherModification(tx,db,id,before,booking,user);
  recordActivity(tx,db,'edited',id,booking,user,{before});
  const sameSlots=before.date===booking.date&&before.roomId===booking.roomId&&JSON.stringify(before.periodIds)===JSON.stringify(booking.periodIds)&&JSON.stringify([...(before.groupIds||[])].sort())===JSON.stringify([...(booking.groupIds||[])].sort())&&JSON.stringify([...(before.teacherIds||[])].sort())===JSON.stringify([...(booking.teacherIds||[])].sort())&&(before.eventType==='Provim')===(booking.eventType==='Provim')&&(before.eventType!=='Provim'||oldState.examRoomStorage!=='sessions-v2'||before.mode===booking.mode);
  const newKeys=slotKeys(booking);
  if(!sameSlots&&before.date!==data.date&&slotKeys(before).length)tx.set(oldRef,released);
  if(!sameSlots&&(newKeys.length||(before.date===data.date&&slotKeys(before).length)))tx.set(newRef,changeOccupancy(destination,id,null,booking));
  tx.set(doc(db,'modificationNotifications',`${id}__${booking.revision}`),{
   reservationId:id,before,booking,previousKeys:oldKeys,modifiedBy:user.uid,modifierName:user.displayName||'Mësimdhënës',createdAt:serverTimestamp(),status:before.ownerUid===user.uid?'recorded':'pending'
  });
 return booking;
}
