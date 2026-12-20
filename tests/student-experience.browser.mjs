import {authorizeStudentFixture} from './fixtures/student-session.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
let revision=0;
const times=Array.from({length:12},(_,i)=>String(8+Math.floor(i/4)).padStart(2,'0')+':'+String(i%4*15).padStart(2,'0'));
function events(){return [{title:'Psikologji edukimi',room:revision?'Salla 127':'Salla 014',teacher:'Teacher One',group:'Group 1',start:0,end:2,day:0},{title:'Course Two',room:'Salla 102',teacher:'Teacher Two',group:'Group 2',start:2,end:4,day:0},{title:'Course Three',room:'Salla 014',teacher:'Teacher One',group:'Group 1',start:4,end:6,day:revision?1:0}];}
function html(kind){
 const names=kind==='rooms'?['Salla 014','Salla 102','Salla 127']:kind==='teachers'?['Teacher One','Teacher Two']:['Group 1 Automatic Subgroup','Group 2 Automatic Subgroup'];
 return names.map((name,index)=>{const selected=events().filter(e=>kind==='rooms'?e.room===name:kind==='teachers'?e.teacher===name:name.startsWith(e.group+' '));
  return '<table id="table_'+(index+1)+'"><caption><span class="name">'+name+'</span></caption><thead><tr>'+times.map(t=>'<th class="xAxis">'+t+'</th>').join('')+'</tr></thead><tbody>'+['E hënë','E martë','E mërkurë','E enjte','E premte'].map((day,d)=>{
   let cells='';for(let i=0;i<12;){const event=selected.find(e=>e.day===d&&e.start===i);if(event){cells+='<td colspan="'+(event.end-event.start)+'"><span class="subject">'+event.title+'</span><span class="teacher">'+event.teacher+'</span><span class="studentsset">'+event.group+'</span><span class="room">'+event.room+'</span><span class="activitytag">Ligjërata</span></td>';i=event.end;}else{cells+='<td class="empty"></td>';i++;}}
   return '<tr><th class="yAxis">'+day+'</th>'+cells+'</tr>';
  }).join('')+'</tbody></table>';
 }).join('');
}
function bookingModule(){return `export function connectBookings(config,onDate,report){
 window.report=report;window.connectionSelects=0;onDate(date=>{
  window.connectionSelects++;const monday=new Date(date+'T12:00Z');monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);
  const days=Object.fromEntries(Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setUTCDate(d.getUTCDate()+i);return [d.toISOString().slice(0,10),{fetActive:true,bookingAllowed:true}]}));
  if(${revision}>0&&days['2026-12-07'])days['2026-12-07'].cancelledClasses={'class-2':{class:{subject:'Course Two',start:'08:30',end:'09:00',room:'Salla 102',teachers:['Teacher Two'],groups:['Group 2 Automatic Subgroup']},reason:'Department decision'}};
  const booking={id:'seminar',title:'Seminar i ri',date:'2026-12-08',room:'Salla 014',slots:[{start:'08:30',end:'09:00'}],teachers:['Teacher One'],groups:['Group 1'],groupNames:['Group 1 Automatic Subgroup'],eventType:'Panel',mode:'physical',createdAt:{seconds:1796620000}};
  const ready={status:'ready',date,day:days[date],days,rooms:[{name:'Salla 014'},{name:'Salla 102'},{name:'Salla 127'}],rows:${revision}>0&&days[booking.date]?[booking]:[]};window.publicReady=ready;report(ready);
 });}`;}
