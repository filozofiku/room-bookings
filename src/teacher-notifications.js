import {doc,serverTimestamp} from 'firebase/firestore';

// Resolve addresses from trusted teacher accounts in the mail worker.
export function notifyTeachers(tx,db,id,booking,actorUid,action,reason='',actorName=booking.creatorName){
  if(!booking.teacherIds?.length)return;
  tx.set(doc(db,'teacherNotifications',`${id}__${action}`),{
    kind:`teacher-${action}`,source:'reservation',entityId:id,booking,actorUid,actorName:actorName||'Mësimdhënës',
    reason,createdAt:serverTimestamp(),status:'pending'
  });
}
