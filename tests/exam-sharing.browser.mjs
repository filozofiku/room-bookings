import {sharedDay,changeOccupancy,examSessionKey} from '../src/booking-occupancy.js';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {authorizeStudentFixture} from './fixtures/student-session.mjs';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
const fixture=readFileSync('tests/booking-app.browser.mjs','utf8');
const {authModule,firestoreModule}=new Function(fixture.slice(fixture.indexOf('const authModule='),fixture.indexOf('const browser='))+'return {authModule,firestoreModule};')();
const existing={id:'combined-existing',title:'Existing combined exam',date:'2027-01-15',roomId:'r_123456abcdef',periodIds:['p01','p02'],groupIds:['eg_28'],teacherIds:['t_one'],eventType:'Provim',mode:'physical',ownerUid:'teacher',creatorName:'Mësimdhënës',createdAt:{seconds:1792756800},isPublic:false,description:'',onlineUrl:'',location:''};
const prepared=changeOccupancy(sharedDay(),existing.id,null,existing);
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 let persisted=null;
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://booking.test/**',route=>{
  const path=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(path==='/'){body=readFileSync('index.html','utf8');type='text/html';}
  else if(path==='/auth.js')body=authModule;
  else if(path==='/firestore.js'){body=firestoreModule.replace('window.testStore=store;',`store.set('reservations/combined-existing',${JSON.stringify(existing)});store.set('eventDays/2027-01-15',${JSON.stringify(prepared)});store.set('calendarDays/2027-01-15',{weekday:'5',bookingAllowed:true,fetActive:false});store.set('calendarDays/2027-01-16',{weekday:'6',bookingAllowed:true,fetActive:false});window.testStore=store;`);if(persisted)body+='\nstore.clear();for(const [key,value] of '+JSON.stringify(persisted)+')store.set(key,value);';}
  else if(path==='/src/firebase.js')body='export const auth={};export const db={};';
  else {
   const local=path.startsWith('/src/')||path.startsWith('/public-schedule/')?path.slice(1):'public'+path;
   if(!existsSync(local))return route.abort();body=readFileSync(local);
   if(path.endsWith('.js'))body=body.toString().replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");
   type=path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/javascript';
  }
  return route.fulfill({body,contentType:type});
 });

 await page.clock.setFixedTime(new Date('2027-01-01T12:00:00Z'));
 await page.goto('https://booking.test/?eventType=Provim');await page.waitForSelector('#app:not([hidden])');
 await page.fill('#title','Second combined exam');await page.check('#groups input[value=eg_26]');await page.check('#teachers input[value=t_one]');await page.selectOption('#from','p02');await page.selectOption('#through','p03');
 await page.waitForFunction(()=>document.querySelector('#availability-status').textContent.includes('janë të lira'));
 await page.click('#booking-submit');await page.waitForSelector('#reservation-dialog[open]');await page.click('#reservation-dialog button[value=confirm]');await page.waitForSelector('#booking-receipt:not([hidden])');
 const claims=await page.evaluate(()=>window.testStore.get('eventDays/2027-01-15').examRooms['r_123456abcdef__teacher'].bookings);assert.deepEqual(Object.keys(claims).sort(),['combined-existing','new']);
 persisted=await page.evaluate(()=>[...window.testStore]);await page.goto('https://booking.test/?section=my-reservations&eventType=Provim');await page.waitForSelector('#management-panel:not([hidden])');
 const original=page.locator('[data-reservation-id="combined-existing"]').filter({hasText:'Existing combined exam'});await original.getByRole('button',{name:'Anuloni',exact:true}).click();await page.waitForSelector('#cancel-dialog[open]');await page.click('#cancel-dialog button[value=cancel]');await page.waitForFunction(()=>!window.testStore.has('reservations/combined-existing'));
 const remaining=await page.evaluate(()=>window.testStore.get('eventDays/2027-01-15'));assert(remaining.examBusy['r_123456abcdef__teacher'].includes('r_123456abcdef__p02'));assert(!remaining.examBusy['r_123456abcdef__teacher'].includes('r_123456abcdef__p01'));
 persisted=await page.evaluate(()=>[...window.testStore]);await page.goto('https://booking.test/?eventType=Provim');await page.waitForSelector('#app:not([hidden])');
 await page.evaluate(async()=>{window.testStore.set('users/other',{active:true,role:'teacher'});await window.testAuth({uid:'other',displayName:'Other',email:'other@uni-pr.edu'});});
 await page.fill('#title','Different owner');await page.check('#groups input[value=eg_27]');await page.check('#teachers input[value=t_two]');await page.selectOption('#from','p02');await page.selectOption('#through','p03');
 await page.waitForFunction(()=>document.querySelector('#availability-conflicts').textContent.includes('Salla 014'));
 await page.click('#booking-submit');assert.equal(await page.locator('#reservation-dialog').isVisible(),false);assert.match(await page.locator('#booking-message').textContent(),/Salla/);
 assert.deepEqual(errors,[]);console.log('Shared exam browser checks passed: same-owner overlap, cancellation retention, and foreign-owner conflict.');
}finally{await browser.close();}
