import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliverCancellation} from '../mailer/cancellation-email.js';
import {teacherEmail} from '../mailer/teacher-notification.js';
const periods=[{id:'p1',start:'09:00',end:'09:15'}];
function fixture(patch={}){
 let data={kind:'teacher-cancelled',source:'regular',entityId:'class-1',booking:{title:'Course',date:'2026-12-07',roomId:'r1',periodIds:['p1'],teacherIds:['t1'],ownerUid:'manager'},actorUid:'manager',actorName:'Arta Manager',reason:'Conference',status:'pending',...patch};
 const records=new Map([['users/manager',{email:'manager@uni-pr.edu',teacherIds:['tm']}],['users/teacher',{role:'teacher',teacherIds:['t1'],email:'teacher@uni-pr.edu'}],['rooms/r1',{name:'Room 1'}],['publicBookings/booking-1',{}],['calendarDays/2026-12-07',{cancelledClasses:{'class-1':{notificationId:'notice-1'}}}]]);
 const sent=[],ref={id:'notice-1'};
 const db={
  runTransaction:async callback=>callback({get:async()=>({exists:true,data:()=>data}),update:(r,patch)=>{data={...data,...patch};}}),
  doc:path=>({get:async()=>({data:()=>records.get(path)})}),
  collection:path=>({
   get:async()=>({docs:path==='rooms'?[...records].filter(([key])=>key.startsWith('rooms/')).map(([key,value])=>({id:key.split('/')[1],data:()=>value})):periods.map(p=>({id:p.id,data:()=>p}))}),
   where:(field,op,id)=>({get:async()=>({docs:[...records].filter(([path,v])=>path.startsWith('users/')&&v.teacherIds?.includes(id)).map(([path,v])=>({id:path.split('/')[1],data:()=>v}))})})
  })
 };
 const deps={db,auth:{getUser:async()=>{throw Error('Teacher notices must resolve linked accounts');}},send:async mail=>sent.push(mail),now:()=>1000,timestamp:v=>({toMillis:()=>v}),token:'lease'};
 return {records,sent,deps,run:()=>deliverCancellation(ref,deps),data:()=>data,retry:()=>{data={...data,status:'pending'};}};
}
test('regular cancellations identify actor and teacher, retain reason, and send once',async()=>{
 const f=fixture();await f.run();await f.run();assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,'teacher@uni-pr.edu');assert.match(f.sent[0].text,/anuluar nga Arta Manager/);assert.match(f.sent[0].text,/Conference/);assert.match(f.sent[0].text,/7 dhjetor 2026/);assert.match(f.sent[0].text,/09:00–09:15/);assert.equal(f.data().status,'sent');
});
test('creation names the original reserver and excludes their own selected identity',async()=>{
 const f=fixture({kind:'teacher-created',source:'reservation',entityId:'booking-1'});f.data().booking.teacherIds=['t1','tm'];await f.run();assert.equal(f.sent.length,1);assert.match(f.sent[0].text,/Arta Manager ka bërë një rezervim/);assert.doesNotMatch(f.sent[0].text,/anuluar/);
});
test('restored classes and deleted reservations suppress obsolete pending notices',async()=>{
 for(const patch of [{},{kind:'teacher-created',source:'reservation',entityId:'missing'}]){const f=fixture(patch);f.records.set('calendarDays/2026-12-07',{cancelledClasses:{}});await f.run();assert.equal(f.sent.length,0);assert.equal(f.data().status,'skipped');}
});
test('owner cancellations cover the teacher owner without duplicate mail',async()=>{
 const f=fixture({source:'reservation',entityId:'booking-1'});f.data().booking.ownerUid='teacher';await f.run();assert.equal(f.sent.length,0);assert.equal(f.data().status,'skipped');
});
test('multiple linked resources deduplicate addresses; partial retries retain receipts',async()=>{
 const f=fixture();f.records.set('users/second',{role:'teacher',teacherIds:['t1','t2'],email:'second@uni-pr.edu'});f.data().booking.teacherIds=['t1','t2'];
 f.deps.send=async mail=>{if(mail.to.startsWith('second'))throw Error('temporary');f.sent.push(mail);};
 await assert.rejects(f.run(),/retry/);assert.deepEqual(f.data().sentRecipients,['teacher@uni-pr.edu']);f.deps.send=async mail=>f.sent.push(mail);await f.run();assert.equal(f.sent.length,2);assert.equal(f.data().status,'sent');
});
test('unmapped teachers produce a visible delivery failure, not a guessed address',async()=>{
 const f=fixture();f.records.delete('users/teacher');await f.run();await f.run();assert.equal(f.data().attempts,1);assert.equal(f.sent.length,0);assert.equal(f.data().status,'failed');assert.equal(f.data().lastErrorCode,'missing-teacher-recipient');
});
test('explicit retry after repairing a teacher mapping preserves partial-delivery receipts',async()=>{
 const f=fixture();f.data().booking.teacherIds=['t1','t2'];
 await f.run();assert.equal(f.sent.length,1);assert.equal(f.data().status,'failed');assert.equal(f.data().attempts,1);
 await f.run();assert.equal(f.sent.length,1);assert.equal(f.data().attempts,1);
 f.records.set('users/repaired',{role:'teacher',teacherIds:['t2'],email:'repaired@uni-pr.edu'});
 f.retry();await f.run();assert.equal(f.data().status,'sent');assert.equal(f.sent.length,2);
 assert.deepEqual(f.sent.map(mail=>mail.to),['teacher@uni-pr.edu','repaired@uni-pr.edu']);
});
test('templates reject missing periods and omit absent rooms',()=>{
 const work=fixture().data();assert.throws(()=>teacherEmail(work,'Manager',[],''),/missing-periods/);assert.doesNotMatch(teacherEmail({...work,booking:{...work.booking,roomId:''}},'Manager',periods,'').text,/Salla:/);
});

