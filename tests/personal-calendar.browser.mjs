import {authorizeStudentFixture} from './fixtures/student-session.mjs';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
let revision=0;
const times=Array.from({length:12},(_,i)=>String(8+Math.floor(i/4)).padStart(2,'0')+':'+String(i%4*15).padStart(2,'0'));
function events(){return [{title:'Psikologji edukimi',room:revision?'Salla 127':'Salla 014',teacher:'Teacher One',group:'Group 1',start:0,end:2,day:0},{title:'Course Two',room:'Salla 102',teacher:'Teacher Two',group:'Group 2',start:1,end:3,day:0},{title:'Course Three',room:'Salla 014',teacher:'Teacher One',group:'Group 1',start:4,end:6,day:revision?1:0}];}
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
  const booking={id:'seminar',title:'Seminar i ri',date:'2026-12-08',room:'Salla 014',slots:[{start:'08:30',end:'09:00'}],teachers:['Teacher One'],groups:['Group 1'],groupNames:['Group 1 Automatic Subgroup'],eventType:'Panel',mode:'physical',createdAt:{seconds:1796620000}};
  const ready={status:'ready',date,day:days[date],days,rooms:[{name:'Salla 014'},{name:'Salla 102'},{name:'Salla 127'}],rows:days[booking.date]?[booking]:[]};window.publicReady=ready;report(ready);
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
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await setup(page);
 await authorizeStudentFixture(page);
 await page.goto('https://student.test/#orari/im');await page.waitForSelector('#mainContent:not([hidden])');
 assert.equal(await page.locator('.navigation').count(),0);
 assert.equal(await page.locator('.rail-links a').first().textContent(),'Udhëzuesi');
 assert.equal(await page.locator('#navPersonal').getAttribute('aria-current'),'page');
 assert.equal(await page.locator('#navSchedules').textContent(),'Kalendari akademik');
 assert.equal(await page.locator('#academicFilters').isVisible(),false);assert.equal(await page.locator('#personalSchedules').isVisible(),false);
 assert.equal(await page.locator('#personalSetup').isVisible(),true);assert.equal(await page.locator('#personalEmpty').isVisible(),true);assert.equal(await page.locator('#scheduleResults').isVisible(),false);assert.equal(await page.locator('#scheduleSearchPanel').isVisible(),false);
 assert.match(await page.locator('.personal-intro').textContent(),/Vetëm pasi t’i shtoni/);
 await page.screenshot({path:'/tmp/fet-personal-empty-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/fet-personal-empty-mobile.png',fullPage:true});await page.setViewportSize({width:1440,height:1000});
 await page.click('[data-personal-kind=activity]');assert.equal(await page.locator('#personalReservationWeek').isVisible(),true);assert.equal(await page.locator('#scheduleResults').isVisible(),false);
 await page.fill('#personalReservationDate','2026-12-14');assert.match(await page.locator('#scheduleSearchStatus').textContent(),/Nuk ka rezervime/);
 await page.fill('#personalReservationDate','2026-12-07');
 await page.click('[data-personal-kind=subgroups]');assert.equal(await page.locator('#scheduleSearchResults > li').count(),2);assert.equal(await page.locator('#scheduleResults').isVisible(),false);
 await page.selectOption('#languagePicker','en');assert.match(await page.locator('.personal-intro').textContent(),/First choose/);assert.match(await page.locator('#personalEmpty').textContent(),/still empty/);await page.selectOption('#languagePicker','sq');
 assert.equal(await page.locator('#weekBody .event').count(),0);
 const add=async(name)=>{
  const kind=name.startsWith('Group')?'subgroups':name.startsWith('Teacher')?'teachers':name.startsWith('Salla')?'rooms':name==='Seminar i ri'?'activity':'course';await page.click('[data-personal-kind='+kind+']');
  await page.fill('#scheduleSearch',name);
  const result=page.locator('#scheduleSearchResults > li').filter({has:page.locator('strong',{hasText:name})}).first();
  await result.locator('[data-add-selection]').click();
 };
 await add('Psikologji edukimi');assert.equal(await page.locator('#personalEmpty').isVisible(),false);assert.equal(await page.locator('#scheduleResults').isVisible(),true);assert.equal(await page.locator('#weekBody .event').count(),1,'one class does not subscribe to all its group or teacher classes');
 await add('Course Two');assert.equal(await page.locator('#weekBody .event').count(),2,'overlapping individual classes are accepted');
 const positions=await page.locator('#weekBody .event').evaluateAll(items=>items.map(e=>({left:e.getBoundingClientRect().left,width:e.getBoundingClientRect().width})));
 assert.notEqual(positions[0].left,positions[1].left,'overlaps occupy separate lanes');
 await add('Group 1');await add('Teacher Two');await add('Salla 102');
 assert.equal(await page.locator('#savedSchedules .saved-schedule').count(),5);
 assert.equal(await page.locator('#weekBody .event').count(),4,'whole schedules and individual classes deduplicate');
 await add('Seminar i ri');assert.equal(await page.locator('#weekBody .event').count(),4);
 await page.reload();await page.waitForSelector('#weekBody .event');
 assert.equal(await page.locator('#savedSchedules .saved-schedule').count(),6);assert.equal(await page.locator('#weekBody .event').count(),4);
 const subscriptions=await page.evaluate(()=>window.connectionSelects);
 const stored=await page.evaluate(()=>localStorage.getItem('faculty-saved-schedules-v1'));
 await page.click('#navSchedules');assert.equal(await page.locator('#navSchedules').getAttribute('aria-current'),'page');
 assert.equal(await page.locator('#personalSchedules').isVisible(),false);assert.equal(await page.locator('#scheduleChanges').isVisible(),false);assert.equal(await page.locator('#saveSchedule').isVisible(),false);
 assert.deepEqual(await page.locator('#category option').evaluateAll(items=>items.map(e=>e.value)),['subgroups','teachers','rooms','reservations']);
 await page.fill('#scheduleSearch','Psikologji edukimi');assert.equal(await page.locator('[data-add-selection]').count(),0);
 await page.locator('#scheduleSearchResults button').first().click();await page.waitForSelector('#detailDialog[open]');
 assert.equal(await page.locator('#saveActivity').isVisible(),false);await page.click('#closeDialog');
 assert.equal(await page.evaluate(()=>localStorage.getItem('faculty-saved-schedules-v1')),stored,'academic browsing does not customize the personal schedule');
 await page.selectOption('#category','teachers');await page.selectOption('#entity','Teacher Two');
 await page.click('#navPersonal');assert.equal(await page.locator('#weekBody .event').count(),4);assert.equal(await page.locator('#selectedTitle').textContent(),'Java ime');
 await page.click('#navSchedules');assert.equal(await page.locator('#entity').inputValue(),'Teacher Two');await page.click('#navPersonal');
 assert.equal(await page.evaluate(()=>window.connectionSelects),subscriptions,'switching tabs and adding selections creates no extra weekly subscriptions');
 // Removing whole schedules keeps independently selected activities.
 for(const name of ['Group 1 Automatic Subgroup','Teacher Two','Salla 102'])await page.locator('#savedSchedules').getByRole('button',{name:'Hiqni '+name,exact:true}).click();
 assert.equal(await page.locator('#weekBody .event').count(),3);assert.equal(await page.locator('#savedSchedules .saved-schedule').count(),3);
 await page.click('#nextWeek');assert.equal(await page.locator('#weekBody .event').count(),2,'teaching recurs weekly while reservations retain their date');
 await page.click('#previousWeek');assert.equal(await page.locator('#weekBody .event').count(),3);
 // The activity details offer individual selection only inside My schedule.
 await page.locator('#weekBody .event').filter({hasText:'Course Two'}).click();await page.waitForSelector('#detailDialog[open]');
 assert.equal(await page.locator('#saveActivity').textContent(),'Hiqeni nga orari im');await page.click('#saveActivity');await page.click('#closeDialog');
 assert.equal(await page.locator('#weekBody .event').count(),2);
 await page.click('[data-personal-kind=course]');await page.fill('#scheduleSearch','Course Two');await page.locator('#scheduleSearchResults button').first().click();
 await page.waitForSelector('#detailDialog[open]');assert.equal(await page.locator('#saveActivity').textContent(),'Shtoni në orarin tim');await page.click('#saveActivity');await page.click('#closeDialog');
 assert.equal(await page.locator('#weekBody .event').count(),3);
 // Room edits follow the selected class and are retained in the changes section.
 revision=1;await page.reload();await page.waitForSelector('#scheduleChangesList > li');
 assert.match(await page.locator('#scheduleChangesList').textContent(),/Salla 014.*→.*Salla 127/s);
 await page.waitForSelector('#mainContent:not([hidden])');if(await page.locator('#detailDialog').evaluate(e=>e.open))await page.click('#closeDialog');await page.click('[data-personal-kind=course]');await page.fill('#scheduleSearch','Psikologji edukimi');assert.equal(await page.locator('#scheduleSearchResults [data-add-selection]').isDisabled(),true,'an edited class cannot be added twice');
 await page.selectOption('#languagePicker','en');assert.equal(await page.locator('#navSchedules').textContent(),'Academic calendar');assert.equal(await page.locator('#navPersonal').textContent(),'My schedule');
 assert.equal(await page.locator('#pageTitle').textContent(),'My schedule');
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:'/tmp/fet-personal-calendar-mobile.png',fullPage:true});
 await page.click('#navSchedules');assert.equal(await page.locator('#pageTitle').textContent(),'Academic calendar');
 assert.equal(await page.locator('#entity').inputValue(),'Group 1 Automatic Subgroup','academic calendar starts from its own schedule after reload');
 await page.click('#navPersonal');await page.click('#viewList');assert.equal(await page.locator('#agendaView .agenda-entry').count(),3);
 assert.deepEqual(errors,[]);
 const blocked=await browser.newPage(),blockedErrors=[];blocked.on('pageerror',e=>blockedErrors.push(e.message));await setup(blocked);await authorizeStudentFixture(blocked);
 await blocked.addInitScript(()=>{Storage.prototype.getItem=()=>{throw Error('blocked')};Storage.prototype.setItem=()=>{throw Error('blocked')};});
 await blocked.goto('https://student.test/#orari/im');await blocked.waitForSelector('#mainContent:not([hidden])');await blocked.click('[data-personal-kind=course]');await blocked.fill('#scheduleSearch','Course Two');await blocked.locator('#scheduleSearchResults [data-add-selection]').click();
 assert.equal(await blocked.locator('#weekBody .event').count(),1);assert.match(await blocked.locator('#savedFeedback').textContent(),/nuk lejon ruajtjen/);assert.deepEqual(blockedErrors,[]);await blocked.locator('#savedSchedules').getByRole('button',{name:'Hiqni Course Two',exact:true}).click();assert.equal(await blocked.locator('#personalEmpty').isVisible(),true);assert.equal(await blocked.locator('#scheduleResults').isVisible(),false);assert.equal(await blocked.locator('#scheduleChanges').isVisible(),false);
 console.log('Personal calendar passed: separate tabs, academic browsing without customization, individual classes and reservations, groups/teachers/rooms, overlaps, deduplication, persistence, recurring teaching, dated bookings, room changes, removal, mobile, English, blocked storage and unchanged listener counts.');
}finally{await browser.close();}
