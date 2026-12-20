import {authorizeStudentFixture} from './fixtures/student-session.mjs';
import {readFileSync,existsSync} from 'node:fs';import {createRequire} from 'node:module';import assert from 'node:assert/strict';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
const times=Array.from({length:8},(_,i)=>String(8+Math.floor(i/4)).padStart(2,'0')+':'+String(i%4*15).padStart(2,'0'));
const events=[{title:'Course One',room:'Salla 014',teacher:'Teacher One',group:'Group 1',start:0,end:2},{title:'Course Two',room:'Salla 102',teacher:'Teacher Two',group:'Group 2',start:2,end:4}];
function html(kind){
 const names=kind==='rooms'?['Salla 014','Salla 102','Salla 127']:kind==='teachers'?['Teacher One','Teacher Two']:['Group 1 Automatic Subgroup','Group 2 Automatic Subgroup'];
 return names.map((name,index)=>{const selected=events.filter(e=>kind==='rooms'?e.room===name:kind==='teachers'?e.teacher===name:name.startsWith(e.group+' '));
  return '<table id="table_'+(index+1)+'"><caption><span class="name">'+name+'</span></caption><thead><tr>'+times.map(t=>'<th class="xAxis">'+t+'</th>').join('')+'</tr></thead><tbody>'+['E hënë','E martë','E mërkurë','E enjte','E premte'].map((day,d)=>{
   let cells='';for(let i=0;i<8;){const event=d===0&&selected.find(e=>e.start===i);if(event){cells+='<td colspan="'+(event.end-event.start)+'"><span class="subject">'+event.title+'</span><span class="teacher">'+event.teacher+'</span><span class="studentsset">'+event.group+'</span><span class="room">'+event.room+'</span></td>';i=event.end;}else{cells+='<td class="empty"></td>';i++;}}
   return '<tr><th class="yAxis">'+day+'</th>'+cells+'</tr>';
  }).join('')+'</tbody></table>';
 }).join('');
}
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date('2026-12-07T07:05Z'));
 await page.route('https://saved.test/**',route=>{const path=new URL(route.request().url()).pathname.slice(1)||'index.html';let body,type='text/javascript';
  if(path==='public-bookings.js')body=`export function connectBookings(config,onDate,report){window.report=report;onDate(date=>{window.selectedDate=date;report({status:'ready',date,day:{weekday:String(new Date(date+'T12:00Z').getUTCDay()),bookingAllowed:true,fetActive:true},days:{},rooms:[{name:'Salla 014'},{name:'Salla 102'},{name:'Salla 127'}],rows:[]})});}`;
  else if(path==='staff-navigation.js')body='export async function connectStaffNavigation(){}';
  else if(/^WinterF_.*_days_vertical.html$/.test(path)){body=html(path.includes('teachers')?'teachers':path.includes('subgroups')?'subgroups':'rooms');type='text/html';}
  else if(existsSync('public-schedule/'+path)){body=readFileSync('public-schedule/'+path);type=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript';}
  else return route.abort();return route.fulfill({body,contentType:type});
 });await page.route('https://static.cloudflareinsights.com/**',route=>route.abort());
 await authorizeStudentFixture(page);
 await page.goto('https://saved.test/#orari/im');await page.waitForSelector('#mainContent:not([hidden])');
 assert.equal(await page.locator('#personalEmpty').isVisible(),true);await page.click('[data-personal-kind=subgroups]');
 await page.fill('#scheduleSearch','Group 2');await page.locator('#scheduleSearchResults [data-add-selection]').first().click();
 assert.match(await page.locator('#savedSchedules').textContent(),/Group 2/);assert.equal(await page.locator('#savedSchedules .saved-schedule').count(),1);
 await page.click('#viewWeek');await page.goto('https://saved.test/#orari/im');await page.waitForSelector('#mainContent:not([hidden])');
 assert.equal(await page.locator('#selectedTitle').textContent(),'Java ime');assert.equal(await page.locator('#weeklyView').isVisible(),true,'explicit view overrides mobile default');
 await page.goto('https://saved.test/#orari/teachers/Teacher%20One');await page.waitForSelector('#mainContent:not([hidden])');assert.equal(await page.locator('#entity').inputValue(),'Teacher One','deep links override saved default');
 await page.click('#navPersonal');await page.click('[data-personal-kind=teachers]');await page.fill('#scheduleSearch','Teacher One');await page.locator('#scheduleSearchResults [data-add-selection]').first().click();await page.locator('#savedSchedules .saved-schedule').filter({hasText:'Teacher One'}).getByRole('button',{name:'Në krye',exact:true}).click();
 await page.click('#navToday');await page.selectOption('#todayScope','mine');
 assert.match(await page.locator('#todayNow').textContent(),/Course One/);assert.match(await page.locator('#todayUpcoming').textContent(),/Course Two/);
 // Removing a saved group narrows Today without changing the timetable itself.
 await page.click('#navPersonal');await page.locator('#savedSchedules .saved-schedule').filter({hasText:'Group 2'}).getByRole('button',{name:'Hiqni Group 2 Automatic Subgroup',exact:true}).click();
 await page.click('#navToday');assert.doesNotMatch(await page.locator('#todayUpcoming').textContent(),/Course Two/);
 await page.selectOption('#todayScope','all');assert.match(await page.locator('#todayUpcoming').textContent(),/Course Two/);
 await page.click('#navFree');await page.selectOption('#freeStart','0');await page.selectOption('#freeEnd','2');
 const room=page.locator('#roomResults .room-choice').filter({hasText:'Salla 102'});assert.match(await room.textContent(),/39 ulëse/);assert.match(await room.textContent(),/Smartboard: Po/);assert.match(await room.textContent(),/Kërkon miratim/);
 await page.fill('#freeCapacity','999');assert.equal(await page.locator('#roomResults .room-choice').count(),0);assert.match(await page.locator('.room-alternatives').textContent(),/kapacitet ose pajisje të tjera/);
 await page.getByRole('button',{name:'Shfaqni sallat pa filtrat e kapacitetit dhe pajisjeve',exact:true}).click();assert.equal(await page.locator('#freeCapacity').inputValue(),'');assert(await page.locator('#roomResults .room-choice').count()>0);
 // Only room 014 fits 99 seats. Its current class blocks the requested range, so suggest a later one.
 await page.fill('#freeCapacity','99');await page.selectOption('#freeEnd','1');assert.equal(await page.locator('#roomResults .room-choice').count(),0);
 const alternative=page.locator('.room-alternatives button').filter({hasText:'08:30–08:45'});assert.equal(await alternative.count(),1);await alternative.click();assert.equal(await page.locator('#freeStart').inputValue(),'2');assert.equal(await page.locator('#freeEnd').inputValue(),'3');assert.equal(await page.locator('#freeCapacity').inputValue(),'99');assert.match(await page.locator('#roomResults').textContent(),/Salla 014/);
 await page.click('#navSchedules');await page.click('#nextWeek');assert.notEqual(await page.evaluate(()=>window.selectedDate),'2026-12-07');await page.click('#thisWeek');assert.equal(await page.evaluate(()=>window.selectedDate),'2026-12-07');
 await page.selectOption('#languagePicker','en');assert.equal(await page.locator('#savedHeading').textContent(),'Your selections');assert.equal(await page.locator('#thisWeek').textContent(),'This week');assert.match(await page.locator('#savedSchedules').textContent(),/Move to top/);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/fet-saved-schedules-mobile.png',fullPage:true});assert.deepEqual(errors,[]);
 console.log('Saved schedules passed: favourites, default schedule, deep links, Today filters, view preference, enriched room results, explicit filter relaxation, later slots, This week, languages and mobile layout.');
}finally{await browser.close();}
