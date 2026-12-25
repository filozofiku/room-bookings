import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {authorizeStudentFixture} from './fixtures/student-session.mjs';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
const fixture=readFileSync('tests/booking-app.browser.mjs','utf8');
const {authModule,firestoreModule}=new Function(fixture.slice(fixture.indexOf('const authModule='),fixture.indexOf('const browser='))+'return {authModule,firestoreModule};')();
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://booking.test/**',route=>{
  const path=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(path==='/'){body=readFileSync('index.html','utf8');type='text/html';}
  else if(path==='/auth.js')body=authModule;
  else if(path==='/firestore.js')body=firestoreModule.replace('window.testStore=store;',`store.set('calendarDays/2027-01-15',{weekday:'5',bookingAllowed:true,fetActive:false});store.set('calendarDays/2027-01-16',{weekday:'6',bookingAllowed:true,fetActive:false});window.testStore=store;`);
  else if(path==='/src/firebase.js')body='export const auth={};export const db={};';
  else {
   const local=path.startsWith('/src/')||path.startsWith('/public-schedule/')?path.slice(1):'public'+path;
   if(!existsSync(local))return route.abort();body=readFileSync(local);
   if(path.endsWith('.js'))body=body.toString().replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");
   type=path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/javascript';
  }
  return route.fulfill({body,contentType:type});
 });
 await page.goto('https://booking.test/?eventType=Provim');await page.waitForSelector('#app:not([hidden])');
 assert.equal(await page.locator('#event-type').inputValue(),'Provim');
 assert.equal(await page.locator('#date').inputValue(),'2027-01-15');assert.equal(await page.locator('#date').getAttribute('max'),'2027-02-15');
 assert.equal(await page.locator('#groups label:visible').count(),36);
 assert.equal(await page.locator('#room option[value=""]').isDisabled(),true);
 await page.selectOption('#mode','online');assert.equal(await page.locator('#room').isDisabled(),true);assert.equal(await page.locator('#room').inputValue(),'');
 await page.selectOption('#mode','submission');assert.equal(await page.locator('#online-field').isVisible(),false);
 await page.selectOption('#mode','online');await page.fill('#title','Provimi i janarit');
 await page.check('#groups input[value=eg_26]');await page.check('#groups input[value=eg_27]');
 await page.selectOption('#from','p01');await page.selectOption('#through','p02');
 await page.click('#booking-submit');await page.waitForSelector('#reservation-dialog[open]');
 assert.match(await page.locator('#reservation-summary').textContent(),/Shkenca Politike-1BA/);
 await page.click('#reservation-dialog button[value=confirm]');await page.waitForSelector('#booking-receipt:not([hidden])');
 const saved=await page.evaluate(()=>window.testStore.get('reservations/new'));
 assert.equal(saved.mode,'online');assert.equal(saved.roomId,'');assert.deepEqual(saved.groupIds,['eg_26','eg_27']);
 assert.equal(await page.evaluate(()=>window.testStore.get('eventDays/2027-01-15').bookings.eg_27__exam_day),'new');
 await page.fill('#title','Një provim tjetër');await page.selectOption('#from','p05');await page.selectOption('#through','p06');
 await page.waitForFunction(()=>document.querySelector('#availability-conflicts').textContent.includes('tashmë një provim'));
 await page.click('#booking-submit');assert.equal(await page.locator('#reservation-dialog').isVisible(),false);
 assert.match(await page.locator('#booking-message').textContent(),/tashmë një provim/);
 await page.evaluate(()=>{const date=document.getElementById('date');date.value='2027-01-16';date.dispatchEvent(new Event('change'));});
 await page.waitForFunction(()=>document.querySelector('#availability-status').textContent.includes('janë të lira'));
 await page.selectOption('#languagePicker','en');assert.match(await page.locator('#groups-hint').textContent(),/only one exam per day/);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.selectOption('#event-type','Panel');assert.equal(await page.locator('#groups label:visible').count(),2);assert.equal(await page.locator('#mode option[value=submission]').isDisabled(),true);
 // The session tab displays only confirmed exams, without recurring teaching.
 const student=await browser.newPage();student.on('pageerror',error=>errors.push(error.message));
 await student.route('https://student.test/**',route=>{
  const path=new URL(route.request().url()).pathname.slice(1)||'index.html';let body,type='text/javascript';
  if(path==='staff-navigation.js')body='export async function connectStaffNavigation(){}';
  else if(path==='public-bookings.js')body=`export async function connectBookings(config,onDate,report){onDate(date=>report({status:'ready',date,day:{fetActive:false},days:{},rows:[],rooms:[]}));return()=>{};}`;
  else if(path==='exam-schedule.js')body=readFileSync('public-schedule/exam-schedule.js','utf8').replace('connect=connectExamSchedule',`connect=async(config,report)=>{window.examReport=report;report({status:'ready',rows:[{id:'exam',title:'Provimi testues',date:'2027-01-20',eventType:'Provim',mode:'submission',groupIds:['eg_26'],groups:['Shkenca Politike-1BA'],teachers:[],room:'',slots:[{start:'10:00',end:'11:00'}]},{id:'ordinary',title:'Not an exam',date:'2027-01-20',eventType:'Panel',groupIds:[],groups:[],teachers:[],room:'',slots:[{start:'10:00',end:'11:00'}]}]});return()=>{window.examStopped=true;}}`);
  else if(/^WinterF_.*_days_vertical.html$/.test(path)){
   type='text/html';const kind=path.includes('teachers')?'Teacher':path.includes('subgroups')?'Group':'Salla 014';
   body=`<table id="table_1"><caption><span class="name">${kind}</span></caption><thead><tr><th class="xAxis">08:00</th><th class="xAxis">08:15</th></tr></thead><tbody><tr><th class="yAxis">E hënë</th><td class="empty"></td><td class="empty"></td></tr></tbody></table>`;
  }else if(existsSync('public-schedule/'+path)){body=readFileSync('public-schedule/'+path);type=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/javascript';}
  else return route.abort();return route.fulfill({body,contentType:type});
 });
 await authorizeStudentFixture(student);await student.goto('https://student.test/#afati-janar-2027');await student.waitForSelector('.exam-card');
 assert.equal(await student.locator('.exam-card').count(),1);assert.match(await student.locator('.exam-card').textContent(),/Dorëzim i detyrës/);
 assert.equal(await student.locator('#schedulesPanel').isVisible(),false);assert.equal(await student.locator('[data-portal-page=exams]').getAttribute('aria-current'),'page');
 await student.selectOption('#examGroup','eg_27');assert.equal(await student.locator('.exam-card').count(),0);
 await student.selectOption('#examGroup','eg_26');await student.selectOption('#languagePicker','en');assert.match(await student.locator('.exam-card').textContent(),/Assignment submission/);
 const desktopSpacing=await student.evaluate(()=>{const panel=document.getElementById('examPanel').getBoundingClientRect(),filters=document.querySelector('.exam-filters').getBoundingClientRect(),card=document.querySelector('.exam-card').getBoundingClientRect();return {filterInset:filters.left-panel.left,cardInset:card.left-panel.left,rightInset:panel.right-card.right};});
 assert(desktopSpacing.filterInset>=20&&desktopSpacing.cardInset>=20&&desktopSpacing.rightInset>=20,'exam content is inset from the white container');
 await student.screenshot({path:'/tmp/fet-exams-redesign-desktop.png',fullPage:true});
 await student.setViewportSize({width:390,height:844});assert.equal(await student.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await student.screenshot({path:'/tmp/fet-exams-redesign-mobile.png',fullPage:true});
 await student.click('#navSchedules');assert.equal(await student.evaluate(()=>window.examStopped),true);assert.equal(await student.locator('#examPanel').isVisible(),false);
 assert.deepEqual(errors,[]);console.log('Exam booking, daily conflicts, exam tab, filters, English and mobile checks passed.');
}finally{await browser.close();}
