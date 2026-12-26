import {isTeaching,teachingGroupKeys,teachingClaim,claimIndex,claimKeys} from './teaching-model.js';
import {slotKeys,conflictMessage} from './booking-resources.js';
export const EXAM_ROOM_STORAGE='sessions-v2';
export const examSessionKey=booking=>booking.roomId+'__'+booking.ownerUid;
export const sharedDay=()=>({bookings:{},examRoomStorage:EXAM_ROOM_STORAGE,examRooms:{},examBusy:{}});
export const sharedStorage=day=>['sessions-v1',EXAM_ROOM_STORAGE].includes(day?.examRoomStorage);
// Assignment submission keeps its teachers listed, without reserving their time.
export const occupancyBooking=(booking,day)=>day?.examRoomStorage===EXAM_ROOM_STORAGE&&booking?.eventType==='Provim'&&booking.mode==='submission'?{...booking,teacherIds:[]}:booking;
export const sharedExam=(booking,day)=>sharedStorage(day)&&booking?.eventType==='Provim'&&booking.mode==='physical'&&Boolean(booking.roomId);
export function sharedKeys(booking,day){
 return sharedExam(booking,day)?[booking.roomId,...booking.teacherIds||[]].flatMap(id=>booking.periodIds.map(p=>`${id}__${p}`)).sort():[];
}
export function exclusiveKeys(booking,day){
 const shared=new Set([...sharedKeys(booking,day),...(isTeaching(booking)?teachingGroupKeys(booking):[])]);return slotKeys(occupancyBooking(booking,day)).filter(key=>!shared.has(key));
}
const index=claims=>[...new Set(Object.values(claims).flatMap(value=>value.split('|')))].sort().join('|');
export function omitOccupancy(day={},id){
 const result={...day,bookings:Object.fromEntries(Object.entries(day.bookings||{}).filter(([,value])=>value!==id))};
 if(sharedStorage(day)){
  result.examRooms={};result.examBusy={};
  for(const [room,session] of Object.entries(day.examRooms||{})){
   if(!Object.hasOwn(session.bookings,id)){result.examRooms[room]=session;result.examBusy[room]=day.examBusy[room];continue;}
   const bookings={...session.bookings};delete bookings[id];
   if(Object.keys(bookings).length){result.examRooms[room]={...session,bookings};result.examBusy[room]=index(bookings);}
  }
 }
 if(day.teachingGroups){
  result.teachingGroups={};result.teachingBusy={};
  for(const [activity,session] of Object.entries(day.teachingGroups)){
   if(!Object.hasOwn(session.bookings,id)){result.teachingGroups[activity]=session;result.teachingBusy[activity]=day.teachingBusy[activity];continue;}
   const bookings={...session.bookings};delete bookings[id];
   if(Object.keys(bookings).length){result.teachingGroups[activity]={...session,bookings};result.teachingBusy[activity]=claimIndex(bookings);}
  }
 }
 return result;
}
export function occupancyLocks(day={},booking,activity){
 const locks={...day.bookings};
 for(const [room,keys] of Object.entries(day.examBusy||{})){
  if(sharedExam(booking,day)&&booking.ownerUid&&day.examRooms?.[room]?.roomId===booking.roomId&&day.examRooms?.[room]?.ownerUid===booking.ownerUid)continue;
  for(const key of keys.split('|'))if(key)locks[key]='shared-exam';
 }
 for(const [id,packed] of Object.entries(day.teachingBusy||{})){
  if(isTeaching(booking)&&activity?.id===booking.teachingActivityId&&(id===activity.id||activity.allowedPeerIds?.includes(id)))continue;
  for(const key of claimKeys(packed))locks[key]='teaching';
 }
 return locks;
}
export function occupancyConflict(booking,day,busyKeys=[],releasedKeys=[],activity){
 return conflictMessage(occupancyBooking(booking,day),occupancyLocks(day,booking,activity),busyKeys,releasedKeys);
}
// Every claim is stored on the shared date document. A transaction retry sees
// other reservations, and releasing one claim cannot free the remaining claims.
export function changeOccupancy(day={},id,before,after,activity){
 let result={...day,bookings:{...day.bookings}};
 if(before){
  if(exclusiveKeys(before,day).some(key=>result.bookings[key]!==id))throw Error('Të dhënat e rezervimit nuk përputhen. Rifreskoni faqen.');
  if(sharedExam(before,day)){const claim=day.examRooms?.[examSessionKey(before)]?.bookings?.[id];if(typeof claim!=='string'||claim.split('|').sort().join('|')!==sharedKeys(before,day).join('|'))throw Error('Të dhënat e rezervimit nuk përputhen. Rifreskoni faqen.');}
  if(isTeaching(before)){const claim=day.teachingGroups?.[before.teachingActivityId]?.bookings?.[id];if(typeof claim!=='string'||claim.split('|').sort().join('|')!==teachingClaim(before).split('|').sort().join('|'))throw Error('Të dhënat e rezervimit nuk përputhen. Rifreskoni faqen.');}
  result=omitOccupancy(result,id);
 }
 if(after){
  const conflict=occupancyConflict(after,result,[],[],activity);if(conflict)throw Error(conflict);
  for(const key of exclusiveKeys(after,result))result.bookings[key]=id;
  if(isTeaching(after)){
   const key=after.teachingActivityId,bookings={...result.teachingGroups?.[key]?.bookings,[id]:teachingClaim(after)};
   result.teachingGroups={...result.teachingGroups,[key]:{bookings}};
   result.teachingBusy={...result.teachingBusy,[key]:claimIndex(bookings)};
  }
  if(sharedExam(after,result)){
   const key=examSessionKey(after),bookings={...result.examRooms?.[key]?.bookings,[id]:sharedKeys(after,result).join('|')};
   result.examRooms={...result.examRooms,[key]:{ownerUid:after.ownerUid,roomId:after.roomId,bookings}};
   result.examBusy={...result.examBusy,[key]:index(bookings)};
  }
 }
 return {...result,changedReservationId:id};
}
