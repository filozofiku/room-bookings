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
]);
lesson.keys=['r1','g1','t1'].flatMap(id=>['p01','p02'].map(p=>id+'__'+p));
store.set('calendarDays/2026-12-07',{weekday:'1',bookingAllowed:true,fetActive:true});
store.set('rooms/r2',{name:'Salla 015'});store.get('resourceCatalog/current').rooms.r2='Salla 015';
store.set('reservationRequests/request2',{...request,title:'Pending request',periodIds:['p03','p04']});
store.set('requestNotifications/request2',{booking:store.get('reservationRequests/request2'),kind:'request-submitted',status:'pending',createdAt:booking.createdAt});
store.set('modificationNotifications/confirmed__1',{reservationId:'confirmed',booking,before:{...booking,roomId:'r1'},modifiedBy:'admin',modifierName:'Admin',status:'sent',createdAt:{seconds:1796600100}});
store.set('activityEvents/confirmed__edit__1',{kind:'edited',entityId:'confirmed',ownerUid:'staff',actorUid:'admin',actorName:'Admin',occurredAt:{seconds:1796600100}});
window.testStore=store;window.testReads=[];let seq=0;
export const doc=(db,...parts)=>{const path=parts.length?parts.join('/'):db+'/new'+(++seq);return {path,id:path.split('/').at(-1)}};
export const collection=(db,path)=>path;export const where=(...args)=>args;export const limit=n=>['__limit','',n];export const query=(path,...filters)=>({path,filters});export const serverTimestamp=()=>({seconds:1796626800});
const snap=ref=>{const path=ref.path||ref;return {id:path.split('/').at(-1),exists:()=>store.has(path),data:()=>store.get(path),metadata:{fromCache:false}}};
export const getDoc=async ref=>snap(ref);export const getDocs=async ref=>{window.testReads.push(ref.path||ref);return {docs:[...store.keys()].filter(path=>path.startsWith((ref.path||ref)+'/')).map(snap).filter(s=>(ref.filters||[]).every(([f,o,v])=>f==='__limit'||f.split('.').reduce((x,key)=>x?.[key],s.data())===v))};};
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

 // Separate approval inbox with explicit links and independent decisions.
 await page.goto('https://workflows.test/?section=requests');await page.waitForSelector('#app:not([hidden])');
 assert.equal(await page.locator('#approval-inbox-panel').isVisible(),false);
 await page.evaluate(()=>window.testAuth({uid:'admin',displayName:'Admin',email:'admin@uni-pr.edu'}));
 await page.waitForSelector('#approval-inbox-panel:not([hidden]) [data-request-id=request2]');
 assert.equal(await page.locator('#approval-list .approval-group').count(),3);
 assert.equal(await page.locator('#approval-list [data-request-id=request]').getByText('K-request',{exact:true}).count(),1);
 assert.match(await page.locator('#approval-list [data-request-id=request]').textContent(),/Kërkuesi: Staff/);
 await page.locator('#approval-list [data-request-id=request]').getByRole('button',{name:'Lidhni me një kërkesë tjetër',exact:true}).click();
 await page.selectOption('#request-link-second','request2');await page.locator('#request-link-dialog [value=confirm]').click();
 await page.waitForFunction(()=>document.querySelectorAll('#approval-list .approval-group').length===2);
 assert.equal(await page.locator('#approval-list .approval-group').filter({has:page.locator('[data-request-id=request]')}).locator('[data-request-id]').count(),2);
 await page.locator('#approval-list [data-request-id=request]').getByRole('button',{name:'Miratoni',exact:true}).click();
 assert.match(await page.locator('#request-decision-summary').textContent(),/K-request/);
 await page.fill('#request-decision-reason','Approved morning only');await page.locator('#request-decision-dialog [value=confirm]').click();
 await page.waitForFunction(()=>window.testStore.has('reservations/request'));
 assert.equal(await page.evaluate(()=>window.testStore.has('reservationRequests/request2')),true);
 assert.deepEqual(await page.evaluate(()=>window.testStore.get('reservationRequests/request2').periodIds),['p03','p04']);
 assert.match(await page.locator('#approval-list').textContent(),/K-request.*Pending request/);
 await page.selectOption('#languagePicker','en');assert.match(await page.locator('#approval-inbox-panel').textContent(),/Each request is reviewed separately/);
 await page.setViewportSize({width:390,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:'/tmp/fet-approval-inbox-mobile.png',fullPage:true});
 // Owner history loads only on opening and reuses its bounded query.
 await page.goto('https://workflows.test/?section=my-reservations');await page.waitForSelector('#management-results [data-reservation-id=confirmed]');
 await page.selectOption('#languagePicker','sq');
 const history=page.locator('#management-results [data-reservation-id=confirmed] > .booking-history');
 assert.equal(await page.evaluate(()=>window.testReads.filter(p=>p==='activityEvents').length),0);
 await history.locator('summary').click();await history.getByText('Admin',{exact:false}).waitFor();
 assert.match(await history.textContent(),/Salla 014 → Salla 102/);
 assert.equal(await page.evaluate(()=>window.testReads.filter(p=>p==='activityEvents').length),1);
 await history.locator('summary').click();await history.locator('summary').click();
 assert.equal(await page.evaluate(()=>window.testReads.filter(p=>p==='activityEvents').length),1);
 await page.selectOption('#languagePicker','en');assert.match(await page.locator('.booking-history').first().textContent(),/History/);
 await page.selectOption('#languagePicker','sq');
 await page.evaluate(()=>{const booking={...window.testStore.get('reservations/confirmed'),title:'Cancelled own activity'};window.testStore.set('activityEvents/own-cancel__cancelled',{kind:'cancelled',entityId:'own-cancel',ownerUid:'staff',actorUid:'staff',actorName:'Staff',occurredAt:{seconds:1796600200},title:booking.title,activityDate:booking.date,booking});});
 await page.selectOption('#management-status','cancelled');await page.waitForSelector('[data-cancelled-id=own-cancel]');
 assert.match(await page.locator('[data-cancelled-id=own-cancel]').textContent(),/Cancelled own activity/);
 await page.locator('[data-cancelled-id=own-cancel] > .booking-history summary').click();await page.waitForFunction(()=>document.querySelector('[data-cancelled-id=own-cancel] .history-events')?.textContent.includes('Rezervimi u anulua'));
 assert.equal(await page.locator('[data-cancelled-id=own-cancel] .teacher-delivery').count(),0);
 // A guided move retains duration/resources and only changes the original at confirmation.
 await page.goto('https://workflows.test/?section=booking&move=class-1&original-date=2026-12-07');
 await page.waitForSelector('#class-move-source:not([hidden])');
 assert.equal(await page.locator('#date').inputValue(),'2026-12-07');assert.equal(await page.locator('#through').isDisabled(),true);
 assert.equal(await page.locator('#groups input').isDisabled(),true);assert.equal(await page.locator('#teachers input').isDisabled(),true);
 await page.selectOption('#room','r2');await page.fill('#class-move-reason','Room repair');
 const original=await page.evaluate(()=>JSON.stringify(window.testStore.get('calendarDays/2026-12-07')));
 await page.click('#booking-submit');await page.waitForSelector('#reservation-dialog[open]');
 assert.match(await page.locator('#reservation-summary').textContent(),/Mësimi origjinal/);
 assert.equal(await page.evaluate(()=>JSON.stringify(window.testStore.get('calendarDays/2026-12-07'))),original);
 await page.locator('#reservation-dialog [value=confirm]').click();
 await page.waitForFunction(()=>window.testStore.get('calendarDays/2026-12-07').cancelledClasses?.['class-1']?.moveReservationId);
 const result=await page.evaluate(()=>{const id=window.testStore.get('calendarDays/2026-12-07').cancelledClasses['class-1'].moveReservationId;return {booking:window.testStore.get('reservations/'+id),notices:[...window.testStore].filter(([k])=>k.startsWith('teacherNotifications/')).map(([,n])=>n.kind),id};});
 assert.equal(result.booking.roomId,'r2');assert.deepEqual(result.booking.periodIds,['p01','p02']);assert.deepEqual(result.notices,['teacher-moved']);
 assert.match(await page.locator('#booking-receipt').textContent(),new RegExp('R-'+result.id));
 // Pending moves leave the original scheduled, including after submitting the proposal.
 await page.goto('https://workflows.test/?section=booking&move=class-1&original-date=2026-12-07');await page.waitForSelector('#class-move-source:not([hidden])');
 await page.evaluate(()=>{window.testStore.get('users/staff').requiresApproval=true;window.testAuth({uid:'staff',displayName:'Staff',email:'staff@uni-pr.edu'});});
 await page.waitForSelector('#class-move-source:not([hidden])');await page.selectOption('#room','r2');await page.fill('#class-move-reason','Approval move');
 await page.click('#booking-submit');await page.waitForSelector('#reservation-dialog[open]');await page.locator('#reservation-dialog [value=confirm]').click();
 await page.waitForFunction(()=>[...window.testStore.values()].some(v=>v.classMove?.reason==='Approval move'));
 assert.equal(await page.evaluate(()=>window.testStore.get('calendarDays/2026-12-07').cancelledClasses),undefined);
 assert.equal(await page.evaluate(()=>[...window.testStore.keys()].filter(k=>k.startsWith('teacherNotifications/')).length),0);
 assert.match(await page.locator('#booking-receipt').textContent(),/K-new/);
 assert.deepEqual(errors,[]);
 console.log('Workflow browser checks passed: references, linked independent approvals, lazy cached history, English/mobile views, direct class move and pending-approval preservation.');
}finally{await browser.close();}