async function setup(page){
 await page.clock.setFixedTime(new Date('2026-12-07T07:05:00Z'));
 await page.route('https://student.test/**',route=>{
  const path=new URL(route.request().url()).pathname.slice(1)||'index.html';let body,type='text/javascript';
  if(path==='public-bookings.js')body=bookingModule();else if(path==='staff-navigation.js')body='export async function connectStaffNavigation(){}';
  else if(/^WinterF_.*_days_vertical.html$/.test(path)){body=html(path.includes('teachers')?'teachers':path.includes('subgroups')?'subgroups':'rooms');type='text/html';}
  else if(existsSync('public-schedule/'+path)){body=readFileSync('public-schedule/'+path);type=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/javascript';}
  else return route.abort();return route.fulfill({body,contentType:type});
 });await page.route('https://static.cloudflareinsights.com/**',route=>route.abort());
}
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await setup(page);
 await authorizeStudentFixture(page);
 await page.goto('https://student.test/#orari/im');await page.waitForSelector('#mainContent:not([hidden])');
 for(const name of ['Group 1','Group 2','Teacher One','Salla 014']){
  await page.click('[data-personal-kind='+(name.startsWith('Group')?'subgroups':name.startsWith('Teacher')?'teachers':'rooms')+']');
  await page.fill('#scheduleSearch',name);await page.locator('#scheduleSearchResults > li').filter({has:page.locator('strong',{hasText:name})}).first().locator('[data-add-selection]').click();
 }
 await page.fill('#scheduleSearch','');
 await page.click('#showPersonalAgenda');assert.equal(await page.locator('#selectedTitle').textContent(),'Java ime');assert.equal(await page.locator('#navPersonal').getAttribute('aria-current'),'page');assert.match(await page.url(),/#orari\/im$/);
 assert.equal(await page.locator('#weekBody .event').count(),3,'the same class in group, teacher and room is shown once');
 await page.click('#viewList');assert.equal(await page.locator('#agendaView .agenda-entry').count(),3);
 assert.equal(await page.locator('#scheduleChangesList > li').count(),0);
 assert.match(await page.locator('#scheduleChangesStatus').textContent(),/u ruajt për herë të parë/);
 const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('faculty-schedule-observations-v1')));assert.equal(stored.entries[0].events.length,3);
 const subscriptions=await page.evaluate(()=>window.connectionSelects);
 // Academic search is independent of category; keyboard selection opens a labelled result.
 await page.click('#navSchedules');await page.fill('#scheduleSearch','127');await page.waitForSelector('#scheduleSearchResults button');assert.match(await page.locator('#scheduleSearchResults button').first().textContent(),/Salla 127.*Sallë/);
 assert.equal(await page.locator('#scheduleSearchResults').evaluate(e=>getComputedStyle(e).listStyleType),'none');assert.equal(await page.locator('#scheduleSearchResults button').first().evaluate(e=>getComputedStyle(e).textAlign),'left');
 await page.locator('#scheduleSearch').press('ArrowDown');await page.keyboard.press('Enter');assert.equal(await page.locator('#entity').inputValue(),'Salla 127');
 for(const [query,kind,name] of [['Teacher One','teachers','Teacher One'],['Group 2','subgroups','Group 2 Automatic Subgroup']]){
  await page.fill('#scheduleSearch',query);await page.locator('#scheduleSearchResults button').first().click();assert.equal(await page.locator('#category').inputValue(),kind);assert.equal(await page.locator('#entity').inputValue(),name);
 }
 await page.fill('#scheduleSearch','psikologji edukimi');assert.match(await page.locator('#scheduleSearchResults button').first().textContent(),/Psikologji edukimi.*Lëndë/);await page.locator('#scheduleSearch').press('Enter');await page.waitForSelector('#detailDialog[open]');assert.equal(await page.locator('#modalTitle').textContent(),'Psikologji edukimi');
 const originalActivityURL=page.url();await page.click('#closeDialog');assert.equal(await page.evaluate(()=>window.connectionSelects),subscriptions,'saving, combining and searching do not request another week');
 // A confirmed revisit sees all four kinds of change from locally recorded data.
 revision=1;await page.goto('https://student.test/#orari/im');await page.waitForSelector('#scheduleChangesList > li');
 assert.equal(await page.locator('#navPersonal').getAttribute('aria-current'),'page');assert.equal(await page.locator('#agendaView .agenda-entry').count(),4);
 assert.equal(await page.locator('#scheduleChangesList > li').count(),4);assert.equal(await page.locator('#scheduleChanges').evaluate(e=>e.open),true);
 const changes=await page.locator('#scheduleChangesList').textContent();for(const value of ['Salla u ndryshua','Mësimi u anulua','Orari u ndryshua','Aktivitet i ri','Më parë','Tani','Department decision'])assert(changes.includes(value),value);
 const roomChange=page.locator('#scheduleChangesList > li').filter({has:page.getByRole('heading',{name:'Salla u ndryshua',exact:true})});assert.match(await roomChange.textContent(),/Salla 014.*→.*Salla 127/);
 const roomLink=await roomChange.getByRole('link').getAttribute('href');assert.match(roomLink,/date=2026-12-07/);assert.match(roomLink,/activity=/);
 // A visitor can leave the comparison collapsed and return without losing it.
 await page.locator('#scheduleChanges').evaluate(e=>e.open=false);
 await page.reload();await page.waitForSelector('#scheduleChangesList > li');
 assert.equal(await page.locator('#scheduleChangesList > li').count(),4);
 assert.match(await roomChange.textContent(),/Salla 014.*→.*Salla 127/);
 await roomChange.getByRole('link').click();await page.waitForSelector('#detailDialog[open]');assert.match(await page.locator('#modalDetails').textContent(),/Salla 127/);await page.click('#closeDialog');
 const beforeFailure=await page.evaluate(()=>localStorage.getItem('faculty-schedule-observations-v1'));
 await page.evaluate(()=>window.report({status:'error',message:'Offline',rows:[],days:{}}));assert.equal(await page.locator('#scheduleChangesList > li').count(),0);assert.match(await page.locator('#scheduleChangesStatus').textContent(),/Të dhënat e paplota/);assert.equal(await page.evaluate(()=>localStorage.getItem('faculty-schedule-observations-v1')),beforeFailure);
 await page.evaluate(()=>window.report(window.publicReady));await page.waitForSelector('#scheduleChangesList > li');assert.equal(await page.locator('#scheduleChangesList > li').count(),4);
 await page.selectOption('#languagePicker','en');assert.match(await page.locator('#scheduleChanges > summary').textContent(),/Changes since your last visit/);assert.match(await page.locator('#scheduleChangesList').textContent(),/Room changed|Class cancelled/);
 await page.setViewportSize({width:390,height:844});await page.click('[data-personal-kind=course]');await page.fill('#scheduleSearch','Psikologji');assert.match(await page.locator('#scheduleSearchResults').textContent(),/Course/);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:'/tmp/fet-student-experience-mobile.png',fullPage:true});
 await page.getByRole('button',{name:'Mark as read',exact:true}).click();assert.equal(await page.locator('#scheduleChangesList > li').count(),0);
 await page.goto(roomLink);await page.waitForSelector('#detailDialog[open]');assert.match(await page.locator('#modalTitle').textContent(),/edukimi/);assert.match(await page.locator('#modalDetails').textContent(),/Room 127/);await page.click('#closeDialog');
 // Old activity links fail visibly instead of fabricating an event at an obsolete room.
 await page.goto(originalActivityURL);await page.waitForSelector('#mainContent:not([hidden])');await page.waitForFunction(()=>document.getElementById('savedFeedback').textContent.includes('not in the selected week'));assert.equal(await page.locator('#detailDialog').evaluate(e=>e.open),false);
 await page.click('#navPersonal');await page.click('#nextWeek');assert.equal(new URL(page.url()).searchParams.get('date'),'2026-12-14');assert.equal(await page.locator('#scheduleChangesList > li').count(),0,'a previously unseen week has its own baseline');
 await page.locator('#savedSchedules .saved-schedule').filter({hasText:'Group 2'}).getByRole('button',{name:'Remove Group 2 Automatic Subgroup',exact:true}).click();assert.equal(await page.locator('#scheduleChangesList > li').count(),0,'removing a saved schedule does not claim its classes were cancelled');
 assert.deepEqual(errors,[]);
 // localStorage may be blocked; in-memory selections and the agenda still work.
 const blocked=await browser.newPage({viewport:{width:390,height:844}}),blockedErrors=[];blocked.on('pageerror',e=>blockedErrors.push(e.message));await setup(blocked);await authorizeStudentFixture(blocked);
 await blocked.addInitScript(()=>{Storage.prototype.getItem=()=>{throw Error('storage blocked')};Storage.prototype.setItem=()=>{throw Error('storage blocked')};});
 await blocked.goto('https://student.test/#orari/im');await blocked.waitForSelector('#mainContent:not([hidden])');await blocked.click('[data-personal-kind=subgroups]');await blocked.fill('#scheduleSearch','Group 1');await blocked.locator('#scheduleSearchResults [data-add-selection]').first().click();await blocked.click('#showPersonalAgenda');assert(await blocked.locator('#agendaView .agenda-entry').count()>0);assert.match(await blocked.locator('#scheduleChangesStorage').textContent(),/nuk mund të ruhet/);assert.deepEqual(blockedErrors,[]);
 console.log('Student experience passed: deduplicated personal week, persistent comparisons, cancellation/room/time/new-activity changes, offline protection, acknowledgement, search and keyboard navigation, activity deep links, week/selection isolation, English, mobile and blocked storage.');
}finally{await browser.close();}
