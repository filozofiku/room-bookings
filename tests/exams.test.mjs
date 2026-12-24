import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EXAM_GROUPS,EXAM_SESSION,examError,examRows} from '../public-schedule/exams.js';
import {slotKeys,conflictMessage} from '../src/booking-resources.js';
import {availabilityModel,bookingConflicts,bookingAlternatives} from '../src/booking-availability.js';
import {bookingRows} from '../public-schedule/booking-model.js';
const exam={title:'Sociologji',eventType:'Provim',date:'2027-01-15',groupIds:['eg_26','eg_27'],teacherIds:[],roomId:'r_one',mode:'physical',periodIds:['p01']};
test('exam cohorts match the 36 requested full-year groups',()=>{
 assert.equal(Object.keys(EXAM_GROUPS).length,36);
 assert.equal(new Set(Object.values(EXAM_GROUPS)).size,36);
 assert.equal(EXAM_GROUPS.eg_26,'Shkenca Politike-1BA');
 assert.equal(EXAM_GROUPS.eg_36,'Sociologji-2MA');
 assert.ok(Object.values(EXAM_GROUPS).every(name=>!name.includes('Grupi')&&!name.includes('Zgjedhore')));
});
test('exam window, participant selection and mode-specific rooms',()=>{
 assert.equal(examError(exam),'');
 for(const date of [EXAM_SESSION.startDate,EXAM_SESSION.endDate])assert.equal(examError({...exam,date}),'');
 for(const patch of [{date:'2027-01-14'},{date:'2027-02-16'},{groupIds:[]},{groupIds:['g_ordinary']},{mode:'physical',roomId:''},{mode:'online'},{mode:'submission'},{mode:'other'}])assert.ok(examError({...exam,...patch}));
 for(const mode of ['online','submission'])assert.equal(examError({...exam,mode,roomId:''}),'');
});
test('whole-day locks prevent different-time exams in any mode for any shared group',()=>{
 const locks=Object.fromEntries(slotKeys(exam).map(key=>[key,'first']));
 for(const mode of ['physical','online','submission']){
  const next={...exam,mode,roomId:mode==='physical'?'r_two':'',groupIds:['eg_27'],periodIds:['p02']};
  assert.match(conflictMessage(next,locks,[]),/tashmë një provim/);
  const model=availabilityModel({date:exam.date,day:{bookingAllowed:true},locks});
  assert.equal(bookingConflicts(next,model)[0].daily,true);
  assert.deepEqual(bookingAlternatives(next,model,[{id:'p01',start:'08:00',end:'08:15'},{id:'p02',start:'08:15',end:'08:30'}],[{id:'r_three'}]),{rooms:[],times:[]});
 }
 assert.equal(conflictMessage({...exam,groupIds:['eg_28'],roomId:'r_two'},locks,[]),'');
 const edited=availabilityModel({date:exam.date,day:{bookingAllowed:true},locks,editing:{id:'first',data:exam}});
 assert.equal(bookingConflicts(exam,edited).length,0);
 assert.ok(bookingConflicts(exam,availabilityModel({date:'2027-01-16',day:{bookingAllowed:true},locks,editing:{id:'first',data:exam}})).length);
 assert.ok(!slotKeys({...exam,eventType:'Panel'}).some(key=>key.endsWith('__exam_day')));
});
test('public exam schedule resolves cohort names and excludes ordinary reservations',()=>{
 const periods=[{id:'p01',start:'08:00',end:'08:15'}];
 const rows=bookingRows([{...exam,id:'exam'},{...exam,id:'other',eventType:'Panel'},{...exam,id:'outside',date:'2027-02-16'}],[{id:'r_one',name:'Salla 014'}],periods,{});
 assert.deepEqual(rows[0].groups,['Shkenca Politike-1BA','Shkenca Politike-2BA']);
 assert.deepEqual(examRows(rows).map(row=>row.id),['exam']);
 assert.equal(examRows(rows,{group:'eg_26',mode:'physical',search:'shkenca politike'}).length,1);
 assert.equal(examRows(rows,{group:'eg_28'}).length,0);
 assert.equal(examRows(rows,{mode:'online'}).length,0);
});
