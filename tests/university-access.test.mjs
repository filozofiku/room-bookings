import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isUniversityEmail,isScheduleAccount} from '../public-schedule/access-policy.js';
import {teachingActive} from '../public-schedule/semester.js';
import {combinedAgenda} from '../public-schedule/personal-agenda.js';

test('verified university visitors have reading access; approved users retain access',()=>{
 for(const email of ['name@uni-pr.edu','Name@student.uni-pr.edu']){
  assert(isUniversityEmail(email));assert(isScheduleAccount({email,emailVerified:true}));assert(!isScheduleAccount({email,emailVerified:false}));
 }
 for(const email of ['name@uni-pr.edu.evil','name@other.uni-pr.edu','name@gmail.com','@uni-pr.edu',' name@uni-pr.edu','name..test@uni-pr.edu','name@uni-pr.edu\n'])assert(!isUniversityEmail(email));
 assert(!isScheduleAccount(null));
 assert(isScheduleAccount({profile:{active:true,role:'teacher'}}));
 assert(isScheduleAccount({profile:{active:true,role:'admin',canCancelAll:true}}));
 assert(!isScheduleAccount({profile:{active:false,role:'teacher'}}));
});

test('regular teaching stops on 31 December, including absent or stale calendar data',()=>{
 assert(teachingActive('2026-12-31'));
 assert(!teachingActive('2026-12-25'));
 assert(!teachingActive('2026-12-24',{fetActive:false}));
 for(const date of ['2027-01-01','2027-01-04','2026-09-14',undefined]){
  assert(!teachingActive(date));assert(!teachingActive(date,{fetActive:true}));
 }
 const lesson={d:0,s:0,e:1,t:'Course',r:'Room',p:'Teacher'};
 const data={days:['E hënë'],times:['09:00','09:15'],rooms:[{n:'Room',e:[lesson]}]};
 const saved=[{kind:'rooms',name:'Room'}];
 assert.equal(combinedAgenda(saved,data,{dates:['2026-12-28']}).length,1);
 for(const ready of [false,true])for(const days of [{},{'2027-01-04':{fetActive:true}}]){
  assert.equal(combinedAgenda(saved,data,{dates:['2027-01-04'],days,ready}).length,0);
 }
 const rows=[{id:'booked',date:'2027-01-04',title:'Dated event',room:'Room',rooms:['Room'],slots:[{start:'09:00',end:'09:15'}]}];
 assert.equal(combinedAgenda(saved,data,{dates:['2027-01-04'],rows,ready:true}).filter(e=>e.booking).length,1);
});
