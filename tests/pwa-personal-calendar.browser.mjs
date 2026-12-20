import {authorizeStudentFixture} from './fixtures/student-session.mjs';
import {createServer} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,join,extname} from 'node:path';
import assert from 'node:assert/strict';
import {personalConnectionPage} from '../calendar-sync/personal-page.js';
import {encodeCalendarProfile,decodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
const fixtureRoot=process.env.PUBLIC_FIXTURES_DIR||'/tmp/fet-pwa-release/filozofiku.github.io',root=resolve('public-schedule');
const source=JSON.parse(readFileSync(process.env.PUBLIC_SOURCE_FIXTURE||'/tmp/fet-personal-sources.json','utf8'));
const config={endpoint:'https://script.google.com/macros/s/test-feed/exec',syncEndpoint:'https://script.google.com/macros/s/test-sync/exec'};
const encode=v=>typeof v==='string'?{stringValue:v}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([key,value])=>[key,encode(value)]))}};
const profile={version:1,selections:[{kind:'teacher',id:Object.keys(source.catalog.teachers)[0]}]},token=encodeCalendarProfile(profile);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
const server=createServer((request,response)=>{
 const path=new URL(request.url,'http://localhost').pathname,relative=path==='/'?'index.html':path.slice(1);
 let body,type=types[extname(relative)]||'text/plain';
 if(path==='/public-bookings.js')body=`export function connectBookings(config,onDate,report){onDate(date=>{const d=new Date(date+'T12:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);const days=Object.fromEntries(Array.from({length:7},(_,i)=>{const day=new Date(d);day.setUTCDate(day.getUTCDate()+i);return [day.toISOString().slice(0,10),{fetActive:true,bookingAllowed:true}]}));report({status:'ready',date,days,rows:[],rooms:[]});});}`;
 else if(path==='/staff-navigation.js')body='export async function connectStaffNavigation(){}';
 else if(path==='/calendar-config.json')body=JSON.stringify(config);
 else if(path==='/connection'){body=personalConnectionPage(token,'en');type='text/html; charset=utf-8';}
 else{const file=/^WinterF_.*\.html$/.test(relative)?join(fixtureRoot,relative):join(root,relative);if(!file.startsWith(root)&&!file.startsWith(resolve(fixtureRoot))||!existsSync(file)){response.writeHead(404);return response.end('Not found');}body=readFileSync(file);}
 response.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});response.end(body);
});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const context=await browser.newContext(),page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.clock.setFixedTime(new Date('2026-12-21T08:00Z'));
 await page.route('https://firestore.googleapis.com/**',route=>route.fulfill({json:{fields:encode(source.catalog).mapValue.fields}}));await page.route('https://static.cloudflareinsights.com/**',route=>route.abort());
 await authorizeStudentFixture(page);
 await page.goto(origin+'/#orari/im');await page.waitForSelector('#mainContent:not([hidden])');
 const manifest=await page.evaluate(async()=>await(await fetch(document.querySelector('link[rel=manifest]').href)).json());assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/?source=installed#orari/im');assert(manifest.icons.some(icon=>icon.sizes==='512x512'));
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));});
 const devtools=await context.newCDPSession(page),report=await devtools.send('Page.getAppManifest');assert.deepEqual(report.errors,[],'Chrome parses the published manifest without errors');
 await page.locator('#installApp summary').click();
 await page.evaluate(()=>{const event=new Event('beforeinstallprompt',{cancelable:true});event.prompt=async()=>window.prompted=true;event.userChoice=Promise.resolve({outcome:'dismissed'});window.dispatchEvent(event);});
 await page.locator('#installApp button').click();assert.equal(await page.evaluate(()=>window.prompted),true);assert.equal(await page.locator('#installApp').getAttribute('data-installed'),'false');
 await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));assert.equal(await page.locator('#installApp').getAttribute('data-installed'),'true');
 for(const name of ['Zamira Hyseni','Liridona Jemini']){await page.click('[data-personal-kind=teachers]');await page.fill('#scheduleSearch',name);await page.locator('#scheduleSearchResults [data-add-selection]').first().click();}
 await page.locator('#personalCalendarConnection summary').click();await page.click('#preparePersonalCalendar');await page.waitForSelector('#personalGoogleCalendar:not([hidden])');
 const first=new URL(await page.locator('#personalGoogleCalendar').getAttribute('href')),firstProfile=decodeCalendarProfile(first.searchParams.get('schedule'));assert.equal(firstProfile.selections.length,2);assert(firstProfile.selections.every(s=>s.kind==='teacher'));
 assert.match(await page.locator('#personalCalendarStatus').textContent(),/nuk krijon abonim/);assert.match(await page.locator('#personalAppleCalendar').getAttribute('href'),/^webcal:/);assert.equal(new URL(await page.locator('#personalCalendarAddress').inputValue()).searchParams.get('schedule'),first.searchParams.get('schedule'));
 await page.locator('#savedSchedules').getByRole('button',{name:'Hiqni Zamira Hyseni',exact:true}).click();assert.equal(await page.locator('#personalGoogleCalendar').isVisible(),false);assert.match(await page.locator('#personalCalendarStatus').textContent(),/Përzgjedhjet kanë ndryshuar/);
 await page.click('#preparePersonalCalendar');await page.waitForSelector('#personalGoogleCalendar:not([hidden])');assert.equal(decodeCalendarProfile(new URL(await page.locator('#personalGoogleCalendar').getAttribute('href')).searchParams.get('schedule')).selections.length,1);
 await page.selectOption('#languagePicker','en');await page.click('#preparePersonalCalendar');await page.waitForSelector('#personalGoogleCalendar:not([hidden])');assert.equal(new URL(await page.locator('#personalGoogleCalendar').getAttribute('href')).searchParams.get('lang'),'en');
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/fet-pwa-calendar-mobile.png',fullPage:true});
 const saved=await page.evaluate(()=>localStorage.getItem('faculty-saved-schedules-v1'));await context.setOffline(true);await page.goto(origin+'/?offline-test=1#orari/im');assert.equal(await page.locator('h1').textContent(),'You are offline');assert.equal(await page.evaluate(()=>localStorage.getItem('faculty-saved-schedules-v1')),saved);
 const cached=await page.evaluate(async()=>{const urls=[];for(const name of await caches.keys())for(const request of await(await caches.open(name)).keys())urls.push(request.url);return urls;});assert(cached.every(url=>/offline\.html|app-icon/.test(url)));await context.setOffline(false);
 const connection=await context.newPage();await connection.addInitScript(()=>{
  window.calls=[];let success,failure;
  const state={configured:false,automatic:false,count:0,requested:['Teacher one','Teacher two']};
  window.google={script:{run:new Proxy({withSuccessHandler:cb=>{success=cb;return google.script.run;},withFailureHandler:cb=>{failure=cb;return google.script.run;}},{get(target,key){if(key in target)return target[key];return argument=>{calls.push({method:key,argument});setTimeout(()=>success(key==='connectFacultySchedule'?{...state,configured:true,automatic:true,count:17,action:'connected',calendar:{id:'own-calendar',name:'My calendar',url:'https://calendar.google.com/calendar/embed?src=own-calendar'}}:state),0);};}})}};
 });await connection.goto(origin+'/connection');await connection.waitForSelector('#connect:not([disabled])');assert.equal(await connection.evaluate(()=>calls.filter(c=>c.method==='connectFacultySchedule').length),0,'opening the connection page never writes a calendar');
 await connection.click('#connect');await connection.waitForFunction(()=>document.getElementById('status').textContent.includes('My schedule is connected'));assert.equal(await connection.evaluate(()=>calls.find(c=>c.method==='connectFacultySchedule').argument),token);assert.match(await connection.locator('#calendar-id').textContent(),/own-calendar/);
 assert.deepEqual(errors,[]);console.log(JSON.stringify({manifest:true,installPrompt:true,standaloneStatus:true,wholeScheduleControls:true,selectionUpdates:true,googleAndAppleLinks:true,english:true,mobile:true,offlinePage:true,liveDataNotCached:true,choicesRetainedOffline:true,explicitGoogleConfirmation:true}));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