function modificationFixture(){
 const f=fixture({kind:'teacher-modified',source:'reservation',entityId:'booking-1',actorName:'Jon Konjufca'});
 const booking={...f.data().booking,ownerUid:'manager',roomId:'r108',revision:1};
 f.data().before={...booking,roomId:'r02',revision:0};f.data().booking=booking;
 f.records.set('rooms/r02',{name:'Salla 02'});f.records.set('rooms/r108',{name:'Salla 108'});
 f.records.set('resourceCatalog/current',{teachers:{t1:'Zamira Hyseni'}});f.records.set('publicBookings/booking-1',booking);return f;
}
test('creator room changes notify the selected teacher with both rooms and modifier name',async()=>{
 const f=modificationFixture();await f.run();await f.run();assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,'teacher@uni-pr.edu');assert.match(f.sent[0].text,/ndryshuar nga Jon Konjufca/);assert.match(f.sent[0].text,/Më parë: Salla 02/);assert.match(f.sent[0].text,/Tani: Salla 108/);assert.equal(f.data().status,'sent');
});
test('teacher edits include removed teachers and suppress superseded or cancelled changes',async()=>{
 const removed=modificationFixture();removed.data().booking.teacherIds=[];await removed.run();assert.equal(removed.sent.length,1);
 for(const current of [undefined,{revision:2}]){const f=modificationFixture();if(current)f.records.set('publicBookings/booking-1',current);else f.records.delete('publicBookings/booking-1');await f.run();assert.equal(f.sent.length,0);assert.equal(f.data().status,'skipped');}
});
test('a selected teacher who already receives the owner modification email gets one copy',async()=>{
 const f=modificationFixture();f.data().booking.ownerUid='teacher';await f.run();assert.equal(f.sent.length,0);assert.equal(f.data().status,'skipped');
});

test('per-teacher routes record exact addresses, self exclusions and missing mappings without extra writes',async()=>{
 const f=fixture({kind:'teacher-created',source:'reservation',entityId:'booking-1'});
 f.data().booking.teacherIds=['t1','tm','missing'];await f.run();
 assert.deepEqual(f.data().teacherRecipients.t1.emails,['teacher@uni-pr.edu']);assert.equal(f.data().teacherRecipients.tm.self,true);
 assert.equal(f.data().teacherRecipients.missing.missing,true);assert.equal(f.data().recipientSentAt['teacher@uni-pr.edu'].toMillis(),1000);
 assert.equal(f.data().status,'failed');assert.equal(f.sent.length,1);
});
test('a failed send keeps resolved destinations, and retries keep the addresses already sent',async()=>{
 const f=fixture();f.records.set('users/second',{role:'teacher',teacherIds:['t2'],email:'second@uni-pr.edu'});f.data().booking.teacherIds=['t1','t2'];
 f.deps.send=async mail=>{if(mail.to==='second@uni-pr.edu')throw Error('temporary');f.sent.push(mail);};
 await assert.rejects(f.run(),/retry/);assert.deepEqual(f.data().teacherRecipients.t2.emails,['second@uni-pr.edu']);
 f.records.set('users/teacher',{role:'teacher',teacherIds:['t1'],email:'new@uni-pr.edu'});f.deps.send=async mail=>f.sent.push(mail);await f.run();
 assert.deepEqual(f.data().teacherRecipients.t1.emails,['teacher@uni-pr.edu','new@uni-pr.edu']);assert.equal(f.sent.filter(m=>m.to==='teacher@uni-pr.edu').length,1);
});
test('owner coverage is recorded separately and never sends a duplicate teacher email',async()=>{
 const f=fixture({source:'reservation',entityId:'booking-1'});f.data().booking.ownerUid='teacher';await f.run();
 assert.deepEqual(f.data().teacherRecipients.t1.ownerEmails,['teacher@uni-pr.edu']);assert.deepEqual(f.data().teacherRecipients.t1.emails,[]);assert.equal(f.sent.length,0);
});

function movementFixture(){
 const f=fixture({kind:'teacher-moved',source:'reservation',entityId:'booking-1'});
 f.data().before={title:'Course',date:'2026-12-07',roomId:'r1',roomName:'Room 1',periodIds:['p1'],teacherIds:['t1']};
 f.data().booking={...f.data().booking,date:'2026-12-08',roomId:'r2',teacherIds:['tm','t1'],classMove:{original:f.data().before,reason:'Room repair'}};
 f.data().reason='Room repair';f.records.set('rooms/r2',{name:'Room 2'});return f;
}
test('a confirmed move produces one old-to-new notification, skips the mover and records delivery version 3',async()=>{
 const f=movementFixture();await f.run();await f.run();assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,'teacher@uni-pr.edu');assert.equal(f.data().deliveryVersion,3);
 for(const value of ['zhvendosur nga Arta Manager','Më parë: 7 dhjetor 2026','Tani: 8 dhjetor 2026','Room 1','Room 2','Room repair','R-booking-1'])assert(f.sent[0].text.includes(value),value);
 assert.equal(f.data().teacherRecipients.tm.self,true);assert.equal(f.data().status,'sent');
});
test('moving your own class needs no teacher email, and superseded moves are not sent',async()=>{
 const self=movementFixture();self.data().booking.teacherIds=['tm'];await self.run();assert.equal(self.sent.length,0);assert.equal(self.data().status,'skipped');
 const stale=movementFixture();stale.records.set('publicBookings/booking-1',{revision:1});await stale.run();assert.equal(stale.sent.length,0);assert.equal(stale.data().status,'skipped');
});
