import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
const require=createRequire(process.env.TEST_MODULES_DIR?`${process.env.TEST_MODULES_DIR}/package.json`:import.meta.url),{chromium}=require('playwright');
const auth=`export class GoogleAuthProvider{setCustomParameters(){}};export const signInWithPopup=async()=>{};export const signOut=async()=>window.testAuth(null);export const onAuthStateChanged=(a,cb)=>{window.testAuth=cb;cb({uid:'staff',displayName:'Staff',email:'staff@uni-pr.edu'})};`;
const firestore=`
const booking={title:'Delegated reservation',date:'2026-12-08',roomId:'r1',periodIds:['p1'],groupIds:[],teacherIds:['t1','t2'],eventType:'Panel',mode:'physical',description:'',isPublic:false,ownerUid:'staff',creatorName:'Staff',createdAt:{seconds:1796625600}};
const {ownerUid,...published}=booking;
const store=new Map([
 ['users/staff',{active:true,role:'teacher',teacherIds:['self']}],['users/admin',{active:true,role:'teacher',canCancelAll:true}],['users/other',{active:true,role:'teacher'}],
 ['settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-12-07',endDate:'2026-12-09'}],
 ['resourceCatalog/current',{rooms:{r1:'Salla 014'},groups:{},teachers:{t1:'Teacher One',t2:'Teacher Two',self:'Staff Teacher'}}],['rooms/r1',{name:'Salla 014'}],['periods/p1',{start:'08:00',end:'08:15'}],
 ['calendarDays/2026-12-07',{bookingAllowed:true,fetActive:false}],['reservations/event',booking],['publicBookings/event',published],
 ['reservations/queued',{...booking,title:'Waiting reservation'}],
 ['reservations/self',{...booking,title:'Self reservation',teacherIds:['self']}],
 ['teacherNotifications/self__created',{kind:'teacher-created',source:'reservation',entityId:'self',booking:{...booking,title:'Self reservation',teacherIds:['self']},actorUid:'staff',status:'skipped',createdAt:{seconds:1796625600}}],
 ['teacherNotifications/selfpending__created',{kind:'teacher-created',source:'reservation',entityId:'selfpending',booking:{...booking,title:'Pending self reservation',teacherIds:['self']},actorUid:'staff',status:'pending',createdAt:{seconds:1796626790}}],
 ['teacherNotifications/knownself__created',{kind:'teacher-created',source:'reservation',entityId:'knownself',booking:{...booking,title:'Tracked self reservation',teacherIds:['self']},actorUid:'staff',status:'failed',teacherRecipients:{self:{self:true}},createdAt:{seconds:1796625600}}],
 ['teacherNotifications/event__created',{kind:'teacher-created',source:'reservation',entityId:'event',booking:{...booking,teacherIds:['self','t1','t2']},actorUid:'staff',status:'failed',createdAt:{seconds:1796625600},lastErrorCode:'missing-teacher-recipient',teacherRecipients:{self:{self:true},t1:{emails:['one@uni-pr.edu']},t2:{emails:[],missing:true}},sentRecipients:['one@uni-pr.edu'],recipientSentAt:{'one@uni-pr.edu':{seconds:1796625610}}}],
 ['teacherNotifications/queued__created',{kind:'teacher-created',source:'reservation',entityId:'queued',booking:{...booking,title:'Waiting reservation'},actorUid:'staff',status:'pending',createdAt:{seconds:1796625600}}],
 ['teacherNotifications/fresh__created',{kind:'teacher-created',source:'reservation',entityId:'fresh',booking:{...booking,title:'Fresh reservation'},actorUid:'staff',status:'pending',createdAt:{seconds:1796626790}}]
]);window.testStore=store;window.testReads=[];
export const doc=(db,...parts)=>({path:parts.join('/'),id:parts.at(-1)});export const collection=(db,path)=>path;
export const query=(path,...filters)=>({path,filters});export const where=(...args)=>args;export const serverTimestamp=()=>({seconds:1796626800});
const snap=ref=>{const path=ref.path||ref;return {id:path.split('/').at(-1),exists:()=>store.has(path),data:()=>store.get(path),metadata:{fromCache:false}}};
export const getDoc=async ref=>{window.testReads.push(ref.path);return snap(ref)};
export const getDocs=async ref=>{window.testReads.push(ref.path||ref);return {docs:[...store.keys()].filter(k=>k.startsWith((ref.path||ref)+'/')).map(snap).filter(s=>(ref.filters||[]).every(([f,o,v])=>f.split('.').reduce((x,k)=>x?.[k],s.data())===v))}};
export const runTransaction=async(db,callback)=>callback({get:getDoc,update:(ref,patch)=>store.set(ref.path,{...store.get(ref.path),...patch})});
`;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:950}}),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-12-07T07:00:00Z'));
 await page.route('https://delivery.test/**',route=>{
  const path=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(path==='/'){body=readFileSync('index.html');type='text/html';}else if(path==='/auth.js')body=auth;else if(path==='/firestore.js')body=firestore;else if(path==='/src/firebase.js')body='export const db={};export const auth={};';
  else if(/^\/(src|public-schedule)\/[\w-]+\.js$/.test(path))body=readFileSync(path.slice(1),'utf8').replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");
  else if(path.endsWith('.css')){body=readFileSync(path.startsWith('/src/')||path.startsWith('/public-schedule/')?path.slice(1):'public'+path);type='text/css';}
  else if(path.endsWith('.png')){body=readFileSync('public'+path);type='image/png';}else if(path==='/university-shell.js')body=readFileSync('public/university-shell.js');else return route.abort();return route.fulfill({body,contentType:type});
 });await page.route('https://static.cloudflareinsights.com/**',route=>route.abort());
 await page.goto('https://delivery.test/?section=my-reservations');
 const card=page.locator('[data-reservation-id=event]');await card.locator('.teacher-delivery').waitFor();
 assert.match(await card.textContent(),/Teacher One[\s\S]*one@uni-pr.edu[\s\S]*Dërguar/);
 assert.equal(await card.locator('[data-teacher-id=self]').count(),0);
 assert.equal(await card.locator('[data-teacher-id=t1]').getAttribute('data-delivery-status'),'sent');assert.equal(await card.locator('[data-teacher-id=t2]').getAttribute('data-delivery-status'),'failed');
 assert.match(await card.locator('[data-teacher-id=t2]').textContent(),/Mungon lidhja/);assert.doesNotMatch(await card.textContent(),/Nuk ka njoftime të regjistruara/);
 assert.equal(await page.locator('#email-delivery-alerts').isVisible(),false);
 assert.doesNotMatch(await page.locator('#email-delivery-list').textContent(),/Self reservation|Pending self reservation|Tracked self reservation/);
 assert.equal(await page.locator('[data-reservation-id=self] .teacher-delivery').count(),0);
 let count=await page.evaluate(()=>window.testReads.length);await page.locator('#email-delivery-section').evaluate(e=>e.open=true);await page.waitForTimeout(50);assert.equal(await page.evaluate(()=>window.testReads.length),count,'opening loaded history uses cached results');
 await page.evaluate(()=>{const n=window.testStore.get('teacherNotifications/selfpending__created');window.testStore.set('teacherNotifications/selfpending__created',{...n,status:'skipped'});});
 await page.evaluate(()=>window.testAuth({uid:'admin',displayName:'Admin',email:'admin@uni-pr.edu'}));await page.locator('#email-delivery-alerts:not([hidden])').waitFor();
 assert.match(await page.locator('#email-alert-summary').textContent(),/1 të dështuara · 1 në pritje/);
 assert.doesNotMatch(await page.locator('#email-delivery-list').textContent(),/Self reservation|Pending self reservation|Tracked self reservation/);
 assert.equal(await page.locator('#email-alert-list a').count(),2);assert.doesNotMatch(await page.locator('#email-alert-list').textContent(),/Fresh reservation/);
 await page.locator('#email-alert-list a').filter({hasText:'Delegated reservation'}).click();assert.equal(await page.locator('#email-delivery-section').getAttribute('open'),'');
 assert.equal(await page.locator('#email-delivery-list .teacher-delivery [data-teacher-id=t1][data-delivery-status=sent]').count(),1);
 count=await page.evaluate(()=>window.testReads.length);await page.clock.runFor(60000);assert.equal(await page.evaluate(()=>window.testReads.length),count,'age alerts make no database requests');
 await page.selectOption('#management-owner','everyone');await page.selectOption('#languagePicker','en');await page.locator('#email-delivery-alerts').getByText('Email notifications need attention',{exact:true}).waitFor();
 await page.locator('#email-delivery-list .teacher-delivery').first().getByText('New reservation',{exact:false}).waitFor();assert.match(await page.locator('#email-alert-summary').textContent(),/1 failed/);
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow on mobile');await page.screenshot({path:'/tmp/fet-teacher-delivery-mobile.png',fullPage:true});
 await page.evaluate(()=>{const n=window.testStore.get('teacherNotifications/event__created');window.testStore.set('teacherNotifications/event__created',{...n,status:'sent',teacherRecipients:{self:{self:true},t1:{emails:['one@uni-pr.edu']},t2:{emails:['two@uni-pr.edu']}},sentRecipients:['one@uni-pr.edu','two@uni-pr.edu'],recipientSentAt:{...n.recipientSentAt,'two@uni-pr.edu':{seconds:1796626810}},sentAt:{seconds:1796626810}})});
 await page.click('#refresh-email-alerts');await page.waitForFunction(()=>document.getElementById('email-alert-summary').textContent.includes('0 failed'));
 assert.equal(await page.locator('[data-reservation-id=event] [data-teacher-id=t2]').getAttribute('data-delivery-status'),'sent');
 await page.evaluate(()=>window.testAuth({uid:'other',displayName:'Other',email:'other@uni-pr.edu'}));await page.waitForFunction(()=>document.getElementById('email-delivery-feedback').textContent==='No notifications to display.');
 assert.equal(await page.locator('#email-delivery-alerts').isVisible(),false);assert.doesNotMatch(await page.locator('#email-delivery-list').textContent(),/one@uni-pr.edu|two@uni-pr.edu/);
 assert(!await page.evaluate(()=>window.testReads.some(path=>path==='users')),'private account directory is never queried by the browser');assert.deepEqual(errors,[]);
 console.log('Teacher delivery UI passed: correct reservation association, partial sends, admin-only alerts, cached age checks, status refresh, translations, mobile layout and account isolation.');
}finally{await browser.close();}
