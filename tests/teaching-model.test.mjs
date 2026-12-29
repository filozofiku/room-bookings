import {test} from 'node:test';import assert from 'node:assert/strict';
import {teachingCohorts,cohortName,canScheduleDepartment,validateElectivePair,changeTeachingUsage,usageOverlaps,teachingFetKeys,weeklyTeachingClaims} from '../src/teaching-model.js';
import {changeOccupancy,occupancyConflict,exclusiveKeys} from '../src/booking-occupancy.js';
const a={eventType:'Mësim',teachingActivityId:'A',groupIds:['g1','g2'],teacherIds:['t1'],roomId:'r1',periodIds:['p1','p2'],date:'2026-11-16'};
const definition={id:'A',allowedPeerIds:['B'],allowedWeeklyPeerIds:['class-B']};
test('teaching selections aggregate FET subgroups into whole-year department cohorts',()=>{
 assert.equal(cohortName('Histori-2BA-Zgjedhore 1 Automatic Subgroup'),'Histori-2BA');assert.equal(cohortName('Psikologji-2.1BA Automatic Subgroup'),'Psikologji-2BA');
 const result=teachingCohorts({groupNames:{g1:'Histori-2BA-Zgjedhore 1 Automatic Subgroup',g2:'Histori-2BA-Zgjedhore 2 Automatic Subgroup',g3:'Psikologji-1BA-Grupi 1 Automatic Subgroup'}});
 assert.deepEqual(result.eg_11,{name:'Histori-2BA',departmentId:'histori',groupIds:['g1','g2']});
 const profile={active:true,role:'teacher',departmentRole:'chair',teachingDepartmentIds:['histori']};assert(canScheduleDepartment(profile,'histori'));assert(!canScheduleDepartment(profile,'psikologji'));assert(canScheduleDepartment({...profile,canCancelAll:true},'psikologji'));
});
test('approved pairs waive only student conflicts and do not become transitive',()=>{
 let day=changeOccupancy({bookings:{}},'a',null,a,definition);assert.deepEqual(exclusiveKeys(a,day),['t1__p1','t1__p2','r1__p1','r1__p2']);
 const b={...a,teachingActivityId:'B',teacherIds:['t2'],roomId:'r2'},policyB={id:'B',allowedPeerIds:['A','C']};
 assert.equal(occupancyConflict(b,day,[],[],policyB),'');day=changeOccupancy(day,'b',null,b,policyB);
 const c={...b,teachingActivityId:'C',teacherIds:['t3'],roomId:'r3'};assert.match(occupancyConflict(c,day,[],[],{id:'C',allowedPeerIds:['B']}),/Grupi/);
 assert.match(occupancyConflict({...b,roomId:'r1'},day,[],[],policyB),/Salla/);assert.match(occupancyConflict({...b,teacherIds:['t1']},day,[],[],policyB),/Mësimdhënësi/);
 assert.match(occupancyConflict({...c,eventType:'Panel'},day),/Grupi/);day=changeOccupancy(day,'a',a,null);assert(day.teachingGroups.B);assert(!day.teachingGroups.A);
});
test('semester policy revocation retains usage and checks dated and imported weekly sessions',()=>{
 let usage=changeTeachingUsage({slots:{},weeklySlots:[]},'a',null,a);assert(usageOverlaps(usage,{weeklySlots:['2026-11-16__p2']}));usage=changeTeachingUsage(usage,'a',a,null);assert(!usageOverlaps(usage,{weeklySlots:['2026-11-16__p2']}));
 const first={id:'A',courseType:'elective',cohortId:'eg_11',semesterId:'term'},second={...first,id:'B'};validateElectivePair(first,second);assert.throws(()=>validateElectivePair(first,{...second,courseType:'obligatory'}));assert.throws(()=>validateElectivePair(first,{...second,cohortId:'eg_16'}));
});
test('imported elective exceptions retain teacher and room locks and respect cancellation releases',()=>{
 const weekly=weeklyTeachingClaims(new Map([['class-B',{weekday:'1',groupIds:['g1','g2'],periodIds:['p1','p2']}]]))[1];
 const keys=teachingFetKeys(a,['g1__p1','t2__p1','r2__p1'],weekly,{},definition);assert(!keys.includes('g1__p1'));assert(keys.includes('t2__p1'));assert(keys.includes('r2__p1'));
 assert(teachingFetKeys(a,[],weekly,{}, {...definition,allowedWeeklyPeerIds:[]}).includes('g1__p1'));assert(!teachingFetKeys(a,[],weekly,{cancelledClasses:{'class-B':{}}},{...definition,allowedWeeklyPeerIds:[]}).includes('g1__p1'));
});

import {teachingActivityNames} from '../src/teaching-model.js';
test('activity names require nonblank Albanian and English names and preserve trimmed values',()=>{assert.deepEqual(teachingActivityNames({title:'  Emri shqip  ',titleEn:'  English name  '}),{title:'Emri shqip',titleEn:'English name'});for(const field of ['title','titleEn'])for(const value of [undefined,'','   ',42,'x'.repeat(121)])assert.throws(()=>teachingActivityNames({title:'Emri shqip',titleEn:'English name',[field]:value}),/shqip dhe anglisht/);assert.equal(teachingActivityNames({title:'a'.repeat(120),titleEn:'b'.repeat(120)}).titleEn.length,120);});
