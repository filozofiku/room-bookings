import {test} from 'node:test';import assert from 'node:assert/strict';
import {requestReference,reservationReference,referenceId,requestLink} from '../src/booking-reference.js';
import {approvalGroups} from '../src/approval-model.js';import {historyEntries,changedFields} from '../src/reservation-history.js';
const booking={title:'Same title',date:'2026-12-14',periodIds:['p01','p02'],roomId:'r1',teacherIds:['t1'],ownerUid:'owner',creatorName:'Owner',createdAt:{seconds:100}};
test('references remain unique, case-preserving and consistent with deep links',()=>{assert.equal(requestReference('Ab_01'),'K-Ab_01');assert.equal(reservationReference('Ab_01'),'R-Ab_01');assert.equal(referenceId('K-Ab_01'),'Ab_01');assert.equal(requestReference('../private'),'');assert.equal(referenceId('K-../private'),null);assert.equal(new URL(requestLink('Ab_01')).searchParams.get('request'),'Ab_01');});
test('identical titles never merge requests unless explicitly linked, and linked approvals stay separate',()=>{
 const requests=[{id:'morning',booking,createdAt:{seconds:1}},{id:'afternoon',booking:{...booking,periodIds:['p03','p04']},createdAt:{seconds:2}}];
 assert.equal(approvalGroups(requests,[],[],{today:'2026-12-12'}).length,2);
 const groups=approvalGroups([requests[1]],[{...requests[0],outcome:'approved'}],[{id:'link',firstId:'morning',secondId:'afternoon'}],{today:'2026-12-12'});
 assert.equal(groups.length,1);assert.equal(groups[0].rows.find(r=>r.id==='morning').state,'approved');assert.equal(groups[0].rows.find(r=>r.id==='afternoon').state,'pending');assert.equal(groups[0].urgent,true);
});
test('inbox sort, reference search, withdrawn requests and connected groups use existing snapshots',()=>{
 const requests=[{id:'late',booking:{...booking,date:'2026-12-20'},createdAt:{seconds:1}},{id:'early',booking,createdAt:{seconds:2}},{id:'withdrawn',booking,withdrawnAt:{seconds:3},createdAt:{seconds:1}}];
 assert.equal(approvalGroups(requests,[],[],{today:'2026-12-12'})[0].rows[0].id,'early');assert.equal(approvalGroups(requests,[],[],{sort:'waiting',today:'2026-12-12'})[0].rows[0].id,'late');assert.equal(approvalGroups(requests,[],[],{search:'K-early',today:'2026-12-12'}).length,1);
});
test('history separates the requested schedule, approval and later changes with the correct actors',()=>{
 const decision={id:'event',outcome:'approved',booking,deciderName:'Approver',decidedBy:'manager',createdAt:{seconds:200}};
 const entries=historyEntries('event',{booking:{...booking,createdAt:{seconds:200},periodIds:['p01','p02'],revision:1},decisions:[decision],notices:[{queue:'requestNotifications',path:'requestNotifications/event',booking,createdAt:{seconds:100}},{queue:'modificationNotifications',reservationId:'event',modifierName:'Editor',before:booking,booking:{...booking,roomId:'r2'},createdAt:{seconds:300}}],events:[{kind:'created',entityId:'event',actorUid:'manager',occurredAt:{seconds:200}}]});
 assert.equal(entries.find(e=>e.kind==='created').actor,'Approver');assert.equal(entries.find(e=>e.kind==='requested').after.periodIds.at(-1),'p02');assert.equal(entries.find(e=>e.kind==='edited').actor,'Editor');assert.deepEqual(changedFields(entries.at(-1).before,entries.at(-1).after),['roomId']);
});

test('immutable snapshots preserve the original schedule after edits and self-cancellation without email records',()=>{
 const updated={...booking,roomId:'r2'};
 const entries=historyEntries('event',{events:[{kind:'created',booking,occurredAt:{seconds:100},actorName:'Owner'},{kind:'cancelled',booking:updated,occurredAt:{seconds:200},actorName:'Owner'}]});
 assert.equal(entries[0].after.roomId,'r1');assert.equal(entries[1].before.roomId,'r2');assert.equal(entries[1].actor,'Owner');
});
