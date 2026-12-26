import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {authorizeStudentFixture} from './fixtures/student-session.mjs';
const require=createRequire(process.env.TEST_MODULES_DIR?`${process.env.TEST_MODULES_DIR}/package.json`:import.meta.url);
const {chromium}=require('playwright');
const fixture=readFileSync('tests/booking-app.browser.mjs','utf8');
let {authModule,firestoreModule}=new Function(fixture.slice(fixture.indexOf('const authModule='),fixture.indexOf('const browser='))+';return {authModule,firestoreModule}')();
firestoreModule=firestoreModule.replace("export const doc=", "let nextId=0;export const doc=").replace("db+'/new'","db+'/new'+(++nextId)");
const seed=`
store.clear();
const term='2026-fall';
store.set('users/teacher',{active:true,role:'teacher',departmentRole:'chair',teachingDepartmentIds:['histori']});
store.set('users/admin',{active:true,role:'teacher',canCancelAll:true});
store.set('users/other',{active:true,role:'teacher',email:'secretary@example.test'});
store.set('settings/control',{bookingOpen:true,regularClassesVersion:'v1'});
store.set('teachingConfig/current',{enabled:true,semesterId:term,startDate:'2026-09-15',endDate:'2026-12-31',regularClassesVersion:'v1',cohorts:{eg_11:{name:'Histori-2BA',departmentId:'histori',groupIds:['g1','g2']}}});
store.set('resourceCatalog/current',{rooms:{r1:'Room 1',r2:'Room 2'},teachers:{t1:'Teacher 1',t2:'Teacher 2',t3:'Teacher 3'},groups:{g1:'Histori-2BA-Zgjedhore 1',g2:'Histori-2BA-Zgjedhore 2'}});
for(const [id,title,teacher,course] of [['a','Elective A','t1','elective'],['b','Elective B','t2','elective'],['c','Required C','t3','obligatory']]){
store.set('teachingActivities/'+id,{title,teacherIds:[teacher],groupIds:['g1','g2'],cohortId:'eg_11',cohortName:'Histori-2BA',departmentId:'histori',semesterId:term,lessonType:'lecture',courseType:course,legacyClassId:'',allowedPeerIds:[],allowedWeeklyPeerIds:[]});
store.set('teachingUsage/'+term+'__'+id,{slots:{},weeklySlots:[]});}
for(const p of periods)store.set('periods/'+p.id,p);
for(const date of ['2026-11-16','2026-11-17']){store.set('calendarDays/'+date,{bookingAllowed:true,fetActive:false,weekday:'1'});store.set('eventDays/'+date,{bookings:{}});}
`;
firestoreModule+=seed;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-11-16T08:00:00Z'));
 await page.route('https://teaching.test/**',route=>{
  const path=new URL(route.request().url()).pathname;let body,contentType='text/javascript';
  if(path==='/teaching.html'){body=readFileSync('teaching.html','utf8');contentType='text/html';}
  else if(path==='/auth.js')body=authModule;
  else if(path==='/firestore.js')body=firestoreModule;
  else if(path==='/src/firebase.js')body='export const auth={};export const db={};';
  else if(path==='/university-shell.js')body=readFileSync('public/university-shell.js','utf8');
  else if(path==='/university-shell.css'){body=readFileSync('public/university-shell.css','utf8');contentType='text/css';}
  else if(path==='/university-logo.png')return route.fulfill({contentType:'image/png',body:readFileSync('public/university-logo.png')});
  else if((path.startsWith('/src/')||path.startsWith('/public-schedule/'))&&existsSync(path.slice(1))){body=readFileSync(path.slice(1),'utf8').replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");if(path.endsWith('.css'))contentType='text/css';}
  else return route.abort();return route.fulfill({contentType,body});
 });
 await page.goto('https://teaching.test/teaching.html');await page.waitForSelector('#teaching-app:not([hidden])');
 await page.waitForFunction(()=>document.querySelector('#session-activity').options.length===4);
 assert.deepEqual(await page.locator('#teaching-department option').evaluateAll(xs=>xs.map(x=>x.value).filter(Boolean)),['histori']);
 assert.equal(await page.locator('[data-teaching-tab="electives"]').isVisible(),false);
 await page.locator('[data-teaching-tab="activities"]').click();
 assert.equal(await page.locator('#activity-cohort option:checked').textContent(),'Histori-2BA');
 assert.equal(await page.locator('#activity-cohort').textContent().then(t=>t.includes('Zgjedhore')),false);
 await page.locator('[data-teaching-tab="sessions"]').click();
 async function save(activity,room='r1'){
  await page.locator('#session-activity').selectOption(activity);await page.locator('#session-room').selectOption(room);await page.locator('#session-from').selectOption('p01');await page.locator('#session-through').selectOption('p02');
  await page.locator('#session-save').click();await page.waitForSelector('#teaching-confirm[open]');await page.locator('#teaching-confirm button[value="confirm"]').click();await page.waitForFunction(()=>!document.querySelector('#session-save').disabled);
 }
 await save('a');assert.match(await page.locator('#teaching-status').textContent(),/u ruajt/);
 await save('b','r2');assert.match(await page.locator('#teaching-status').textContent(),/Grupi/);
 await page.evaluate(()=>window.testAuth({uid:'admin',displayName:'Admin',email:'admin@example.test'}));
 await page.waitForFunction(()=>document.querySelector('#teaching-department').options.length===8);
 await page.locator('#teaching-department').selectOption('histori');await page.waitForFunction(()=>document.querySelector('#session-activity').options.length===4);
 await page.locator('[data-teaching-tab="electives"]').click();
 assert.equal(await page.locator('#pair-first option[value="c"]').count(),0);
 await page.locator('#pair-first').selectOption('a');await page.locator('#pair-second').selectOption('b');await page.locator('#teaching-pair-form button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('#teaching-pairs article'));
 await page.locator('[data-teaching-tab="access"]').click();await page.waitForFunction(()=>document.querySelector('#access-user').options.length===4);
 await page.locator('#access-user').selectOption('other');await page.locator('#access-department').selectOption('psikologji');await page.locator('#access-role').selectOption('secretary');await page.locator('#teaching-access-form button[type="submit"]').click();
 await page.waitForFunction(()=>window.testStore.get('users/other').departmentRole==='secretary');
 await page.evaluate(()=>window.testAuth({uid:'teacher',displayName:'History',email:'test@example.test'}));await page.waitForFunction(()=>document.querySelector('#teaching-department').value==='histori'&&document.querySelector('#session-activity').options.length===4);
 await save('b','r1');assert.match(await page.locator('#teaching-status').textContent(),/Salla/);
 await save('b','r2');assert.match(await page.locator('#teaching-status').textContent(),/u ruajt/);
 assert.equal(await page.locator('.teaching-session').count(),2);
 const published=await page.evaluate(()=>[...window.testStore].filter(([p])=>p.startsWith('publicBookings/')).map(([p,b])=>({id:p.split('/')[1],...b})));
 assert.equal(published.length,2);assert.ok(published.every(b=>b.cohortName==='Histori-2BA'&&b.periodIds.join()==='p01,p02'));
 // The public timetable uses the whole cohort display while retaining atomic membership.
 const {bookingRows}=await import('../public-schedule/booking-model.js');
 const rows=bookingRows(published,[{id:'r1',name:'Room 1'},{id:'r2',name:'Room 2'}],[{id:'p01',start:'08:00',end:'08:15'},{id:'p02',start:'08:15',end:'08:30'}],{teachers:{t1:'Teacher 1',t2:'Teacher 2'},groups:{g1:'Histori-2BA-Zgjedhore 1',g2:'Histori-2BA-Zgjedhore 2'},groupNames:{g1:'Histori-2BA-Zgjedhore 1',g2:'Histori-2BA-Zgjedhore 2'}});
 assert.ok(rows.every(b=>b.groups.join()==='Histori-2BA'&&b.groupNames.length===2));
 assert.equal(rows.length,2);
 const student=await browser.newPage({viewport:{width:1440,height:1000}});student.on('pageerror',e=>errors.push(e.message));
 await student.route('https://student.test/**',route=>{
  const path=new URL(route.request().url()).pathname.slice(1)||'index.html';let body,contentType='text/javascript';
  if(path==='staff-navigation.js')body='export async function connectStaffNavigation(){}';
  else if(path==='public-bookings.js')body=`export async function connectBookings(config,onDate,report){onDate(date=>report({status:'ready',date,day:{fetActive:false},days:{'2026-11-16':{fetActive:false}},rows:${JSON.stringify(rows)},rooms:[{id:'r1',name:'Room 1'},{id:'r2',name:'Room 2'}]}));return()=>{};}`;
  else if(/^WinterF_.*_days_vertical.html$/.test(path)){
   contentType='text/html';const name=path.includes('subgroups')?'Histori-2BA-Zgjedhore 1':path.includes('teachers')?'Teacher 1':'Room 1';
   body=`<table id="table_1"><caption><span class="name">${name}</span></caption><thead><tr><th class="xAxis">08:00</th><th class="xAxis">08:15</th><th class="xAxis">08:30</th></tr></thead><tbody>${['E hënë','E martë','E mërkurë','E enjte','E premte'].map(d=>'<tr><th class="yAxis">'+d+'</th><td class="empty"></td><td class="empty"></td><td class="empty"></td></tr>').join('')}</tbody></table>`;
  }else if(existsSync('public-schedule/'+path)){body=readFileSync('public-schedule/'+path);contentType=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.json')?'application/json':path.endsWith('.png')?'image/png':'text/javascript';}
  else return route.abort();return route.fulfill({contentType,body});
 });
 await authorizeStudentFixture(student);await student.goto('https://student.test/?date=2026-11-16#orari/subgroups/Histori-2BA-Zgjedhore%201');
 await student.waitForFunction(()=>document.querySelectorAll('#weekBody .event').length===2);
 assert.match(await student.locator('#weekBody').textContent(),/Elective A/);assert.match(await student.locator('#weekBody').textContent(),/Elective B/);
 const positions=await student.locator('#weekBody .event').evaluateAll(xs=>xs.map(x=>{const r=x.getBoundingClientRect();return {top:r.top,left:r.left,width:r.width};}));
 assert.equal(positions[0].top,positions[1].top);assert.notEqual(positions[0].left,positions[1].left);assert.ok(positions.every(p=>p.width>0));
 await student.screenshot({path:'/tmp/fet-teaching-public-overlap.png',fullPage:true});await student.close();
 await page.screenshot({path:'/tmp/fet-teaching-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:'/tmp/fet-teaching-mobile.png',fullPage:true});
 await page.locator('#languagePicker').selectOption('en');assert.equal(await page.locator('[data-teaching-tab="sessions"]').textContent(),'Teaching sessions');
 assert.deepEqual(errors,[]);console.log('PASS department scope, whole cohorts, session conflicts, elective pair, role assignment, publication and responsive UI');
}finally{await browser.close();}
