import {doc,serverTimestamp} from 'firebase/firestore';

// Resolve addresses from trusted teacher accounts in the mail worker.
export function notifyTeachers(tx,db,id,booking,actorUid,action,reason='',actorName=booking.creatorName){
  if(!booking.teacherIds?.length)return;
  tx.set(doc(db,'teacherNotifications',`${id}__${action}`),{
    kind:`teacher-${action}`,source:'reservation',entityId:id,booking,actorUid,actorName:actorName||'Mësimdhënës',
    reason,createdAt:serverTimestamp(),status:'pending'
  });
}

export function notifyTeacherModification(tx,db,id,before,booking,user){
  if(!before.teacherIds?.length&&!booking.teacherIds?.length)return;
  tx.set(doc(db,'teacherNotifications',`${id}__edit__${booking.revision}`),{
    kind:'teacher-modified',source:'reservation',entityId:id,before,booking,
    actorUid:user.uid,actorName:user.displayName||'Mësimdhënës',reason:'',
    createdAt:serverTimestamp(),status:'pending'
  });
}
