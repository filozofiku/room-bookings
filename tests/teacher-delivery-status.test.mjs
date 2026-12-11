import {test} from 'node:test';
import assert from 'node:assert/strict';
import {visibleEmailNotices,teacherDeliveryRows,reservationNotices,teacherNotificationAlerts,OVERDUE_NOTIFICATION_MS} from '../src/teacher-delivery-status.js';
const notice=(patch={})=>({path:'teacherNotifications/event__created',source:'reservation',entityId:'event',kind:'Njoftim për mësimdhënësit',eventKind:'teacher-created',status:'pending',booking:{teacherIds:['t1','t2']},createdAt:{seconds:1000},...patch});
test('reservation linkage includes teacher create/edit/cancel records but never a regular class with the same ID',()=>{
 const rows=[notice(),notice({path:'teacherNotifications/event__edit__1'}),notice({path:'teacherNotifications/event__cancelled'}),notice({source:'regular'}),notice({entityId:'other'}),{path:'modificationNotifications/event__1',reservationId:'event'},{path:'cancellationNotifications/event'},{path:'requestNotifications/other'}];
 assert.equal(reservationNotices(rows,'event').length,5);
});
test('partial success remains sent per recipient despite a failed overall job',()=>{
 const n=notice({status:'failed',teacherRecipients:{t1:{emails:['one@uni-pr.edu']},t2:{emails:[],missing:true}},sentRecipients:['one@uni-pr.edu'],recipientSentAt:{'one@uni-pr.edu':{seconds:1001}}});
 const rows=teacherDeliveryRows(n);assert.equal(rows[0].status,'sent');assert.equal(rows[0].email,'one@uni-pr.edu');assert.equal(rows[0].sentAt.seconds,1001);assert.equal(rows[1].reason,'missing');assert.equal(rows[1].status,'failed');
});
test('self exclusions, shared addresses and owner notices remain distinct from actual sends',()=>{
 const n=notice({eventKind:'teacher-cancelled',status:'skipped',teacherRecipients:{t1:{emails:[],self:true},t2:{emails:[],ownerEmails:['owner@uni-pr.edu']}}});
 const owner={path:'cancellationNotifications/event',status:'sent',recipientEmail:'actual@uni-pr.edu',sentAt:{seconds:1001}};
 const rows=teacherDeliveryRows(n,[owner]);assert.equal(rows[0].status,'skipped');assert.equal(rows[0].reason,'self');assert.equal(rows[1].status,'sent');assert.equal(rows[1].email,'actual@uni-pr.edu');
 assert.equal(teacherDeliveryRows(n,[])[1].status,'unverified');assert.equal(teacherDeliveryRows(n,[])[1].email,'');
 const shared=notice({teacherRecipients:{t1:{emails:['shared@uni-pr.edu']},t2:{emails:['shared@uni-pr.edu']}},sentRecipients:['shared@uni-pr.edu']});
 assert(teacherDeliveryRows(shared).every(r=>r.status==='sent'));
});
test('edited owner notices match the exact revision, including removed teachers',()=>{
 const n=notice({eventKind:'teacher-modified',booking:{teacherIds:['t1'],revision:2},before:{teacherIds:['t2']},teacherRecipients:{t1:{emails:[],self:true},t2:{ownerEmails:['owner@uni-pr.edu']}}});
 const owner=revision=>({path:'modificationNotifications/event__'+revision,reservationId:'event',booking:{revision},status:'sent',recipientEmail:'owner@uni-pr.edu'});
 assert.equal(teacherDeliveryRows(n,[owner(1)])[1].status,'unverified');assert.equal(teacherDeliveryRows(n,[owner(2)])[1].status,'sent');
});
test('historical recipients are associated only when there is one selected teacher',()=>{
 const n=notice({status:'sent',sentRecipients:['one@uni-pr.edu'],sentAt:{seconds:1001}});
 assert(teacherDeliveryRows(n).every(r=>r.status==='unverified'&&r.email===''));
 assert.equal(teacherDeliveryRows({...n,booking:{teacherIds:['t1']}})[0].email,'one@uni-pr.edu');
 const noReceipt=notice({status:'sent',teacherRecipients:{t1:{emails:['unconfirmed@uni-pr.edu']}}});
 assert.equal(teacherDeliveryRows(noReceipt)[0].status,'unverified');
});
test('alerts include failed teacher notices and waiting notices older than 15 minutes, excluding retries within their grace period',()=>{
 const now=10000000,old={seconds:(now-OVERDUE_NOTIFICATION_MS)/1000};
 const rows=[notice({status:'failed'}),notice({createdAt:old}),notice({status:'sending',createdAt:old}),notice({status:'retrying',createdAt:old,retryRequestedAt:{seconds:now/1000}}),notice({status:'sent',createdAt:old}),notice({status:'skipped',createdAt:old}),{path:'studentNotifications/old',status:'failed'},notice({createdAt:undefined})];
 const alerts=teacherNotificationAlerts(rows,now);assert.equal(alerts.length,3);assert.equal(alerts[0].type,'failed');assert.equal(alerts.filter(r=>r.type==='overdue').length,2);
 assert.equal(teacherNotificationAlerts([notice({createdAt:old})],now-1).length,0);
});

test('self-only skipped records are hidden with and without worker recipient metadata',()=>{
 for(const eventKind of ['teacher-created','teacher-modified','teacher-cancelled']){
  const historical=notice({eventKind,status:'skipped',booking:{teacherIds:['self']}});
  const tracked=notice({eventKind,status:'skipped',booking:{teacherIds:['self']},teacherRecipients:{self:{self:true,emails:[],ownerEmails:[]}}});
  assert.deepEqual(visibleEmailNotices([historical,tracked]),[]);
 }
});
test('pending self actions use the trusted actor identity, never the display name, and edits include removed teachers',()=>{
 const n=notice({actorUid:'actor',booking:{teacherIds:['self']}}),context={uid:'actor',teacherIds:['self']};
 assert.deepEqual(visibleEmailNotices([n],context),[]);
 assert.equal(visibleEmailNotices([n],{uid:'different',teacherIds:['self']}).length,1);
 assert.equal(visibleEmailNotices([{...n,booking:{teacherIds:['other']}}],context).length,1);
 assert.equal(visibleEmailNotices([{...n,eventKind:'teacher-modified',before:{teacherIds:['other']}}],context).length,1);
 assert.equal(visibleEmailNotices([{...n,booking:{teacherIds:['self','other']}}],context).length,1);
});
test('actual sends, partial receipts, failed delegated mail and creator-email coverage stay visible',()=>{
 const values=[notice({status:'sent'}),notice({status:'skipped',sentRecipients:['one@uni-pr.edu']}),notice({status:'skipped',recipientSentAt:{'one@uni-pr.edu':{seconds:1}}}),notice({status:'failed',teacherRecipients:{t1:{missing:true}}}),notice({status:'skipped',teacherRecipients:{t1:{ownerEmails:['owner@uni-pr.edu']}}}),{path:'studentNotifications/self',status:'skipped'}];
 assert.equal(visibleEmailNotices(values).length,values.length);
 const self=notice({status:'failed',booking:{teacherIds:['self']},teacherRecipients:{self:{self:true}}});
 assert.equal(teacherNotificationAlerts([self,...values]).filter(a=>a.type==='failed').length,1);
});
