import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {decodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
const fixture=readFileSync('tests/student-experience.browser.mjs','utf8');
const {setup}=new Function('readFileSync','existsSync',fixture.slice(fixture.indexOf('let revision=0;'),fixture.indexOf('const browser='))+'return {setup};')(readFileSync,existsSync);
const accountModule=`
let user={uid:'ana',email:'ana@student.uni-pr.edu',emailVerified:true};const watchers=new Set();window.reads=0;window.fail=false;
const stamp={seconds:1},regular=JSON.stringify({kind:'subgroups',name:'Existing teaching group'});
window.records=new Map(JSON.parse(localStorage.getItem('test-email-records')||'null')||[['ana',{email:user.email,active:true,selections:{[regular]:stamp},createdAt:stamp,updatedAt:stamp}]]);
const persist=()=>localStorage.setItem('test-email-records',JSON.stringify([...records]));
const api={currentUser:()=>user,watch:cb=>{watchers.add(cb);queueMicrotask(()=>cb(user));return()=>watchers.delete(cb);},login:async()=>user,logout:async()=>{user=null;for(const cb of watchers)await cb(null);},timestamp:()=>({seconds:3}),read:async uid=>{window.reads++;return records.get(uid)||null;},resolve:async item=>item,
save:async(uid,data)=>{if(window.fail)throw Error('offline');records.set(uid,data);persist();},stop:async uid=>{records.set(uid,{...records.get(uid),active:false,selections:{}});persist();}};
export const connectStudentAccount=async()=>api;
`;
const bookings=`export async function connectBookings(config,onDate,report){onDate(date=>{
const monday=new Date(date+'T12:00:00Z');monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);const dates=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setUTCDate(d.getUTCDate()+i);return d.toISOString().slice(0,10)});
const base={date:'2027-02-11',room:'Salla 014',teachers:['Teacher One'],slots:[{start:'08:00',end:'08:30'}],eventType:'Provim',mode:'physical',groupIds:['eg_16','eg_17'],groups:['Psikologji-1BA','Psikologji-2BA'],groupNames:[]};
const rows=[{...base,id:'shared-exam',title:'Statistics exam'},{...base,id:'other-exam',title:'Second year exam',groupIds:['eg_17'],groups:['Psikologji-2BA'],slots:[{start:'08:30',end:'09:00'}]}].filter(row=>dates.includes(row.date));
report({status:'ready',date,day:{bookingAllowed:true,fetActive:false},days:Object.fromEntries(dates.map(date=>[date,{bookingAllowed:true,fetActive:false}])),rows,rooms:[{name:'Salla 014'}]});});return()=>{};}`;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1360,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await setup(page);
 await page.route('**/student-account.js',route=>route.fulfill({body:accountModule,contentType:'text/javascript'}));
 await page.route('**/public-bookings.js',route=>route.fulfill({body:bookings,contentType:'text/javascript'}));
 await page.goto('https://student.test/?date=2027-02-08#orari/im');await page.waitForSelector('#mainContent:not([hidden])');assert.equal(await page.evaluate(()=>reads),0);
 await page.click('[data-personal-kind=exams]');assert.equal(await page.locator('#studentSearchHeading').textContent(),'Zgjidhni grupet e provimeve');assert.equal(await page.locator('#studentExamGroup').count(),0,'there is no separate exam dropdown');
 await page.fill('#scheduleSearch','Psikologji-1BA');const result=page.locator('#scheduleSearchResults > li');assert.equal(await result.count(),1);const add=result.locator('[data-add-selection]');assert.equal(await add.isDisabled(),false);await add.click();assert.equal(await add.isDisabled(),true);
 const item={kind:'exams',name:'Psikologji-1BA',groupId:'eg_16'};assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('faculty-saved-schedules-v1'))),[item]);assert.match(await page.locator('#savedSchedules').textContent(),/Provimet · Psikologji-1BA/);assert.equal(await page.locator('#weekBody .event').count(),1);assert.match(await page.locator('#weekBody').textContent(),/Statistics exam/);assert.equal(await page.evaluate(()=>reads),0,'checkmark selection stays local, like the other cards');
 await page.reload();await page.waitForSelector('#mainContent:not([hidden])');assert.equal(await page.locator('#weekBody .event').count(),1);await page.click('[data-personal-kind=exams]');await page.fill('#scheduleSearch','Psikologji-1BA');assert(await page.locator('#scheduleSearchResults [data-add-selection]').isDisabled(),'saved exam cohorts survive reload');
 await page.click('[data-personal-kind=teachers]');await page.fill('#scheduleSearch','Teacher One');await page.locator('#scheduleSearchResults [data-add-selection]').click();assert.equal(await page.locator('#weekBody .event').count(),2,'teacher and exam selections deduplicate their shared exam');
 await page.locator('#studentEmailSubscriptions > summary').click();await page.waitForFunction(()=>document.querySelector('#studentEmailSubscriptions').dataset.subscriptionState==='active');
 await page.locator('#studentEmailChoices').getByText('Provimet · Psikologji-1BA',{exact:true}).click();await page.locator('#studentEmailChoices').getByText('Teacher One',{exact:true}).click();await page.click('#studentEmailSave');await page.waitForFunction(()=>Object.keys(records.get('ana').selections).length===3);
 const selected=await page.evaluate(()=>records.get('ana').selections);assert.equal(selected[JSON.stringify({kind:'subgroups',name:'Existing teaching group'})].seconds,1);assert.equal(selected[JSON.stringify(item)].seconds,3);
 await page.getByRole('button',{name:'Hiqni Teacher One',exact:true}).click();await page.locator('#personalCalendarConnection > summary').click();await page.click('#preparePersonalCalendar');await page.waitForSelector('#personalGoogleCalendar:not([hidden])');const calendar=new URL(await page.locator('#personalGoogleCalendar').getAttribute('href'));assert.deepEqual(decodeCalendarProfile(calendar.searchParams.get('schedule')).selections,[{kind:'exam',id:'eg_16'}]);
 await page.click('[data-personal-kind=exams]');await page.fill('#scheduleSearch','Psikologji-2BA');await page.locator('#scheduleSearchResults [data-add-selection]').click();assert.equal(await page.locator('#weekBody .event').count(),2,'the combined exam appears once across both selected cohorts');
 await page.selectOption('#languagePicker','en');assert.equal(await page.locator('#studentSearchHeading').textContent(),'Choose exam groups');await page.screenshot({path:'/tmp/fet-unified-exams-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/fet-unified-exams-mobile.png',fullPage:true});
 await page.evaluate(()=>window.fail=true);await page.locator('#studentEmailChoices').getByText('Exams · Psikologji-2BA',{exact:true}).click();await page.click('#studentEmailSave');await page.waitForFunction(()=>!document.querySelector('#studentEmailSave').disabled);assert.equal(await page.evaluate(()=>Object.keys(records.get('ana').selections).length),3);
 await page.evaluate(()=>window.fail=false);await page.click('#studentEmailStop');await page.waitForFunction(()=>records.get('ana').active===false);assert.equal(await page.locator('#savedSchedules .saved-schedule').count(),2,'stopping email preserves local schedules');assert.deepEqual(errors,[]);
 console.log('Shared exam selection browser checks passed: searchable groups, identical checkmarks, persistence, combined week, deduplication, shared email choices, start times, portable calendar links, English, mobile, failed saves and stopping notifications.');
}finally{await browser.close();}
