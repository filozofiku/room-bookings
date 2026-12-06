import {test} from 'node:test';import assert from 'node:assert/strict';
import {readSavedSchedules,saveSchedules,preferredView,rememberView,isSavedActivity} from '../public-schedule/schedule-preferences.js';
import {readDraft,writeDraft,clearDraft,DRAFT_FIELDS} from '../src/booking-drafts.js';
import {summarizeReport} from '../src/reporting-model.js';
const storage=()=>{const map=new Map();return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)}};
test('favourites and view choices persist without sharing a calendar with lookalike names',()=>{
 const store=storage(),saved=[{kind:'teachers',name:'Teacher A'},{kind:'subgroups',name:'Group 1 Automatic Subgroup'}];
 assert(saveSchedules(saved,store));assert.deepEqual(readSavedSchedules(store),saved);
 assert(isSavedActivity({p:'Teacher B · Teacher A'},saved));assert(isSavedActivity({g:'Group 1'},saved));
 assert(!isSavedActivity({p:'Teacher AB',g:'Group 10'},saved));assert(!isSavedActivity({r:'Room 1'},[{kind:'rooms',name:'Room 1'}]));
 assert.equal(preferredView(true,store),'list');rememberView('week',store);assert.equal(preferredView(true,store),'week');
 assert.equal(preferredView(false,storage()),'week');
});
test('drafts are scoped to each account, expire, and recover safely from storage errors',()=>{
 const store=storage(),draft={values:{fields:{title:'Unfinished'},groups:['g1'],teachers:['t1']},edit:{id:'booking',revision:2}};
 assert(writeDraft('alice',draft,store,1000));assert.equal(readDraft('bob',store,1001),null);assert.deepEqual(readDraft('alice',store,1001).edit,draft.edit);
 assert(!DRAFT_FIELDS.includes('student-emails'));assert.equal(readDraft('alice',store,1000+8*24*60*60*1000),null);
 writeDraft('bob',draft,store);clearDraft('bob',store);assert.equal(readDraft('bob',store),null);
 const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')},removeItem(){throw Error('blocked')}};
 assert.equal(writeDraft('alice',draft,blocked),false);assert.equal(readDraft('alice',blocked),null);assert.deepEqual(readSavedSchedules(blocked),[]);assert.equal(preferredView(true,blocked),'list');
});
test('withdrawn requests stop counting as pending on their actual withdrawal date',()=>{
 const data={reservationRequests:[{id:'request',title:'Panel',ownerUid:'staff',date:'2026-12-08',createdAt:new Date('2026-11-01T10:00Z'),withdrawnAt:new Date('2026-11-03T10:00Z')}],requestNotifications:[]};
 assert.equal(summarizeReport(data,{start:'2026-11-01',end:'2026-11-02'}).requests.pending,1);
 const report=summarizeReport(data,{start:'2026-11-01',end:'2026-11-30'});assert.equal(report.requests.pending,0);assert.equal(report.requests.declined,0);assert.equal(report.requests.submitted,1);
});

test('personal Today includes whole-year classes through the saved subgroup timetable',()=>{
 const lesson={d:0,s:0,e:2,t:'Shared course',r:'Room 1',g:'Whole year'};
 const saved=[{kind:'subgroups',name:'Group 1 Automatic Subgroup'}];
 const entities={subgroups:[{n:saved[0].name,e:[lesson]}]};
 assert(isSavedActivity(lesson,saved,entities));assert(!isSavedActivity({...lesson,t:'Other course'},saved,entities));
});
