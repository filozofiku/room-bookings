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

 await page.clock.setFixedTime(new Date('2026-10-23T12:00:00Z'));
 await page.goto('https://booking.test/?eventType=Provim');await page.waitForSelector('#app:not([hidden])');
 assert.equal(await page.evaluate(()=>window.testQueries?.includes('weeklyRooms')||false),false,'exam entry skips the course catalog');
 await page.goto('https://booking.test/?section=my-reservations');await page.waitForSelector('#app:not([hidden])');
 assert.equal(await page.evaluate(()=>window.testQueries?.includes('weeklyRooms')||false),false,'management skips the course catalog');
 await page.evaluate(async()=>{
  const stamp=seconds=>({seconds});
  for(let i=0;i<45;i++)window.testStore.set('teacherNotifications/history-'+String(i).padStart(2,'0'),{createdAt:stamp(1792756800+i),status:'sent',booking:{title:'History '+i,ownerUid:'teacher',date:'2026-10-23'}});
  window.testStore.set('mailSettings/publicEvents',{enabled:true,recipients:['recipient@example.test']});
  window.testStore.set('publicEventWeeks/2026-10-19',{bookingIds:[]});window.testStore.set('publicEventWeeks/2026-10-26',{bookingIds:[]});
  for(const week of ['2026-10-19','2026-10-26'])window.testStore.set('publicEventDeliveries/'+week,{weekStart:week,recipient:'recipient@example.test',status:week==='2026-10-19'?'sent':'failed'});
  window.testStore.set('users/admin',{active:true,role:'admin',canCancelAll:true});await window.testAuth({uid:'admin',displayName:'Admin'});
 });
 if(await page.locator('#email-delivery-section').getAttribute('open')===null)await page.locator('#email-delivery-section summary').click();
 await page.waitForFunction(()=>document.querySelectorAll('#email-delivery-list article h3').length>=20);
 const notices=()=>page.locator('#email-delivery-list article').filter({hasText:'History '});
 assert.equal(await notices().count(),20);await page.click('#email-load-older');await page.waitForFunction(()=>document.querySelectorAll('#email-delivery-list article').length>=41);assert.equal(await notices().count(),40);
 await page.click('#email-load-older');await page.waitForFunction(()=>document.querySelector('#email-load-older').hidden);assert.equal(await notices().count(),45);
 await page.fill('#email-week','2026-10-26');await page.locator('#email-week').dispatchEvent('change');
 await page.waitForFunction(()=>document.querySelector('#email-delivery-list').textContent.includes('26 tetor'));
 const specs=await page.evaluate(()=>window.testQuerySpecs.filter(q=>q.path==='publicEventDeliveries'));
 assert(specs.every(q=>q.filters.some(f=>Array.isArray(f)&&f[0]==='weekStart'&&f[1]==='==')),'receipt queries always select one week');
 assert(specs.some(q=>q.filters.some(f=>Array.isArray(f)&&f[2]==='2026-10-26')));
 assert.equal(await page.evaluate(()=>window.testQueries.includes('weeklyRooms')),false);
 assert.deepEqual(errors,[]);console.log('Quota browser checks passed: lazy courses, notification cursors, and selected-week receipts.');
}finally{await browser.close();}
