import {createRequire} from 'node:module';import {readFileSync,existsSync} from 'node:fs';import assert from 'node:assert/strict';
const require=createRequire(process.env.TEST_MODULES_DIR?`${process.env.TEST_MODULES_DIR}/package.json`:import.meta.url),{chromium}=require('playwright');
const auth=`export class GoogleAuthProvider{setCustomParameters(){}};export const signInWithPopup=async()=>{};export const signOut=async()=>window.testAuth(null);export const onAuthStateChanged=(auth,cb)=>{window.testAuth=cb;cb({uid:'staff',displayName:'Staff',email:'staff@uni-pr.edu'})};`;
const firestore=`
const time=i=>'08:'+String(i*15).padStart(2,'0');
const periods=Array.from({length:4},(_,i)=>({id:'p0'+(i+1),start:time(i),end:i===3?'09:00':time(i+1),label:time(i)+'–'+(i===3?'09:00':time(i+1))}));
const special='r_9c3ca97a27ce';
const booking={title:'Existing booking',date:'2026-12-08',roomId:special,periodIds:['p01','p02'],groupIds:['g1'],teacherIds:['t1'],eventType:'Panel',mode:'physical',location:'',onlineUrl:'',description:'',isPublic:false,ownerUid:'staff',creatorName:'Staff',createdAt:{seconds:1796600000},revision:0,studentEmails:['private@student.uni-pr.edu']};
const {ownerUid,studentEmails,...published}=booking;
const request={...booking,title:'Pending request',date:'2026-12-09',roomId:special};
const lesson={weekday:'1',roomId:'r1',groupIds:['g1'],teacherIds:['t1'],subject:'Course One',tag:'Ligjëratë Obligative',periodIds:['p01','p02'],publicInfo:{subject:'Course One',start:'08:00',end:'08:30',room:'Salla 014',groups:['Group 1'],teachers:['Teacher One']}};
const store=new Map([
 ['users/staff',{active:true,role:'teacher',teacherIds:['t1']}],['users/admin',{active:true,role:'admin',canCancelAll:true,teacherIds:['t1']}],['users/other',{active:true,role:'teacher',teacherIds:[]}],
 ['settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:'2026-12-07',endDate:'2026-12-09'}],
 ['resourceCatalog/current',{rooms:{r1:'Salla 014',[special]:'Salla 102'},groups:{g1:'Group 1'},teachers:{t1:'Teacher One'}}],
 ['rooms/r1',{name:'Salla 014'}],['rooms/'+special,{name:'Salla 102'}],...periods.map(p=>['periods/'+p.id,p]),
 ['calendarDays/2026-12-07',{weekday:'1',bookingAllowed:true,fetActive:true,cancelledClasses:{'class-1':{class:lesson.publicInfo,reason:'Conference'}},releasedKeys:['r1__p01','r1__p02','g1__p01','g1__p02','t1__p01','t1__p02']}],
 ...['2026-12-08','2026-12-09'].map(date=>['calendarDays/'+date,{bookingAllowed:true,fetActive:false}]),
 ['regularClasses/class-1',lesson],['weeklyResources/1',{busyKeys:['r1__p01','r1__p02','g1__p01','g1__p02','t1__p01','t1__p02']}],
 ['weeklyRooms/1__r1',{activities:{p01:{subject:'Course One',groupIds:['g1']}}}],
 ['reservations/confirmed',booking],['publicBookings/confirmed',published],['reservations/past',{...booking,title:'Past booking',date:'2026-12-06'}],['reservations/other',{...booking,title:'Someone else',ownerUid:'other'}],
 ['eventDays/2026-12-08',{bookings:Object.fromEntries([special,'g1','t1'].flatMap(id=>['p01','p02'].map(p=>[id+'__'+p,'confirmed'])))}],
 ['reservationRequests/request',request],['requestNotifications/request',{booking:request,kind:'request-submitted',status:'pending',createdAt:booking.createdAt}],['studentNotifications/request',{booking:request,recipients:['private@student.uni-pr.edu'],status:'awaiting-approval',kind:'students'}],
 ['reservationEditRequests/edit',{reservationId:'confirmed',ownerUid:'staff',expectedRevision:0,booking:{...booking,date:'2026-12-09',periodIds:['p03','p04']},createdAt:booking.createdAt}],
 ['requestNotifications/edit',{booking,kind:'request-submitted',status:'pending',createdAt:booking.createdAt}]
]);window.testStore=store;let seq=0;
export const doc=(db,...parts)=>{const path=parts.length?parts.join('/'):db+'/new'+(++seq);return {path,id:path.split('/').at(-1)}};
export const collection=(db,path)=>path;export const where=(...args)=>args;export const query=(path,...filters)=>({path,filters});export const serverTimestamp=()=>({seconds:1796626800});
const snap=ref=>{const path=ref.path||ref;return {id:path.split('/').at(-1),exists:()=>store.has(path),data:()=>store.get(path),metadata:{fromCache:false}}};
export const getDoc=async ref=>snap(ref);export const getDocs=async ref=>({docs:[...store.keys()].filter(path=>path.startsWith((ref.path||ref)+'/')).map(snap).filter(s=>(ref.filters||[]).every(([f,o,v])=>f.split('.').reduce((x,key)=>x?.[key],s.data())===v))});
export const runTransaction=async(db,callback)=>{const writes=[];const result=await callback({get:getDoc,set:(ref,data)=>writes.push(()=>store.set(ref.path,data)),update:(ref,data)=>writes.push(()=>store.set(ref.path,{...store.get(ref.path),...data})),delete:ref=>writes.push(()=>store.delete(ref.path))});writes.forEach(write=>write());return result;};
`;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-12-07T07:00:00Z'));
 await page.route('https://workflows.test/**',route=>{
  const path=new URL(route.request().url()).pathname;let body,type='text/javascript';
  if(path==='/'){body=readFileSync('index.html');type='text/html';}else if(path==='/auth.js')body=auth;else if(path==='/firestore.js')body=firestore;else if(path==='/src/firebase.js')body='export const db={};export const auth={};';
  else if(/^\/(src|public-schedule)\/[\w-]+\.js$/.test(path))body=readFileSync(path.slice(1),'utf8').replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");
  else if(path.endsWith('.css')){body=readFileSync(path.startsWith('/src/')||path.startsWith('/public-schedule/')?path.slice(1):'public'+path);type='text/css';}
  else if(path.endsWith('.png')){body=readFileSync('public'+path);type='image/png';}else if(path==='/university-shell.js')body=readFileSync('public/university-shell.js');else return route.abort();return route.fulfill({body,contentType:type});
 });
 await page.route('https://static.cloudflareinsights.com/**',route=>route.abort());
 await page.goto('https://workflows.test/');await page.waitForSelector('#app:not([hidden])');
 await page.selectOption('#event-type','Panel');await page.fill('#title','Unfinished panel');await page.locator('#groups input').check();
 await page.locator('#notification-options').evaluate(el=>el.open=true);await page.fill('#student-emails','private@student.uni-pr.edu');
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 assert.match(await page.evaluate(()=>localStorage.getItem('faculty-booking-draft-v1:staff')),/Unfinished panel/);
 assert.doesNotMatch(await page.evaluate(()=>localStorage.getItem('faculty-booking-draft-v1:staff')),/private@student/);
 await page.reload();await page.waitForSelector('#saved-draft:not([hidden])');await page.click('#restore-draft');
 assert.equal(await page.locator('#title').inputValue(),'Unfinished panel');assert.equal(await page.locator('#groups input').isChecked(),true);assert.equal(await page.locator('#student-emails').inputValue(),'');
 await page.click('#logout');assert.equal(await page.evaluate(()=>localStorage.getItem('faculty-booking-draft-v1:staff')),null);
 // A stale edit draft cannot overwrite a newer reservation.
 await page.evaluate(async()=>{const {writeDraft}=await import('/src/booking-drafts.js');writeDraft('staff',{values:{fields:{title:'Stale edit'}},edit:{id:'confirmed',revision:99}});});
 await page.goto('https://workflows.test/');await page.waitForSelector('#saved-draft:not([hidden])');await page.click('#restore-draft');
 await page.waitForFunction(()=>document.getElementById('message').textContent.includes('Drafti nuk mund të rikthehet'));assert.notEqual(await page.locator('#title').inputValue(),'Stale edit');await page.click('#discard-draft');
 // Switching accounts resets private form content as well as the visible draft prompt.
 await page.selectOption('#event-type','Panel');await page.selectOption('#visibility','public');await page.fill('#description','Private unfinished content');
 await page.evaluate(()=>window.testAuth({uid:'other',displayName:'Other',email:'other@uni-pr.edu'}));await page.selectOption('#event-type','Panel');await page.selectOption('#visibility','public');
 assert.equal(await page.locator('#description').inputValue(),'');assert.equal(await page.locator('#saved-draft').isVisible(),false);
 await page.goto('https://workflows.test/?section=my-reservations');await page.waitForSelector('#management-results [data-reservation-id=confirmed]');
 assert.equal(await page.locator('#management-scope-field').isVisible(),false);assert.doesNotMatch(await page.locator('#management-results').textContent(),/Someone else|Past booking/);
 // Recovering an edit preserves the original private recipient list.
 await page.locator('#management-results [data-reservation-id=confirmed]').getByRole('button',{name:'Redaktoni',exact:true}).click();await page.fill('#title','Unfinished edit');await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 await page.reload();await page.waitForSelector('#saved-draft:not([hidden])');await page.click('#restore-draft');
 assert.equal(await page.locator('#title').inputValue(),'Unfinished edit');assert.equal(await page.locator('#student-emails').inputValue(),'private@student.uni-pr.edu');await page.click('#stop-editing');
 const original=await page.evaluate(()=>JSON.stringify(window.testStore.get('reservations/confirmed')));
 const confirmed=page.locator('#management-results [data-reservation-id=confirmed]');
 assert.equal(await confirmed.locator('.pending-change [data-request-id=edit]').count(),1);
 await page.selectOption('#management-status','pending');assert.equal(await page.locator('#management-results > [data-reservation-id=confirmed]').count(),1);
 await page.locator('[data-request-id=request]').getByRole('button',{name:'Tërhiqni kërkesën',exact:true}).click();await page.locator('#withdraw-dialog [value=confirm]').click();
 await page.waitForFunction(()=>window.testStore.get('reservationRequests/request').withdrawnAt);
 assert.equal(await page.evaluate(()=>window.testStore.get('requestNotifications/request').status),'cancelled');assert.equal(await page.evaluate(()=>window.testStore.get('studentNotifications/request').status),'cancelled');
 assert.equal(await page.evaluate(()=>JSON.stringify(window.testStore.get('reservations/confirmed'))),original);
 await page.locator('[data-request-id=edit]').getByRole('button',{name:'Tërhiqni kërkesën',exact:true}).click();await page.locator('#withdraw-dialog [value=confirm]').click();
 await page.waitForFunction(()=>window.testStore.get('reservationEditRequests/edit').withdrawnAt);
 await page.selectOption('#management-status','all');assert.match(await page.locator('#management-results').textContent(),/E tërhequr/);
 assert.equal(await page.evaluate(()=>JSON.stringify(window.testStore.get('reservations/confirmed'))),original);
 await page.selectOption('#management-status','past');assert.match(await page.locator('#management-results').textContent(),/Past booking/);
 await page.selectOption('#management-status','all');await page.fill('#management-search','Existing booking');assert.equal(await page.locator('#management-results > [data-reservation-id=confirmed]').count(),1);
 await page.fill('#management-search','');await page.selectOption('#management-status','upcoming');
 await confirmed.getByRole('button',{name:'Kopjoni rezervimin',exact:true}).click();
 assert.equal(await page.locator('#date').inputValue(),'');assert.equal(await page.locator('#student-emails').inputValue(),'');assert.equal(await page.locator('#visibility').inputValue(),'private');assert.equal(await page.locator('#title').inputValue(),'Existing booking');
 assert.equal(await page.locator('#edit-banner').isVisible(),false);assert.equal(await page.evaluate(()=>JSON.stringify(window.testStore.get('reservations/confirmed'))),original);
 await page.evaluate(()=>{document.getElementById('date').value='2026-12-09';document.getElementById('date').dispatchEvent(new Event('change',{bubbles:true}));});
 await page.click('#booking-submit');await page.waitForSelector('#reservation-dialog[open]');await page.locator('#reservation-dialog [value=confirm]').click();
 await page.waitForFunction(()=>[...window.testStore.keys()].some(key=>key.startsWith('reservationRequests/new')));
 assert.equal(await page.evaluate(()=>JSON.stringify(window.testStore.get('reservations/confirmed'))),original);
 // The cancelled lesson is looked up by its trusted ID; the new date still needs selection.
 await page.goto('https://workflows.test/?section=booking&makeup=class-1&original-date=2026-12-07');await page.waitForFunction(()=>document.getElementById('replacement-course').value==='Course One');
 assert.equal(await page.locator('#date').inputValue(),'');assert.equal(await page.locator('#replacement-date').inputValue(),'2026-12-07');assert.equal(await page.locator('#groups input').isChecked(),true);assert.equal(await page.locator('#teachers input').isChecked(),true);
 assert.equal(await page.locator('#replacement-lesson-type').inputValue(),'lecture');assert.equal(await page.locator('#replacement-course-type').inputValue(),'obligatory');
 assert.equal(await page.evaluate(()=>[...window.testStore.keys()].filter(key=>key.startsWith('reservations/')).length),3);
 // Default Mine remains in effect for administrators until they choose Everyone.
 await page.goto('https://workflows.test/?section=my-reservations');await page.waitForSelector('#management-results [data-reservation-id=confirmed]');
 await page.evaluate(()=>window.testAuth({uid:'admin',displayName:'Admin',email:'admin@uni-pr.edu'}));await page.waitForSelector('#management-scope-field:not([hidden])');
 assert.equal(await page.locator('#management-owner').inputValue(),'mine');assert.doesNotMatch(await page.locator('#management-results').textContent(),/Someone else/);
 await page.selectOption('#management-owner','everyone');await page.waitForSelector('#management-results [data-reservation-id=other]');
 await page.selectOption('#languagePicker','en');assert.equal(await page.locator('#unified-heading').textContent(),'All reservations');
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/fet-management-unified-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('Personal booking workflows passed: account-scoped drafts, recipient review, unified filters, withdrawal without changing confirmed bookings, duplication, make-up prefill and administrator scope.');
}finally{await browser.close();}
