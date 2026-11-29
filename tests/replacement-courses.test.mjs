import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timetableCourses,coursesForGroups,validReplacementDate,requiresPrivateVisibility} from '../src/replacement-courses.js';

test('courses are deduplicated across the timetable and filtered by group membership',()=>{
  const catalog={groups:{g1:'Group 1',g2:'Group 2',g3:'Group 10'},groupNames:{g1:'Group 1 Automatic Subgroup'}};
  const courses=timetableCourses([
    {id:'1__room',activities:{p01:{subject:'Course A',studentSets:'Group 1'},p02:{subject:'Course B',studentSets:'Group 2'}}},
    {id:'2__room',activities:{p03:{subject:'Course A',groupIds:['g2']},p04:{subject:' '}}}
  ],catalog);
  assert.equal(courses.length,2);
  assert.deepEqual(coursesForGroups(courses,['g1']).map(c=>c.title),['Course A']);
  assert.deepEqual(coursesForGroups(courses,['g2']).map(c=>c.title),['Course A','Course B']);
  assert.deepEqual(coursesForGroups(courses,['g3']),[]);
  assert.equal(coursesForGroups(courses,[]).length,2);
  assert.deepEqual(courses[0].source,{weeklyRoomId:'1__room',periodId:'p01'});
});

test('legacy faculty year names include their BA/MA subgroups without including sibling years',()=>{
  const courses=timetableCourses([{id:'1__room',activities:{p01:{subject:'Year course',studentSets:'Psikologji-2BA'}}}],{groups:{a:'Psikologji-2.1BA',b:'Psikologji-2.2BA',c:'Psikologji-1.1BA',d:'Psikologji-2.1MA'}});
  assert.equal(coursesForGroups(courses,['a']).length,1);
  assert.equal(coursesForGroups(courses,['b']).length,1);
  assert.equal(coursesForGroups(courses,['c']).length,0);
  assert.equal(coursesForGroups(courses,['d']).length,0);
});

test('explicit FET hierarchy membership takes priority over names',()=>{
  const courses=timetableCourses([{id:'1__r',activities:{p01:{subject:'Whole year course',studentSets:'Year',groupIds:['a','b']}}}],{groups:{a:'A',b:'B',c:'Year'}});
  assert.equal(coursesForGroups(courses,['a']).length,1);
  assert.equal(coursesForGroups(courses,['b']).length,1);
  assert.equal(coursesForGroups(courses,['c']).length,0);
});

test('legacy numbered student groups inherit all whole-year courses without sibling courses',()=>{
  const year='Shkenca Politike-1BA',group1=year+'-Grupi 1',group2=year+'-Grupi 2';
  const catalog={groups:{g1:group1,g2:group2,g10:year+'-Grupi 10',otherYear:'Shkenca Politike-2BA-Grupi 1',master:'Shkenca Politike-1MA-Grupi 1'},groupNames:{g1:group1+' Automatic Subgroup',g2:group2+' Automatic Subgroup'}};
  const titles=['Hyrje në shkencën politike','Sistemi politik i Kosovës','Makroekonomi','Shkrim akademik dhe mendim kritik','Gjuhë angleze'];
  const activities=Object.fromEntries(titles.map((subject,i)=>['p0'+(i+1),{subject,studentSets:year}]));
  activities.p06={subject:titles[0],studentSets:group1};
  activities.p07={subject:'Vetëm grupi 2',studentSets:group2};
  activities.p08={subject:'Vetëm grupi 10',studentSets:year+'-Grupi 10'};
  activities.p09={subject:'Lëndë me anëtarësi të qartë',studentSets:year,groupIds:['g2']};
  const courses=timetableCourses([{id:'1__room',activities}],catalog);
  const selected=id=>coursesForGroups(courses,[id]).map(c=>c.title).sort();
  assert.deepEqual(selected('g1'),[...titles].sort());
  assert.deepEqual(selected('g2'),[...titles,'Vetëm grupi 2','Lëndë me anëtarësi të qartë'].sort());
  assert.deepEqual(selected('g10'),[...titles,'Vetëm grupi 10'].sort());
  assert.deepEqual(selected('otherYear'),[]);assert.deepEqual(selected('master'),[]);
  assert.deepEqual(coursesForGroups(courses,['g1','g2']).map(c=>c.title).sort(),selected('g2'));
});

test('missed-class dates must be real dates, including leap-day handling',()=>{
  for(const value of ['','2026-02-29','2026-02-30','2026-13-01','2026-1-01','tomorrow'])assert.equal(validReplacementDate(value),false,value);
  for(const value of ['2024-02-29','2026-01-01','2026-12-31'])assert.equal(validReplacementDate(value),true,value);
});

test('legacy elective groups inherit whole-year courses and retain their own electives',()=>{
  const year='Histori-2BA',catalog={groups:{a:year+'-Zgjedhore 1',b:year+'-Zgjedhore 2',other:'Histori-3BA-Zgjedhore 1'}};
  const courses=timetableCourses([{id:'1__room',activities:{
    p01:{subject:'Shared course',studentSets:year},
    p02:{subject:'Elective 1',studentSets:year+'-Zgjedhore 1'},
    p03:{subject:'Elective 2',studentSets:year+'-Zgjedhore 2'}
  }}],catalog);
  assert.deepEqual(coursesForGroups(courses,['a']).map(c=>c.title).sort(),['Elective 1','Shared course']);
  assert.deepEqual(coursesForGroups(courses,['b']).map(c=>c.title).sort(),['Elective 2','Shared course']);
  assert.deepEqual(coursesForGroups(courses,['other']),[]);
});

test('replacement classes and colloquia require private visibility',()=>{
  assert.equal(requiresPrivateVisibility('Zëvendësim i mësimit'),true);
  assert.equal(requiresPrivateVisibility('Kolokium'),true);
  assert.equal(requiresPrivateVisibility('Panel'),false);
});
