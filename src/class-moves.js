import {changeOccupancy,occupancyConflict} from './booking-occupancy.js';
import {collection,doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {BookingError} from './booking-ui.js';
import {isSpecialRoom,restrictedMakeupRoom,scheduleChanged,slotKeys} from './booking-resources.js';
import {recordActivity} from './activity-events.js';
export function classMoveOriginal(lesson,date){return {title:lesson.publicInfo.subject,date,roomId:lesson.roomId,roomName:lesson.publicInfo.room||'',periodIds:lesson.periodIds,teacherIds:lesson.teacherIds,groupIds:lesson.groupIds};}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function prepareClassMove(tx,db,booking,user){
 const move=booking.classMove;if(!move||!/^class-[A-Za-z0-9_-]+$/.test(move.classId)||!/^\d{4}-\d{2}-\d{2}$/.test(move.originalDate))throw new BookingError('Lidhja e zhvendosjes nuk është e vlefshme.');
 const originalRef=doc(db,'calendarDays',move.originalDate);
 const [profileSnap,controlSnap,lessonSnap,sourceSnap,targetSnap,occupied]=await Promise.all([
  tx.get(doc(db,'users',user.uid)),tx.get(doc(db,'settings','control')),tx.get(doc(db,'regularClasses',move.classId)),tx.get(originalRef),move.originalDate===booking.date?null:tx.get(doc(db,'calendarDays',booking.date)),tx.get(doc(db,'eventDays',booking.date))]);
 const profile=profileSnap.data(),control=controlSnap.data(),lesson=lessonSnap.data(),source=sourceSnap.data(),target=targetSnap?targetSnap.data():source;
 if(!profile?.active||!['teacher','admin'].includes(profile.role)||!lesson?.teacherIds?.length||(!profile.canCancelAll&&!lesson.teacherIds.some(id=>profile.teacherIds?.includes(id))))throw new BookingError('Mund të zhvendosni vetëm mësimin tuaj.');
 if(!control?.bookingOpen||control.slotStorage!=='resources-v2')throw new BookingError('Rezervimet janë pezulluar.');
 if(!source?.fetActive||String(source.weekday)!==lesson.weekday||source.cancelledClasses?.[move.classId]||move.originalDate<control.startDate||move.originalDate>control.endDate)throw new BookingError('Mësimi origjinal ka ndryshuar ose është anuluar. Rifreskoni dhe provoni përsëri.');
 const original=classMoveOriginal(lesson,move.originalDate);
 const originalMatches=move.original&&Object.keys(move.original).length===Object.keys(original).length&&Object.entries(original).every(([key,value])=>same(move.original[key],value));
 if(!originalMatches||!same(booking.teacherIds,lesson.teacherIds)||!same(booking.groupIds,lesson.groupIds)||booking.title!==original.title)throw new BookingError('Mësimdhënësit, grupet dhe lënda duhet të mbeten të njëjta gjatë zhvendosjes.');
 if(booking.periodIds.length!==lesson.periodIds.length)throw new BookingError('Kohëzgjatja duhet të mbetet e njëjtë me mësimin origjinal.');
 if(!move.reason?.trim()||move.reason.trim().length>500)throw new BookingError('Jepni arsyen e zhvendosjes (deri në 500 karaktere).');
 if(!scheduleChanged(original,booking))throw new BookingError('Zgjidhni një sallë, datë ose orar tjetër.');
 if(!target?.bookingAllowed||booking.date<control.startDate||booking.date>control.endDate)throw new BookingError('Rezervimet janë të mbyllura për këtë datë.');
 if(booking.mode!=='physical'||!booking.roomId||booking.isPublic||booking.eventType!=='Zëvendësim i mësimit')throw new BookingError('Zhvendosja duhet të jetë mësim fizik, pa email javor.');
 if(restrictedMakeupRoom(booking,profile.canCancelAll))throw new BookingError('Në sallat 102 dhe 127 nuk mund të rezervoni “Zëvendësim i mësimit”. Për aktivitetet e tjera mund të dërgoni kërkesë për miratim.');
 const weekly=target.fetActive?(await tx.get(doc(db,'weeklyResources',String(target.weekday)))).data():null;
 const released=[...(target.releasedKeys||[]),...(booking.date===move.originalDate?lesson.keys:[])];
 const conflict=occupancyConflict(booking,occupied.data()||{},weekly?.busyKeys||[],released);if(conflict)throw new BookingError(conflict);
 return {profile,lesson,source,originalRef,occupancy:occupied.data()||{},locks:{...(occupied.data()?.bookings||{})},requiresApproval:profile.requiresApproval===true||!profile.canCancelAll&&(isSpecialRoom(lesson.roomId)||isSpecialRoom(booking.roomId))};
}
export function commitClassMove(tx,db,id,booking,user,state){
 const {lesson,source,originalRef,profile}=state,move=booking.classMove;
 const by=lesson.teacherIds.find(id=>profile.teacherIds?.includes(id))||lesson.teacherIds[0];
 const entry={by,at:serverTimestamp(),class:lesson.publicInfo,reason:move.reason.trim(),moveReservationId:id};
 tx.update(originalRef,{cancelledClasses:{...source.cancelledClasses,[move.classId]:entry},releasedKeys:[...new Set([...(source.releasedKeys||[]),...lesson.keys])].sort(),changedClassId:move.classId,classChangeBy:by,classChangeAt:serverTimestamp()});
 const notice={kind:'teacher-moved',source:'reservation',entityId:id,before:{...move.original,ownerUid:booking.ownerUid},booking,actorUid:booking.ownerUid,actorName:booking.creatorName,reason:move.reason.trim(),createdAt:serverTimestamp(),status:'pending'};
 tx.set(doc(db,'teacherNotifications',id+'__moved'),notice);
}
export async function submitClassMove(db,data,user){
 const ref=doc(collection(db,'reservations'));
 return runTransaction(db,async tx=>{
  const booking={...data,ownerUid:user.uid,creatorName:user.displayName||'Mësimdhënës',createdAt:serverTimestamp()};
  const state=await prepareClassMove(tx,db,booking,user);
  if(state.requiresApproval){
   tx.set(doc(db,'reservationRequests',ref.id),booking);tx.set(doc(db,'requestNotifications',ref.id),{booking,kind:'request-submitted',status:'pending',createdAt:serverTimestamp()});
   recordActivity(tx,db,'requested',ref.id,booking,user);
  }else{
   tx.set(ref,booking);const {ownerUid,studentEmails,...published}=booking;tx.set(doc(db,'publicBookings',ref.id),published);
   commitClassMove(tx,db,ref.id,booking,user,state);
   tx.set(doc(db,'eventDays',booking.date),changeOccupancy(state.occupancy,ref.id,null,booking));recordActivity(tx,db,'created',ref.id,booking,user,{method:'direct'});
  }
  if(booking.studentEmails?.length)tx.set(doc(db,'studentNotifications',ref.id),{booking,recipients:booking.studentEmails,kind:'students',status:state.requiresApproval?'awaiting-approval':'pending',createdAt:serverTimestamp()});
  return {id:ref.id,requestOnly:state.requiresApproval};
 });
}
