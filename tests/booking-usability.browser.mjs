import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(process.env.TEST_MODULES_DIR?`${process.env.TEST_MODULES_DIR}/package.json`:import.meta.url);
const {chromium}=require('playwright');
const auth=`export class GoogleAuthProvider{setCustomParameters(){}};export const signInWithPopup=async()=>{};export const signOut=async()=>{};export function onAuthStateChanged(auth,cb){window.testAuth=cb;cb({uid:'staff',displayName:'Staff',email:'staff@uni-pr.edu'});}`;
const firestore=`
const time=i=>String(8+Math.floor(i/4)).padStart(2,'0')+':'+String(i%4*15).padStart(2,'0');
const periods=Array.from({length:12},(_,i)=>({id:'p'+String(i+1).padStart(2,'0'),start:time(i),end:time(i+1),label:time(i)+'–'+time(i+1)}));
const store=new Map([
 ['users/staff',{active:true,role:'teacher'}],
 ['settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-12-07',endDate:'2026-12-09'}],
 ['resourceCatalog/current',{groups:{g1:'Grupi 1'},teachers:{t1:'Teacher One'},rooms:{r1:'Salla 014',r2:'Salla 015',r_9c3ca97a27ce:'Salla 102'}}],
 ['weeklyRooms/1__r1',{weekday:'1',roomId:'r1',activities:{p01:{subject:'Political science',groupIds:['g1']}}}],
 ['rooms/r1',{name:'Salla 014'}],['rooms/r2',{name:'Salla 015'}],['rooms/r_9c3ca97a27ce',{name:'Salla 102'}],
 ...['2026-12-07','2026-12-08','2026-12-09'].map(date=>['calendarDays/'+date,{weekday:1,bookingAllowed:true,fetActive:true}]),
 ['weeklyResources/1',{busyKeys:[]}],['eventDays/2026-12-07',{bookings:{r1__p01:'other'}}],
 ...periods.map(p=>['periods/'+p.id,p])]);
window.testStore=store;window.testReads=[];let seq=0;
export const collection=(db,path)=>path;export const doc=(db,...parts)=>{const path=parts.length?parts.join('/'):db+'/new'+(++seq);return {path,id:path.split('/').at(-1)}};
export const where=(...args)=>args;export const query=(path,...filters)=>({path,filters});export const serverTimestamp=()=>({seconds:100});
const snapshot=ref=>{const path=ref.path||ref;const value=structuredClone(store.get(path));return {id:path.split('/').at(-1),exists:()=>value!==undefined,data:()=>value,metadata:{fromCache:window.testCached===true}}};
export const getDoc=async ref=>{window.testReads.push(ref.path);const result=snapshot(ref);if(window.testDelayPath===ref.path)await new Promise(resolve=>window.testRelease=resolve);if(window.testFail&&ref.path.startsWith('eventDays/'))throw Object.assign(Error('Offline'),{code:'unavailable'});return result};
export const getDocs=async ref=>({docs:[...store.keys()].filter(k=>k.startsWith((ref.path||ref)+'/')).map(snapshot).filter(s=>(ref.filters||[]).every(([f,o,v])=>s.data()[f]===v))});
export const runTransaction=async(db,callback)=>{const writes=[];const result=await callback({get:getDoc,set:(ref,data)=>writes.push(()=>store.set(ref.path,data)),update:(ref,data)=>writes.push(()=>store.set(ref.path,{...store.get(ref.path),...data})),delete:ref=>writes.push(()=>store.delete(ref.path))});writes.forEach(write=>write());return result;};
`;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1360,height:950}}),errors=[];
 page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-12-07T07:00:00Z'));
 await page.route('https://usability.test/**',route=>{
  const path=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(path==='/'){body=readFileSync('index.html');type='text/html';}
  else if(path==='/auth.js')body=auth;
  else if(path==='/firestore.js')body=firestore;
  else if(path==='/src/firebase.js')body='export const auth={};export const db={};';
  else if(/^\/(src|public-schedule)\/[\w-]+\.js$/.test(path))body=readFileSync(path.slice(1),'utf8').replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");
  else if(path==='/public-schedule/date-picker.css'){body=readFileSync(path.slice(1));type='text/css';}
  else if(path.endsWith('.css')){body=readFileSync(path.startsWith('/src/')?path.slice(1):'public'+path);type='text/css';}
  else if(path==='/university-shell.js')body=readFileSync('public/university-shell.js');
  else if(path.endsWith('.png')){body=readFileSync('public'+path);type='image/png';}
  else return route.abort();return route.fulfill({body,contentType:type});
 });
 await page.route('https://static.cloudflareinsights.com/**',route=>route.abort());
 await page.goto('https://usability.test/');await page.waitForSelector('#slots .slot',{state:'attached'});
 assert.equal(await page.locator('#booking-section').getAttribute('open'),'');
 assert.deepEqual(await page.locator('#visibility option').allTextContents(),['Jo','Po']);
 assert.match(await page.locator('#visibility-help').textContent(),/Çdo rezervim i konfirmuar shfaqet në orarin publik/);
 assert.equal(await page.locator('#notification-options').getAttribute('open'),null);
 assert(await page.evaluate(()=>['event-type','date','from','through','groups','teachers','title'].map(id=>document.getElementById(id)).every((node,i,list)=>!i||Boolean(list[i-1].compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING))));
 await page.selectOption('#event-type','Panel');await page.selectOption('#through','p02');await page.fill('#title','Planning meeting');
 assert.match(await page.locator('#booking-summary-selection').textContent(),/08:00–08:30.*Salla 014/);
 assert.match(await page.locator('#availability-conflicts').textContent(),/Salla 014.*08:00–08:15/);
 assert.equal(await page.locator('#availability-alternatives button').filter({hasText:'Salla 102'}).textContent(),'Salla 102 · Kërkon miratim');
 await page.selectOption('#languagePicker','en');
 assert.deepEqual(await page.locator('#visibility option').allTextContents(),['No','Yes']);
 assert.match(await page.locator('#availability-conflicts').textContent(),/Room 014: busy at 08:00–08:15/);
 assert.match(await page.locator('#availability-alternatives').textContent(),/Same time, another room/);
 await page.locator('#availability-alternatives button').filter({hasText:'Room 015'}).click();
 assert.equal(await page.locator('#room').inputValue(),'r2');assert.match(await page.locator('#availability-status').textContent(),/available according to the last check/);
 assert.equal(await page.locator('#title').inputValue(),'Planning meeting');
 // Participant conflicts eliminate room-only alternatives; a later time keeps all selected resources.
 await page.evaluate(()=>window.testStore.set('weeklyResources/1',{busyKeys:['g1__p01','t1__p02']}));
 await page.locator('#groups input').check();await page.locator('#teachers input').check();await page.click('#refresh-availability');
 await page.waitForFunction(()=>document.getElementById('availability-conflicts').textContent.includes('Teacher One'));
 assert.equal(await page.locator('#availability-conflicts li').count(),2);
 assert.equal(await page.locator('#availability-alternatives button').filter({hasText:'Room'}).count(),0);
 assert.match(await page.locator('#booking-summary-resources').textContent(),/Group 1.*Teacher One/);
 await page.locator('#availability-alternatives button').first().click();
 assert.equal(await page.locator('#from').inputValue(),'p03');assert.equal(await page.locator('#through').inputValue(),'p04');
 assert.equal(await page.locator('#groups input').isChecked(),true);assert.equal(await page.locator('#teachers input').isChecked(),true);
 const readCount=await page.evaluate(()=>window.testReads.length);
 await page.selectOption('#through','p05');await page.selectOption('#through','p04');
 assert.equal(await page.evaluate(()=>window.testReads.length),readCount,'selection checks reuse the date snapshot');
 // New conflicts are caught before confirmation, and a competing booking after confirmation is still rejected atomically.
 await page.evaluate(()=>window.testStore.set('eventDays/2026-12-07',{bookings:{r2__p03:'new-conflict'}}));
 await page.click('#booking-submit');await page.waitForFunction(()=>!document.getElementById('booking-submit').disabled);
 assert.equal(await page.locator('#reservation-dialog').isVisible(),false);assert.match(await page.locator('#booking-message').textContent(),/not available/);
 assert.match(await page.locator('#availability-conflicts').textContent(),/Room 015.*08:30–08:45/);
 await page.evaluate(()=>window.testStore.set('eventDays/2026-12-07',{bookings:{}}));
 await page.click('#booking-submit');await page.waitForSelector('#reservation-dialog[open]');
 assert.match(await page.locator('#reservation-summary').textContent(),/Include in weekly emailNo/);
 await page.evaluate(()=>window.testStore.set('eventDays/2026-12-07',{bookings:{t1__p03:'competing'}}));
 await page.click('#reservation-dialog [value=confirm]');await page.waitForFunction(()=>!document.getElementById('booking-submit').disabled);
 assert.equal(await page.evaluate(()=>[...window.testStore.keys()].some(key=>key.startsWith('reservations/'))),false);
 assert.match(await page.locator('#availability-conflicts').textContent(),/Teacher One/);
 // Offline/cached data and unconfigured/closed dates never produce free-resource claims or alternatives.
 await page.evaluate(()=>window.testFail=true);await page.click('#refresh-availability');
 await page.waitForFunction(()=>document.getElementById('availability-status').textContent.includes('could not be verified'));
 assert.equal(await page.locator('#availability-alternatives button').count(),0);assert.equal(await page.locator('#slots button').count(),0);
 await page.evaluate(()=>{window.testFail=false;window.testCached=true});await page.click('#refresh-availability');
 await page.waitForFunction(()=>document.getElementById('booking-availability').getAttribute('aria-busy')==='false');
 assert.match(await page.locator('#availability-status').textContent(),/could not be verified/);
 await page.evaluate(()=>{window.testCached=false;window.testStore.set('calendarDays/2026-12-08',{bookingAllowed:false,fetActive:false});});
 await page.evaluate(()=>{document.getElementById('date').value='2026-12-08';document.getElementById('date').dispatchEvent(new Event('change'));});
 await page.waitForFunction(()=>document.getElementById('availability-status').textContent.includes('closed'));
 assert.equal(await page.locator('#availability-alternatives button').count(),0);
 // A slower response for an earlier date cannot overwrite the current selection.
 await page.evaluate(()=>{window.testDelayPath='calendarDays/2026-12-07';document.getElementById('date').value='2026-12-07';document.getElementById('date').dispatchEvent(new Event('change'));});
 await page.waitForFunction(()=>window.testRelease);
 await page.evaluate(()=>{document.getElementById('date').value='2026-12-09';document.getElementById('date').dispatchEvent(new Event('change'));});
 await page.waitForFunction(()=>document.getElementById('availability-status').textContent.includes('available according'));
 await page.evaluate(()=>window.testRelease());
 await page.waitForFunction(()=>document.getElementById('booking-availability').getAttribute('aria-busy')==='false');
 assert.match(await page.locator('#booking-summary-selection').textContent(),/9 December 2026/);
 assert.match(await page.locator('#availability-status').textContent(),/available according/);
 await page.evaluate(()=>{window.scrollTo(0,0);return new Promise(requestAnimationFrame)});await page.screenshot({path:'/tmp/booking-usability-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile has no horizontal overflow');
 await page.locator('#title').focus();
 assert(await page.locator('#booking-live-summary').evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<innerHeight}),'summary remains visible while filling details');
 await page.screenshot({path:'/tmp/booking-usability-mobile.png'});
 // A direct make-up reservation must include the same complete snapshot in
 // its audit and teacher notice; the rules compare it with the saved booking.
 await page.setViewportSize({width:1360,height:950});
 await page.selectOption('#event-type','Zëvendësim i mësimit');
 await page.selectOption('#replacement-course','Political science');
 await page.fill('#replacement-date','2026-12-07');
 await page.selectOption('#replacement-lesson-type','lecture');
 await page.selectOption('#replacement-course-type','obligatory');
 await page.selectOption('#from','p03');await page.selectOption('#through','p11');
 await page.locator('#notification-options > summary').click();
 await page.fill('#student-emails','student@student.uni-pr.edu');
 await page.click('#booking-submit');await page.waitForSelector('#reservation-dialog[open]');
 await page.click('#reservation-dialog [value=confirm]');
 await page.waitForFunction(()=>!document.getElementById('booking-submit').disabled);
 assert.match(await page.locator('#booking-message').textContent(),/created successfully/);
 const saved=await page.evaluate(()=>[...window.testStore.entries()].find(([path])=>path.startsWith('reservations/')));
 assert(saved,'the make-up reservation was saved');
 const [path,booking]=saved,id=path.split('/')[1];
 assert.equal(booking.periodIds.length,9);
 assert(booking.createdAt,'the reservation has a creation timestamp');
 for(const path of [`activityEvents/${id}__created`,`teacherNotifications/${id}__created`,`studentNotifications/${id}`]){
  const snapshot=await page.evaluate(path=>window.testStore.get(path).booking,path);
  assert.deepEqual(snapshot,booking,`${path} contains the complete reservation including createdAt`);
 }
 const {ownerUid,studentEmails,...publicBooking}=booking;
 assert.deepEqual(await page.evaluate(path=>window.testStore.get(path),`publicBookings/${id}`),publicBooking,'publication excludes private owner and student addresses');
 assert.deepEqual(errors,[]);
 console.log('Booking usability passed: labels, ordered form, live summary, room/time alternatives, participant conflicts, stale responses, offline/closed dates, preflight and transaction races, mobile layout, complete creation snapshots and publication privacy.');
}finally{await browser.close();}
