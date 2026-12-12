import {doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {BookingError} from './booking-ui.js';
export async function linkRequests(db,first,second,user){
 if(first===second||![first,second].every(id=>/^[A-Za-z0-9_-]{1,150}$/.test(id)))throw new BookingError('Zgjidhni dy kërkesa të ndryshme.');
 const [firstId,secondId]=[first,second].sort(),ref=doc(db,'requestLinks',firstId+'__'+secondId);
 return runTransaction(db,async tx=>{
  const [a,b,existing]=await Promise.all([tx.get(doc(db,'requestNotifications',firstId)),tx.get(doc(db,'requestNotifications',secondId)),tx.get(ref)]);
  if(existing.exists())return;
  if(!a.exists()||!b.exists()||a.data().booking.ownerUid!==b.data().booking.ownerUid)throw new BookingError('Mund të lidhni vetëm kërkesat e të njëjtit kërkues.');
  tx.set(ref,{firstId,secondId,ownerUid:a.data().booking.ownerUid,createdBy:user.uid,createdAt:serverTimestamp()});
 });
}
export async function unlinkRequests(db,id){return runTransaction(db,async tx=>{const ref=doc(db,'requestLinks',id);if((await tx.get(ref)).exists())tx.delete(ref);});}
