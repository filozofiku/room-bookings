import {timestampMillis} from './teacher-delivery-status.js';
export function historyEntries(id,{booking,notices=[],requests=[],decisions=[],events=[]}={}){
 const entries=new Map(),names=new Map();
 const put=entry=>{const millis=timestampMillis(entry.at);if(!Number.isFinite(millis))return;const key=entry.kind+':'+millis+':'+(entry.requestId||id);entries.set(key,{...entries.get(key),...entry});};
 for(const n of notices){if(n.modifiedBy&&n.modifierName)names.set(n.modifiedBy,n.modifierName);if(n.cancelledBy&&n.cancellerName)names.set(n.cancelledBy,n.cancellerName);if(n.actorUid&&n.actorName)names.set(n.actorUid,n.actorName);}
 for(const d of decisions)if(d.decidedBy&&d.deciderName)names.set(d.decidedBy,d.deciderName);
 if(booking?.ownerUid&&booking.creatorName)names.set(booking.ownerUid,booking.creatorName);
 if(booking)put({kind:'created',at:booking.createdAt,actor:booking.creatorName,after:booking});
 for(const n of notices){
  const queue=n.queue||n.path?.split('/')[0],nid=n.path?.split('/').at(-1)||n.id;
  if(queue==='requestNotifications'&&(nid===id||decisions.some(d=>d.id===nid&&d.reservationId===id))){put({kind:'requested',requestId:nid,at:n.createdAt,actor:n.booking.creatorName,after:n.booking});if(n.withdrawnAt)put({kind:'withdrawn',requestId:nid,at:n.withdrawnAt,actor:n.booking.creatorName,after:n.booking});}
  if(queue==='modificationNotifications'&&n.reservationId===id)put({kind:'edited',at:n.createdAt,actor:n.modifierName,before:n.before,after:n.booking});
  if(queue==='cancellationNotifications'&&nid===id)put({kind:'cancelled',at:n.createdAt,actor:n.cancellerName,reason:n.reason,before:n.booking});
  if(queue==='teacherNotifications'&&n.source==='reservation'&&n.entityId===id){if((n.eventKind||n.kind)==='teacher-cancelled')put({kind:'cancelled',at:n.createdAt,actor:n.actorName,reason:n.reason,before:n.booking});if((n.eventKind||n.kind)==='teacher-moved')put({kind:'moved',at:n.createdAt,actor:n.actorName,before:n.before,after:n.booking,reason:n.reason});}
 }
 for(const r of requests)if(r.id===id||r.reservationId===id){put({kind:'requested',requestId:r.id,at:r.createdAt,actor:r.booking.creatorName,after:r.booking});if(r.withdrawnAt)put({kind:'withdrawn',requestId:r.id,at:r.withdrawnAt,actor:r.booking.creatorName,after:r.booking});}
 for(const d of decisions)if((d.reservationId||d.id)===id){put({kind:d.outcome==='approved'?'approved':'declined',requestId:d.id,at:d.createdAt,actor:d.deciderName,reason:d.reason,after:d.booking});if(d.outcome==='approved'&&!d.reservationId)put({kind:'created',at:d.createdAt,actor:d.deciderName,after:d.booking});}
 for(const e of events){const known=[...entries.values()].find(n=>n.kind===e.kind&&timestampMillis(n.at)===timestampMillis(e.occurredAt));put({...(known||{}),...(e.booking?(e.kind==='cancelled'?{before:e.booking}:{after:e.booking}):{}),kind:e.kind,at:e.occurredAt,actor:e.actorName||names.get(e.actorUid)||known?.actor,requestId:known?.requestId||(['requested','approved','declined'].includes(e.kind)?e.entityId:undefined)});}
 return [...entries.values()].sort((a,b)=>timestampMillis(a.at)-timestampMillis(b.at)||a.kind.localeCompare(b.kind));
}
export function changedFields(before,after){return before&&after?['title','titleEn','date','roomId','periodIds','teacherIds','groupIds','eventType','mode','onlineUrl','location','isPublic','description','descriptionEn','studentEmails','replacementDate','lessonType','courseType'].filter(key=>JSON.stringify(before[key]??'')!==JSON.stringify(after[key]??'')):[];}
