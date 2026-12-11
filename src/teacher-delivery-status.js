// Derive presentation from private delivery records, without reading accounts or
// guessing addresses from teacher names. Old records remain unchanged.
export const OVERDUE_NOTIFICATION_MS=15*60*1000;
export const noticeQueue=notice=>notice.queue||notice.path?.split('/')[0];
export const isTeacherNotice=notice=>noticeQueue(notice)==='teacherNotifications';
export const noticeAnchor=notice=>'email-notice-'+notice.path.replace(/[^a-zA-Z0-9_-]/g,'-');
export function noticeEvent(notice){
 return notice.eventKind||(/^teacher-/.test(notice.kind||'')?notice.kind:'');
}
// Skipped, receipt-free teacher jobs are internal no-op records. Older workers
// did not persist their self-exclusion routes, so do not invent an email failure.
export function visibleEmailNotices(notices,{uid,teacherIds=[]}={}){
 return notices.filter(notice=>{
  if(!isTeacherNotice(notice))return true;
  if(notice.status==='sent'||notice.sentAt||notice.sentRecipients?.length||Object.keys(notice.recipientSentAt||{}).length)return true;
  const ids=[...new Set([...(notice.booking?.teacherIds||[]),...(notice.before?.teacherIds||[])])];
  const routes=Object.values(notice.teacherRecipients||{});
  const external=routes.some(route=>route.emails?.length||route.ownerEmails?.length||route.missing);
  if(notice.status==='skipped'&&!external)return false;
  if(ids.length&&ids.every(id=>notice.teacherRecipients?.[id]?.self===true)&&!external)return false;
  // The signed-in actor's already-loaded trusted profile can identify their own
  // pending self-only job without a private-directory lookup or name matching.
  if(['pending','retrying','sending'].includes(notice.status)&&uid&&notice.actorUid===uid&&ids.length&&ids.every(id=>teacherIds.includes(id))&&!external)return false;
  return true;
 });
}
export function reservationNotices(notices,id){
 return notices.filter(notice=>isTeacherNotice(notice)?notice.source==='reservation'&&notice.entityId===id:
  notice.reservationId===id||notice.path?.split('/').at(-1)===id);
}
export function timestampMillis(value){
 if(typeof value?.toMillis==='function')return value.toMillis();
 if(value instanceof Date)return value.getTime();
 if(typeof value?.seconds==='number')return value.seconds*1000;
 return typeof value==='string'?Date.parse(value):NaN;
}
export function teacherDeliveryRows(notice,notices=[]){
 const ids=[...new Set([...(notice.booking?.teacherIds||[]),...(notice.before?.teacherIds||[])])];
 const receipts=new Set([...(notice.sentRecipients||[]),...Object.keys(notice.recipientSentAt||{})]);
 const event=noticeEvent(notice);
 const ownerQueue=event==='teacher-modified'?'modificationNotifications':'cancellationNotifications';
 const ownerNotice=notices.find(n=>noticeQueue(n)===ownerQueue&&
  (event==='teacher-modified'?n.reservationId===notice.entityId&&n.booking?.revision===notice.booking?.revision:n.path?.split('/').at(-1)===notice.entityId));
 const rows=[];
 for(const teacherId of ids){
  // A single teacher and explicit recipient receipts are unambiguous even in
  // historical records. Multiple teachers require the worker's stored mapping.
  const route=notice.teacherRecipients?.[teacherId]||(!notice.teacherRecipients&&ids.length===1&&receipts.size?{emails:[...receipts]}:null);
  const base={teacherId};
  if(!route){rows.push({...base,email:'',status:['pending','retrying','sending','skipped'].includes(notice.status)?notice.status:'unverified',reason:'unresolved'});continue;}
  for(const email of route.emails||[]){
   const sent=receipts.has(email);
   rows.push({...base,email,status:sent?'sent':notice.status==='sent'?'unverified':notice.status,
    sentAt:sent?notice.recipientSentAt?.[email]||notice.sentAt:null,reason:''});
  }
  if(route.ownerEmails?.length){
   rows.push({...base,email:ownerNotice?.recipientEmail||'',status:ownerNotice?.status||'unverified',sentAt:ownerNotice?.sentAt,reason:'owner'});
  }
  if(route.self)rows.push({...base,email:'',status:'skipped',reason:'self'});
  if(route.missing)rows.push({...base,email:'',status:['pending','retrying','sending','skipped'].includes(notice.status)?notice.status:'failed',reason:'missing'});
  if(!route.emails?.length&&!route.ownerEmails?.length&&!route.self&&!route.missing)rows.push({...base,email:'',status:'unverified',reason:'unresolved'});
 }
 return rows;
}
export function teacherNotificationAlerts(notices,now=Date.now()){
 return visibleEmailNotices(notices).filter(isTeacherNotice).flatMap(notice=>{
  if(notice.status==='failed')return [{notice,type:'failed'}];
  const started=timestampMillis(notice.retryRequestedAt||notice.createdAt);
  return ['pending','retrying','sending'].includes(notice.status)&&Number.isFinite(started)&&now-started>=OVERDUE_NOTIFICATION_MS?[{notice,type:'overdue'}]:[];
 }).sort((a,b)=>(a.type==='failed'?0:1)-(b.type==='failed'?0:1)||timestampMillis(a.notice.createdAt)-timestampMillis(b.notice.createdAt));
}
