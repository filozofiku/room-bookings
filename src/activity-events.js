import {doc,serverTimestamp} from 'firebase/firestore';
import {recordReservationChange} from './schedule-change-events.js';

export function activityEventId(kind,id,revision=0) {
  const suffix={created:'created',edited:`edit__${revision}`,cancelled:'cancelled',requested:'requested',approved:'approved',declined:'declined'}[kind];
  if(!suffix)throw Error('Unknown activity kind');
  return `${id}__${suffix}`;
}

// Commit with the business operation, never after it: retries use the same ID.
export function recordActivity(tx,db,kind,id,booking,user,{method='',requestedAt=null,before=null}={}) {
  recordReservationChange(tx,db,id,kind,booking,before);
  const revision=booking.revision||0;
  tx.set(doc(db,'activityEvents',activityEventId(kind,id,revision)),{
    kind,entityId:id,ownerUid:booking.ownerUid||user.uid,actorUid:user.uid,actorName:user.displayName||'Mësimdhënës',
    occurredAt:serverTimestamp(),activityDate:booking.date,title:booking.title,
    revision,method,requestedAt,source:'app',booking
  });
}
