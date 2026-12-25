import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(process.env.TEST_MODULES_DIR?`${process.env.TEST_MODULES_DIR}/package.json`:import.meta.url);
const {chromium}=require('playwright');
const authModule=`
export class GoogleAuthProvider{setCustomParameters(){}}
export const signInWithPopup=async()=>{};
export const signOut=async()=>window.testAuth(null);
export function onAuthStateChanged(auth,cb){window.testAuth=cb;cb(new URLSearchParams(location.search).has('signedout')?null:{uid:'teacher',displayName:'Mësimdhënës',email:'test@example.test'});}
`;
const firestoreModule=`
const periods=Array.from({length:18},(_,i)=>{
const time=n=>String(8+Math.floor(n/4)).padStart(2,'0')+':'+String(n%4*15).padStart(2,'0');
return {id:'p'+String(i+1).padStart(2,'0'),start:time(i),end:time(i+1),label:time(i)+'–'+time(i+1)};
});
const room='r_123456abcdef', date='2026-10-23';
const store=new Map([
['users/teacher',{active:true,role:'teacher'}],
['settings/control',{bookingOpen:true,slotStorage:'resources-v2',startDate:date,endDate:date}],
['rooms/'+room,{name:'Salla 014'}],
['calendarDays/'+date,{weekday:'5',bookingAllowed:true,fetActive:true}],
['resourceCatalog/current',{groups:{g_one:'Grupi 1',g_two:'Grupi 2'},teachers:{t_one:'Mësimdhënësi 1',t_two:'Mësimdhënësi 2'}}],
['weeklyResources/5',{busyKeys:[room+'__p18']}],
['weeklyRooms/1__'+room,{weekday:'1',roomId:room,activities:{p01:{subject:'Seminar',studentSets:'Grupi 1+Grupi 2'},p02:{subject:'Rezervimi i ndryshuar',groupIds:['g_one','g_two']},p03:{subject:'Vetëm grupi 2',groupIds:['g_two']}}}],
['eventDays/'+date,{bookings:{[room+'__p17']:'existing'},changedReservationId:'existing'}],
['reservations/existing',{date,roomId:room,periodIds:['p17'],title:'Mbledhje',ownerUid:'teacher'}],
...periods.map(p=>['periods/'+p.id,p])]);
const fixtureSet=store.set.bind(store);store.set=(path,data)=>fixtureSet(path,/^(teacherNotifications|studentChangeNotifications|studentNotifications|cancellationNotifications|modificationNotifications|requestDecisions|requestNotifications)\\//.test(path)&&!data.createdAt?{...data,createdAt:{seconds:1792756800}}:data);
window.testStore=store;
export const collection=(db,name)=>name;
export const doc=(db,...parts)=>{const path=parts.length?parts.join('/'):(db+'/new');return {path,id:path.split('/').at(-1)};};
export const where=(...args)=>args;
export const query=(path,...filters)=>({path,filters});
const snap=ref=>{const path=ref.path||ref;return {id:path.split('/').at(-1),exists:()=>store.has(path),data:()=>store.get(path)};};
export const getDoc=async path=>{if(window.testAccessDelay&&path.path.startsWith('users/'))await window.testAccessDelay;if(window.testFail)throw Object.assign(new Error('English SDK error'),{code:'unavailable'});return snap(path)};
export const orderBy=(field,direction='asc')=>({order:field,direction});export const limit=count=>({limit:count});export const startAfter=cursor=>({after:cursor.id});export const documentId=()=>'__name__';
export const getDocs=async ref=>{const path=ref.path||ref,filters=ref.filters||[];window.testQueries=window.testQueries||[];window.testQueries.push(path);window.testQuerySpecs=window.testQuerySpecs||[];window.testQuerySpecs.push({path,filters});if(window.testFail)throw Error('unavailable');
 const value=(s,field)=>field==='__name__'?s.id:field.split('.').reduce((v,k)=>v?.[k],s.data());const scalar=v=>v instanceof Date?v.getTime():v&&typeof v.seconds==='number'?v.seconds*1000:v;
 let docs=[...store.keys()].filter(k=>k.startsWith(path+'/')&&k.slice(path.length+1).indexOf('/')<0).map(k=>({id:k.split('/').at(-1),data:()=>store.get(k)})).filter(s=>filters.filter(Array.isArray).every(([field,op,v])=>{const a=scalar(value(s,field)),b=scalar(v);if(a===undefined)return false;return op==='=='?a===b:op==='in'?v.includes(a):op==='>='?a>=b:op==='>'?a>b:op==='<'?a<b:op==='<='?a<=b:false;}));
 const order=filters.find(f=>f.order);if(order){docs=docs.filter(s=>value(s,order.order)!==undefined);docs.sort((a,b)=>{const av=scalar(value(a,order.order)),bv=scalar(value(b,order.order)),n=av<bv?-1:av>bv?1:a.id.localeCompare(b.id);return order.direction==='desc'?-n:n;});}else if(filters.some(f=>f.limit||f.after))docs.sort((a,b)=>a.id.localeCompare(b.id));
 const after=filters.find(f=>f.after);if(after)docs=docs.slice(docs.findIndex(s=>s.id===after.after)+1);const cap=filters.find(f=>f.limit);if(cap)docs=docs.slice(0,cap.limit);return {docs};};

export const serverTimestamp=()=>({seconds:123456});
export const runTransaction=async(db,callback)=>{
const writes=[];const result=await callback({get:getDoc,update:(ref,patch)=>writes.push(['set',ref,{...store.get(ref.path),...patch}]),set:(...args)=>writes.push(['set',...args]),delete:path=>writes.push(['delete',path])});
for(const [op,path,data] of writes)if(op==='set')store.set(path.path,data);else store.delete(path.path);
return result;
};
`;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
const page=await browser.newPage();await page.clock.setFixedTime(new Date('2026-10-23T10:00:00Z'));const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('https://booking.test/**',route=>{
const path=new URL(route.request().url()).pathname;
let body,contentType='text/javascript';
if(path==='/'){body=readFileSync('index.html','utf8');contentType='text/html';}
else if(path==='/university-shell.js')body=readFileSync('public/university-shell.js','utf8');
else if(path==='/public-schedule/date-picker.css'){body=readFileSync('public-schedule/date-picker.css','utf8');contentType='text/css';}
else if(path==='/src/reports.css'){body=readFileSync('src/reports.css','utf8');contentType='text/css';}
else if(path==='/university-shell.css'){body=readFileSync('public/university-shell.css','utf8');contentType='text/css';}
else if(path==='/university-logo.png')return route.fulfill({contentType:'image/png',body:readFileSync('public/university-logo.png')});
else if(path==='/auth.js')body=authModule;
else if(path==='/firestore.js')body=firestoreModule;
else if(path==='/src/firebase.js')body='export const auth={};export const db={};';
else if(['/src/main.js','/src/teacher-notifications.js','/src/activity-events.js','/src/update-reservation.js','/src/reservation-requests.js','/src/email-delivery.js'].includes(path))body=readFileSync(path.slice(1),'utf8').replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");
else if(['/src/booking-occupancy.js','/src/replacement-courses.js','/src/public-event-week.js','/src/booking-ui.js','/src/booking-resources.js','/src/booking-availability.js','/src/booking-drafts.js','/src/calendar-export.js','/src/student-emails.js','/src/booking-i18n.js','/public-schedule/date-picker.js','/public-schedule/dates.js','/public-schedule/exams.js','/public-schedule/booking-model.js','/public-schedule/replacement-details.js','/public-schedule/i18n.js','/public-schedule/timetable-en.js','/public-schedule/staff-navigation.js'].includes(path))body=readFileSync(path.slice(1),'utf8');
else if(path.startsWith('/src/')&&path.endsWith('.js')&&existsSync(path.slice(1)))body=readFileSync(path.slice(1),'utf8').replaceAll("'firebase/firestore'","'/firestore.js'");
else return route.abort();
return route.fulfill({contentType,body});
});
await page.route('https://filozofiku.github.io/calendar-config.json',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({endpoint:'https://script.google.com/macros/s/TEST/exec'})}));
async function submitBooking(){
 await page.locator('#booking-submit').click();
 if(await page.locator('#reservation-dialog').isVisible())await page.locator('#reservation-dialog button[value="confirm"]').click();
 await page.waitForFunction(()=>!document.querySelector('#booking-submit').disabled);
}
await page.goto('https://booking.test/');
await page.waitForSelector('#app:not([hidden])');
assert.equal(await page.locator('#date-calendar').isVisible(),true);
assert.equal(await page.locator('#date-calendar .calendar-selection').textContent(),'E premte · 23 tetor 2026');
await page.locator('#date-calendar button[data-date="2026-10-23"]').click();
assert.equal(await page.locator('.app-panel[open]').count(),1);
// Verify booking-only navigation, then expose shared controls in this mock
// fixture to exercise the existing combined booking/management workflows.
for(const id of ['requests-section','email-delivery-section','reservations-section'])assert.equal(await page.locator('#'+id).isVisible(),false);
await page.evaluate(()=>{for(const id of ['requests-section','email-delivery-section','reservations-section'])document.getElementById(id).hidden=false;});
for(const id of ['booking-section','requests-section','reservations-section'])if(await page.locator('#'+id).getAttribute('open')===null)await page.locator('#'+id+' > summary').click();
await page.waitForFunction(()=>document.getElementById('slots').children.length===18);
assert.equal(await page.locator('html').getAttribute('lang'),'sq');
for (const kind of ['groups','teachers']) {
 const search=kind==='groups'?'GRUPI 2':'mesimdhenesi 2';
 await page.locator(`#${kind} input:enabled`).first().check();
 await page.fill(`#${kind}-search`,search);
 assert.equal(await page.locator(`#${kind} label:visible`).count(),1);
 assert.equal(await page.locator(`#${kind} input:enabled`).first().isChecked(),true);
 await page.fill(`#${kind}-search`,'nukekziston');
 assert.equal(await page.locator(`#${kind} label:visible`).count(),0);
 assert.match(await page.locator(`#${kind}-results`).textContent(),/Nuk u gjet/);
 await page.fill(`#${kind}-search`,'');
 assert.equal(await page.locator(`#${kind} label:visible`).count(),2);
 await page.locator(`#${kind} input:enabled`).first().uncheck();
}

assert.equal(await page.locator('#booking-help').count(),1);
assert.equal(await page.locator('#my-reservations .status-confirmed').count(),1);
assert.equal(await page.locator('#room-availability').getAttribute('open'),null);
await page.locator('#room-availability > summary').click();
assert.equal(await page.locator('#from option').first().textContent(),'08:00');
assert.equal(await page.locator('#through option').first().textContent(),'08:15');
assert.equal(await page.getByText('Salla e lirë',{exact:true}).count(),16);
assert.equal(await page.getByText('E rezervuar',{exact:true}).count(),1);
assert.equal(await page.getByText('Mësim sipas orarit',{exact:true}).count(),1);
assert.match(await page.locator('#my-reservations').textContent(),/12:00–12:15/);
assert.doesNotMatch(await page.locator('#my-reservations').textContent(),/p17/);
assert.equal(await page.locator('#slots .reserve-from').count(),16);
assert.equal(await page.locator('#slots .slot').filter({hasText:'E rezervuar'}).getByRole('button').count(),0);
assert.equal(await page.locator('#slots .slot').filter({hasText:'Mësim sipas orarit'}).getByRole('button').count(),0);
await page.locator('#slots .reserve-from').nth(2).click();
assert.equal(await page.locator('#from').inputValue(),'p03');
assert.equal(await page.locator('#through').inputValue(),'p08');
assert.equal(await page.locator('#through option:checked').textContent(),'10:00');
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
await page.waitForFunction(()=>{
 const box=document.getElementById('booking-form').getBoundingClientRect();
 return box.top < innerHeight && box.bottom > 0;
});
assert.equal(await page.locator('#from').isEnabled(),true);
assert.equal(await page.locator('#through').isEnabled(),true);
await page.locator('#slots .reserve-from').last().click();
assert.equal(await page.locator('#from').inputValue(),'p16');
assert.equal(await page.locator('#through').inputValue(),'p18');
assert.match(await page.locator('#selection-hint').textContent(),/12:30/);
await page.selectOption('#from','p01');
assert.equal(await page.locator('#selection-hint').textContent(),'');
assert.equal(await page.locator('#title').isVisible(),false);
assert.equal(await page.locator('#title-en').isEnabled(),false);
assert.equal(await page.locator('#replacement-course').isVisible(),true);
assert.equal(await page.locator('#visibility option[value="public"]').isDisabled(),true);
await page.selectOption('#replacement-course','Seminar');await page.selectOption('#through','p17');
await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/më shumë se 16 periudha/);
assert.equal(await page.locator('#booking-message').isVisible(),true);
assert.equal(await page.getByText('Zgjidhni 1–16 periudha të njëpasnjëshme (deri në 4 orë).',{exact:false}).count(),0);
await page.selectOption('#through','p16');
// Make-up classes require both participant types before confirmation or writes.
assert.match(await page.locator('#groups-hint').textContent(),/të paktën një grup/);
assert.match(await page.locator('#teachers-hint').textContent(),/të paktën një mësimdhënës/);
await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/të paktën një grup/);
assert.match(await page.locator('#booking-message').textContent(),/të paktën një mësimdhënës/);
assert.equal(await page.locator('#reservation-dialog').isVisible(),false);
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
assert.match(await page.locator('#booking-message').textContent(),/datën e mësimit që zëvendësohet/);
await page.fill('#replacement-date','2026-10-23');
await page.locator('#groups input:enabled').first().check();
assert.equal(await page.locator('#replacement-course option[value="Vetëm grupi 2"]').count(),0);
await page.selectOption('#replacement-course','');
await submitBooking();assert.match(await page.locator('#booking-message').textContent(),/Zgjidhni lëndën/);
await page.selectOption('#replacement-course','Seminar');
await submitBooking();
assert.equal((await page.locator('#booking-message').textContent()).split('\n')[0],'Për zëvendësim të mësimit, zgjidhni të paktën një mësimdhënës.');
await page.locator('#groups input:enabled').first().uncheck();
await page.locator('#teachers input').first().check();
await page.selectOption('#languagePicker','en');
assert.equal(await page.locator('#groups-hint').textContent(),'For a make-up class, select at least one student group.');
await submitBooking();
assert.equal((await page.locator('#booking-message').textContent()).split('\n')[0],'For a make-up class, select at least one student group.');
await page.selectOption('#languagePicker','sq');
await page.locator('#groups input:enabled').first().check();
await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/Zgjidhni llojin e mësimit/);
assert.match(await page.locator('#booking-message').textContent(),/Zgjidhni statusin e lëndës/);
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
await page.selectOption('#replacement-lesson-type','lecture');
await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/Zgjidhni statusin e lëndës/);
await page.selectOption('#replacement-course-type','obligatory');
await page.selectOption('#languagePicker','en');
assert.equal(await page.locator('#replacement-lesson-type option:checked').textContent(),'Lecture');
assert.equal(await page.locator('#replacement-course-type option:checked').textContent(),'Obligatory');
await page.selectOption('#languagePicker','sq');
await page.getByRole('button',{name:'Bëni rezervimin',exact:true}).click();
assert.match(await page.locator('#reservation-summary').textContent(),/Seminar/);
assert.match(await page.locator('#reservation-summary').textContent(),/Ligjëratë/);
assert.match(await page.locator('#reservation-summary').textContent(),/Obligative/);
assert.match(await page.locator('#reservation-summary').textContent(),/08:00–12:00/);
assert.match(await page.locator('#reservation-summary').textContent(),/Salla 014/);
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
await page.locator('#reservation-dialog button[value="back"]').click();
assert.equal(await page.locator('#replacement-course').inputValue(),'Seminar');
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
await page.locator('#booking-submit').click();await page.keyboard.press('Escape');
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
await submitBooking();
await page.waitForFunction(()=>document.getElementById('message').textContent.includes('u krijua me sukses'));
await page.waitForFunction(()=>document.getElementById('my-reservations').textContent.includes('08:00–12:00'));
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').periodIds.length),16);
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').replacementDate),'2026-10-23');
for(const collection of ['reservations','publicBookings'])assert.deepEqual(await page.evaluate(collection=>{const d=window.testStore.get(collection+'/new');return [d.lessonType,d.courseType]},collection),['lecture','obligatory']);
assert.equal(await page.locator('#replacement-lesson-type').inputValue(),'');
assert.equal(await page.locator('#replacement-course-type').inputValue(),'');
assert.match(await page.locator('#booking-receipt').textContent(),/Data e mësimit që zëvendësohet/);
await page.locator('#my-reservations .slot').filter({hasText:'Seminar'}).getByRole('button',{name:'Anuloni',exact:true}).click();
await page.locator('#cancel-dialog button[value="cancel"]').click();
await page.waitForFunction(()=>document.getElementById('message').textContent.includes('u anulua'));
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
assert.equal(await page.evaluate(()=>window.testStore.get('teacherNotifications/new__cancelled')?.actorUid),'teacher');
assert.equal(await page.evaluate(()=>window.testStore.get('teacherNotifications/new__cancelled')?.kind),'teacher-cancelled');

// Optional resources, metadata, and exact conflict messages.
for(const kind of ['groups','teachers'])await page.locator(`#${kind} input:enabled`).first().uncheck();
assert.deepEqual(await page.locator('#event-type option').allTextContents(),['Zëvendësim i mësimit','Provim','Konferencë','Panel','Mbrojtje publike','Mbledhje','Tryezë','Diskutim','Punëtori','Ligjëratë e ftuar','Ceremoni','Kolokium','Ekspozitë']);
await page.selectOption('#room','');
await page.selectOption('#event-type','Konferencë');
await page.fill('#title','Ngjarje online');await page.selectOption('#through','p02');
assert.match(await page.locator('#groups-hint').textContent(),/Pa përzgjedhje/);
assert.match(await page.locator('#teachers-hint').textContent(),/Pa përzgjedhje/);
await page.selectOption('#visibility','public');
await page.selectOption('#event-type','Kolokium');
assert.equal(await page.locator('#visibility').inputValue(),'private');
assert.equal(await page.locator('#visibility option[value="public"]').isDisabled(),true);
assert.equal(await page.locator('#description-field').isVisible(),false);
await page.selectOption('#event-type','Konferencë');
assert.equal(await page.locator('#visibility option[value="public"]').isEnabled(),true);
await page.selectOption('#visibility','public');assert.equal(await page.locator('#email-notice').isVisible(),true);
assert.equal(await page.locator('#description-field').isVisible(),true);
assert.equal(await page.locator('#description').getAttribute('minlength'),null);
assert.equal(await page.locator('#description').getAttribute('required'),'');
for(const description of ['', 'a'.repeat(99), ' '.repeat(100), ' '+ 'a'.repeat(99)+' ']) {
 await page.fill('#description',description);await submitBooking();
 assert.match(await page.locator('#booking-message').textContent(),/të paktën 100 fjalë/);
 assert.equal(await page.locator('#reservation-dialog').isVisible(),false);
 assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
}
const longTitle=Array(20).fill('Panel').join(' ');
await page.fill('#title',longTitle);
for(const description of [longTitle, ' '+longTitle.toUpperCase().replaceAll(' ','\n\t')+' ']) {
 await page.fill('#description',description);await submitBooking();
 assert.match(await page.locator('#booking-message').textContent(),/kopje e titullit/);
 assert.equal(await page.locator('#reservation-dialog').isVisible(),false);
}
await page.fill('#title','Ngjarje online');
await page.selectOption('#languagePicker','en');
await page.fill('#description','a'.repeat(99));await submitBooking();
assert.equal(await page.locator('#booking-message').textContent(),'The public event description must contain at least 100 words.');
assert.match(await page.locator('label[for="description"]').textContent(),/100–500 words/);
await page.fill('#description',Array(100).fill('fjalë').join(' '));
assert.equal(await page.locator('#description-count').textContent(),'100 / 100–500 words');
await page.locator('#booking-submit').click();
assert.equal(await page.locator('#reservation-dialog').isVisible(),true);
await page.locator('#reservation-dialog button[value="back"]').click();
await page.selectOption('#languagePicker','sq');
await page.fill('#description',Array(501).fill('fjalë').join(' '));
await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/500 fjalë/);
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
const paragraphs=Array(250).fill('fjalë').join(' ')+'\n\n'+Array(250).fill('fjalë').join(' ');
await page.fill('#description',paragraphs);
assert.equal(await page.locator('#description-count').textContent(),'500 / 100–500 fjalë');
await page.selectOption('#mode','online');assert.equal(await page.locator('#online-field').isVisible(),true);
await page.fill('#online-url','javascript:alert(1)');await submitBooking();
assert.match(await page.locator('#message').textContent(),/link të vlefshëm/);
await page.fill('#online-url','https://example.test/event');
await submitBooking();
await page.waitForFunction(()=>document.getElementById('message').textContent.includes('u krijua me sukses'));
await page.waitForFunction(()=>!document.getElementById('booking-receipt').hidden);
assert.equal(await page.locator('#booking-receipt .status-confirmed').textContent(),'E konfirmuar');
await page.locator('#booking-receipt .calendar-actions summary').click();
await page.locator('#booking-receipt .calendar-actions a').waitFor({state:'visible'});
const calendarUrl=new URL(await page.locator('#booking-receipt .calendar-actions a').getAttribute('href'));
assert.equal(new URL(calendarUrl.searchParams.get('cid')).protocol,'webcal:');
assert.equal(new URL(calendarUrl.searchParams.get('cid')).searchParams.get('booking'),'new');
assert.equal(new URL(calendarUrl.searchParams.get('cid')).searchParams.has('class'),false);
const downloaded=page.waitForEvent('download');await page.locator('#booking-receipt .calendar-actions button').click();assert.equal((await downloaded).suggestedFilename(),'rezervimi.ics');
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').description),paragraphs);
assert.equal(await page.evaluate(()=>window.testStore.get('publicBookings/new').description),paragraphs);
assert.deepEqual(await page.evaluate(()=>{const d=window.testStore.get('reservations/new');return [d.roomId,d.groupIds,d.teacherIds,d.isPublic,d.mode,d.onlineUrl,d.eventType]}),['',[],[],true,'online','https://example.test/event','Konferencë']);
await page.locator('#my-reservations .slot').filter({hasText:'Ngjarje online'}).getByRole('button',{name:'Anuloni',exact:true}).click();await page.locator('#cancel-dialog button[value="cancel"]').click();
await page.waitForFunction(()=>!window.testStore.has('reservations/new'));
await page.selectOption('#mode','physical');assert.equal(await page.locator('#online-field').isVisible(),false);
await page.selectOption('#visibility','private');assert.equal(await page.locator('#email-notice').isVisible(),false);
assert.equal(await page.locator('#description-field').isVisible(),false);
assert.equal(await page.locator('#description').getAttribute('required'),null);
await page.fill('#title','Panel');
for(const [selector,key,error] of [['#groups input:enabled[value="g_one"]','g_one','Grupi i studentëve'],['#teachers input[value="t_one"]','t_one','Mësimdhënësi']]) {
 await page.locator(selector).check();
 for(const source of ['fet','booking']) {
  await page.evaluate(({source,key})=>{window.testStore.set('weeklyResources/5',{busyKeys:source==='fet'?[key+'__p01']:[]});window.testStore.set('eventDays/2026-10-23',{bookings:source==='booking'?{[key+'__p01']:'occupied'}:{}})},{source,key});
  await submitBooking();
  assert.equal(await page.locator('#message').textContent(),error+' nuk është i lirë në intervalin e përzgjedhur.');
  assert.equal(await page.locator('#booking-message').textContent(),error+' nuk është i lirë në intervalin e përzgjedhur.');
  assert.equal(await page.locator('#booking-message').isVisible(),true);
  assert.ok(await page.locator('#booking-message').evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight}));
 }
 await page.locator(selector).uncheck();
}
await page.selectOption('#room','r_123456abcdef');
await page.evaluate(()=>window.testStore.set('weeklyResources/5',{busyKeys:['r_123456abcdef__p01']}));
await submitBooking();
assert.equal(await page.locator('#message').textContent(),'Salla nuk është e lirë në intervalin e përzgjedhur.');
await page.locator('#groups input:enabled').first().check();await page.locator('#teachers input').first().check();
await page.evaluate(()=>{window.testStore.set('weeklyResources/5',{busyKeys:['g_one__p01','r_123456abcdef__p01']});window.testStore.set('eventDays/2026-10-23',{bookings:{t_one__p01:'occupied'}})});
await submitBooking();
assert.deepEqual((await page.locator('#booking-message').textContent()).split('\n'),[
 'Grupi i studentëve nuk është i lirë në intervalin e përzgjedhur.',
 'Salla nuk është e lirë në intervalin e përzgjedhur.',
 'Mësimdhënësi nuk është i lirë në intervalin e përzgjedhur.'
]);
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/new')),false);
await page.evaluate(()=>{window.testStore.set('weeklyResources/5',{busyKeys:[]});window.testStore.set('eventDays/2026-10-23',{bookings:{}})});
await page.locator('#groups input:enabled').first().check();await page.locator('#groups input:enabled').last().check();
await page.locator('#teachers input').first().check();await page.locator('#teachers input').last().check();
await submitBooking();
await page.waitForFunction(()=>window.testStore.has('reservations/new'));
assert.deepEqual(await page.evaluate(()=>{const d=window.testStore.get('reservations/new');return [d.groupIds,d.teacherIds,d.onlineUrl,d.isPublic]}),[['g_one','g_two'],['t_one','t_two'],'',false]);
assert.equal(await page.evaluate(()=>Object.keys(window.testStore.get('eventDays/2026-10-23').bookings).length),10);
// Editing pre-fills the form, preserves identity, and ignores its own occupancy.
const original=await page.evaluate(()=>window.testStore.get('reservations/new'));
await page.locator('#my-reservations .slot').filter({hasText:original.title}).getByRole('button',{name:'Redaktoni',exact:true}).click();
assert.equal(await page.locator('#title').inputValue(),original.title);
await submitBooking();assert.match(await page.locator('#booking-message').textContent(),/Nuk keni bërë ndryshime/);
await page.fill('#title','Rezervimi i ndryshuar');
await page.selectOption('#event-type','Zëvendësim i mësimit');
for(const kind of ['groups','teachers'])for(const input of await page.locator(`#${kind} input:enabled`).all())await input.uncheck();
await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/të paktën një grup/);
assert.match(await page.locator('#booking-message').textContent(),/të paktën një mësimdhënës/);
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').title),original.title);
for(const kind of ['groups','teachers'])for(const input of await page.locator(`#${kind} input:enabled`).all())await input.check();
await page.selectOption('#replacement-course','Rezervimi i ndryshuar');await page.fill('#replacement-date','2026-10-23');
await page.selectOption('#replacement-lesson-type','exercises');await page.selectOption('#replacement-course-type','elective');
await submitBooking();
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').title),'Rezervimi i ndryshuar');
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').ownerUid),'teacher');
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').revision),1);
assert.equal(await page.evaluate(()=>window.testStore.get('modificationNotifications/new__1').status),'recorded');
await page.locator('#my-reservations .slot').filter({hasText:'Rezervimi i ndryshuar'}).getByRole('button',{name:'Redaktoni',exact:true}).click();
assert.equal(await page.locator('#replacement-lesson-type').inputValue(),'exercises');assert.equal(await page.locator('#replacement-course-type').inputValue(),'elective');
await page.selectOption('#from','p03');await page.selectOption('#through','p04');await submitBooking();
assert.equal(await page.evaluate(()=>window.testStore.get('eventDays/2026-10-23').bookings['g_one__p01']),undefined);
assert.equal(await page.evaluate(()=>window.testStore.get('eventDays/2026-10-23').bookings['g_one__p03']),'new');
await page.locator('#my-reservations .slot').filter({hasText:'Rezervimi i ndryshuar'}).getByRole('button',{name:'Redaktoni',exact:true}).click();
await page.evaluate(()=>window.testStore.set('weeklyResources/5',{busyKeys:['g_one__p05']}));
await page.selectOption('#from','p05');await page.selectOption('#through','p05');await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/Grupi i studentëve nuk është i lirë/);
assert.deepEqual(await page.evaluate(()=>window.testStore.get('reservations/new').periodIds),['p03','p04']);
await page.locator('#stop-editing').click();
await page.locator('#my-reservations .slot').filter({hasText:'Rezervimi i ndryshuar'}).getByRole('button',{name:'Redaktoni',exact:true}).click();
await page.evaluate(()=>{const b=window.testStore.get('reservations/new');window.testStore.set('reservations/new',{...b,revision:3})});
await page.selectOption('#replacement-course','Seminar');await submitBooking();
assert.match(await page.locator('#booking-message').textContent(),/ndryshuar ndërkohë/);
await page.locator('#stop-editing').click();
await page.evaluate(async()=>{
 window.testStore.set('reservations/someone',{date:'2026-10-23',roomId:'',periodIds:['p01'],title:'Rezervimi i kolegut',ownerUid:'someone',creatorName:'Kolegu'});
 window.testStore.set('publicBookings/someone',{title:'Rezervimi i kolegut'});
 await window.testAuth({uid:'teacher',displayName:'Mësimdhënës'});
});
assert.equal(await page.locator('#my-reservations').getByText(/Rezervimi i kolegut/).count(),0);
assert.equal(await page.locator('#reservations-heading').textContent(),'Rezervimet e mia');
await page.evaluate(async()=>{
 window.testStore.set('users/manager',{active:true,role:'admin',canCancelAll:true});
 await window.testAuth({uid:'manager',displayName:'Administratori'});
});
assert.equal(await page.locator('#reservations-heading').textContent(),'Të gjitha rezervimet');
await page.locator('#my-reservations .slot').filter({hasText:'Rezervimi i ndryshuar'}).getByRole('button',{name:'Redaktoni',exact:true}).click();
assert.match(await page.locator('#edit-notice').textContent(),/njoftohet me email/);
await page.selectOption('#event-type','Panel');await page.fill('#title','Ndryshuar nga administratori');await submitBooking();
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').replacementDate),undefined);
for(const field of ['lessonType','courseType'])assert.equal(await page.evaluate(field=>window.testStore.get('reservations/new')[field],field),undefined);
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').courseSource),undefined);
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').ownerUid),'teacher');
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').creatorName),'Mësimdhënës');
assert.equal(await page.evaluate(()=>window.testStore.get('modificationNotifications/new__4').booking.title),'Ndryshuar nga administratori');
assert.equal(await page.evaluate(()=>window.testStore.get('modificationNotifications/new__4').before.title),'Rezervimi i ndryshuar');

await page.locator('#my-reservations .slot').filter({hasText:'Rezervimi i kolegut'}).getByRole('button',{name:'Anuloni',exact:true}).click();
assert.equal(await page.locator('#cancel-reason-field').isVisible(),true);
await page.locator('#cancel-dialog button[value="cancel"]').click();
assert.match(await page.locator('#cancel-error').textContent(),/Shkruani arsyen/);
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/someone')),true);
await page.fill('#cancel-reason','   ');
await page.locator('#cancel-dialog button[value="cancel"]').click();
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/someone')),true);
await page.fill('#cancel-reason','Salla nevojitet për një aktivitet të fakultetit.');
await page.locator('#cancel-dialog button[value="cancel"]').click();
await page.waitForFunction(()=>!window.testStore.has('reservations/someone'));
assert.equal(await page.evaluate(()=>window.testStore.has('publicBookings/someone')),false);
assert.equal(await page.evaluate(()=>window.testStore.get('cancellationNotifications/someone').reason),'Salla nevojitet për një aktivitet të fakultetit.');
assert.equal(await page.evaluate(()=>window.testStore.get('cancellationNotifications/someone').booking.ownerUid),'someone');
// Special-room requests remain private until an elevated user approves them.
await page.evaluate(async()=>{
 window.testStore.set('rooms/r_a8ae63f60a13',{name:'Salla 127'});
 window.testStore.set('rooms/r_9c3ca97a27ce',{name:'Salla 102'});
 window.testStore.set('users/teacher',{active:true,role:'teacher'});
 await window.testAuth({uid:'teacher',displayName:'Mësimdhënës',email:'test@example.test'});
});
for(const room of ['r_9c3ca97a27ce','r_a8ae63f60a13']){
 await page.selectOption('#room',room);await page.selectOption('#event-type','Zëvendësim i mësimit');
 assert.equal(await page.locator('#makeup-room-notice').isVisible(),true);
 assert.match(await page.locator('#makeup-room-notice').textContent(),/102 dhe 127/);
 assert.equal(await page.locator('#booking-submit').isDisabled(),true);
 await page.locator('#booking-form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
 assert.match(await page.locator('#booking-message').textContent(),/nuk mund të rezervoni/);
 assert.equal(await page.locator('#reservation-dialog').isVisible(),false);
 assert.equal(await page.evaluate(()=>window.testStore.has('reservationRequests/new')),false);
 await page.selectOption('#languagePicker','en');
 assert.match(await page.locator('#makeup-room-notice').textContent(),/cannot book make-up classes in rooms 102 and 127/);
 await page.selectOption('#languagePicker','sq');
 await page.selectOption('#event-type','Panel');assert.equal(await page.locator('#booking-submit').isEnabled(),true);
}
await page.selectOption('#room','r_123456abcdef');await page.selectOption('#event-type','Zëvendësim i mësimit');
assert.equal(await page.locator('#makeup-room-notice').isVisible(),false);assert.equal(await page.locator('#booking-submit').isEnabled(),true);
await page.selectOption('#room','r_a8ae63f60a13');
await page.selectOption('#event-type','Panel');
await page.fill('#title','Kërkesa për sallën 127');
await page.selectOption('#from','p01');await page.selectOption('#through','p02');
for(const kind of ['groups','teachers'])for(const input of await page.locator(`#${kind} input:enabled`).all())await input.uncheck();
await page.selectOption('#visibility','private');
assert.match(await page.locator('#booking-submit').textContent(),/Dërgoni kërkesën/);
const beforePublic=await page.evaluate(()=>JSON.stringify([...window.testStore].filter(([k])=>k.startsWith('publicBookings/'))));
await submitBooking();
assert.equal(await page.evaluate(()=>window.testStore.has('reservationRequests/new')),true);
await page.waitForFunction(()=>document.querySelector('#booking-receipt .status-pending'));
assert.equal(await page.locator('#booking-receipt .calendar-actions').count(),0);
assert.equal(await page.evaluate(()=>window.testStore.get('requestNotifications/new').status),'pending');
assert.equal(await page.evaluate(()=>window.testStore.get('requestNotifications/new').booking.title),'Kërkesa për sallën 127');
assert.equal(await page.evaluate(()=>JSON.stringify([...window.testStore].filter(([k])=>k.startsWith('publicBookings/')))),beforePublic);
assert.match(await page.locator('#reservation-requests').textContent(),/Në pritje/);
assert.equal(await page.locator('#reservation-requests').getByRole('button',{name:'Tërhiqni kërkesën',exact:true}).count(),1);
assert.equal(await page.locator('#reservation-requests').getByRole('button',{name:'Miratoni',exact:true}).count(),0);
await page.evaluate(async()=>{
 window.testStore.set('users/admin',{active:true,role:'admin',canCancelAll:true});
 window.testStore.delete('reservations/new');window.testStore.delete('publicBookings/new');
 await window.testAuth({uid:'admin',displayName:'Administrator',email:'admin@example.test'});
});
await page.locator('#reservation-requests').getByRole('button',{name:'Miratoni',exact:true}).click();
await page.locator('#request-decision-dialog button[value="confirm"]').click();
assert.match(await page.locator('#request-decision-error').textContent(),/Shkruani arsyen/);
await page.fill('#request-decision-reason','Miratohet përdorimi për aktivitetin.');
await page.locator('#request-decision-dialog button[value="confirm"]').click();
await page.waitForFunction(()=>!window.testStore.has('reservationRequests/new'));
assert.equal(await page.evaluate(()=>window.testStore.get('reservations/new').ownerUid),'teacher');
assert.equal(await page.evaluate(()=>window.testStore.get('publicBookings/new').title),'Kërkesa për sallën 127');
assert.equal(await page.evaluate(()=>window.testStore.get('requestDecisions/new').outcome),'approved');
assert.equal(await page.evaluate(()=>window.testStore.get('requestDecisions/new').status),'pending');
await page.evaluate(()=>{
 const booking={...window.testStore.get('reservations/new'),title:'Kërkesa e dytë'};
 window.testStore.set('reservationRequests/reject',booking);
 window.testStore.set('reservationRequests/conflict',booking);
});
await page.click('#refresh-requests');
await page.locator('.request-card').filter({hasText:'Kërkesa e dytë'}).first().getByRole('button',{name:'Refuzoni',exact:true}).click();
await page.fill('#request-decision-reason','Salla nevojitet për një aktivitet tjetër.');
await page.locator('#request-decision-dialog button[value="confirm"]').click();
await page.waitForFunction(()=>!window.testStore.has('reservationRequests/reject'));
assert.equal(await page.evaluate(()=>window.testStore.has('reservations/reject')),false);
assert.equal(await page.evaluate(()=>window.testStore.get('requestDecisions/reject').status),'pending');
await page.evaluate(()=>{
 for(const id of ['new','reject']){
  const d=window.testStore.get('requestDecisions/'+id);
  window.testStore.set('requestDecisions/'+id,{...d,createdAt:{seconds:1793260800},booking:{...d.booking,createdAt:{seconds:1793174400},groupIds:['g_one','g_two'],teacherIds:['t_one','t_two'],isPublic:true,mode:'online',onlineUrl:'https://example.test/event',description:'Paragrafi i parë\n\n<img src=x onerror=alert(1)>'}});
 }
});
await page.click('#refresh-requests');
await page.locator('summary').filter({hasText:'Vendimet për kërkesat'}).click();
await page.waitForFunction(()=>document.querySelector('#request-decisions').textContent.includes('Paragrafi i parë'));
assert.equal(await page.locator('#request-decisions .decision-card').count(),2);
for(const card of await page.locator('#request-decisions .decision-card').all()){
 const text=await card.textContent();
 for(const value of ['Mësimdhënës','Salla 127','08:00–08:30','Grupi 1, Grupi 2','Mësimdhënësi 1, Mësimdhënësi 2','Përfshijeni në emailin javor','Online','Administrator','Kërkesa u dërgua më','Vendimi u mor më','Arsyeja e vendimit','Paragrafi i parë'])assert.ok(text.includes(value),value);
 assert.equal(await card.locator('a').getAttribute('href'),'https://example.test/event');
 assert.equal(await card.locator('img').count(),0);
 assert.equal(await card.locator('dd').filter({hasText:'Paragrafi i parë'}).textContent(),'Paragrafi i parë\n\n<img src=x onerror=alert(1)>');
}
assert.match(await page.locator('.decision-card h3').first().textContent(),/Miratuar/);
assert.match(await page.locator('.decision-card h3').last().textContent(),/Refuzuar/);
await page.setViewportSize({width:375,height:812});
assert.equal(await page.locator('.decision-details').first().evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
await page.setViewportSize({width:1280,height:720});

await page.locator('#reservation-requests').getByRole('button',{name:'Miratoni',exact:true}).click();
await page.fill('#request-decision-reason','Miratim');
await page.locator('#request-decision-dialog button[value="confirm"]').click();
await page.waitForFunction(()=>document.querySelector('#reservation-requests').textContent.includes('Salla nuk është e lirë'));
assert.equal(await page.evaluate(()=>window.testStore.has('reservationRequests/conflict')),true);
await page.evaluate(()=>{window.testFail=true});await page.click('#refresh-availability');
await page.waitForFunction(()=>document.getElementById('message').textContent.includes('Shërbimi nuk është'));
assert.doesNotMatch(await page.locator('#message').textContent(),/English SDK/);
// Deep links survive sign-in and map the finishing time to the inclusive last period.
await page.goto('https://booking.test/?date=2026-10-23&room=Salla%20014&start=08%3A30&end=09%3A30&signedout=1');
await page.waitForFunction(()=>window.testAuth);
assert.equal(await page.locator('#app').isVisible(),false);
await page.evaluate(()=>window.testAuth({uid:'teacher',displayName:'Mësimdhënës',email:'test@example.test'}));
assert.equal(await page.locator('#booking-section').getAttribute('open'),'');
assert.equal(await page.locator('#requests-section').getAttribute('open'),null);
assert.equal(await page.locator('#reservations-section').getAttribute('open'),null);
assert.equal(await page.locator('#date').inputValue(),'2026-10-23');
assert.equal(await page.locator('#room').inputValue(),'r_123456abcdef');
assert.equal(await page.locator('#from').inputValue(),'p03');
assert.equal(await page.locator('#through').inputValue(),'p06');
await page.selectOption('#from','p04');assert.equal(await page.locator('#from').inputValue(),'p04');
await page.selectOption('#through','p07');assert.equal(await page.locator('#through').inputValue(),'p07');
await page.goto('https://booking.test/?date=2026-10-23&room=Unknown&start=08:30&end=09:30');
await page.waitForFunction(()=>document.getElementById('booking-message').textContent.includes('nuk është e vlefshme'));
await page.goto('https://booking.test/?date=2026-10-23&room=Salla%20014&start=08:00&end=12:30');
await page.waitForFunction(()=>document.getElementById('booking-message').textContent.includes('16'));
assert.equal(await page.locator('#through').inputValue(),'p18');
// Local today stays in the main list; earlier dates are collapsed and newest first.
await page.clock.setFixedTime(new Date('2026-10-22T22:30:00Z'));
await page.goto('https://booking.test/');
await page.waitForSelector('#app:not([hidden])');
assert.equal(await page.locator('.app-panel[open]').count(),1);
// Verify booking-only navigation, then expose shared controls in this mock
// fixture to exercise the existing combined booking/management workflows.
for(const id of ['requests-section','email-delivery-section','reservations-section'])assert.equal(await page.locator('#'+id).isVisible(),false);
await page.evaluate(()=>{for(const id of ['requests-section','email-delivery-section','reservations-section'])document.getElementById(id).hidden=false;});
for(const id of ['booking-section','requests-section','reservations-section'])if(await page.locator('#'+id).getAttribute('open')===null)await page.locator('#'+id+' > summary').click();
await page.waitForFunction(()=>document.getElementById('slots').children.length===18);
await page.evaluate(async()=>{
 const sample=window.testStore.get('reservations/existing');
 for(const [id,date,ownerUid] of [['past-old','2026-10-20','teacher'],['past-new','2026-10-22','teacher'],['future','2026-10-24','teacher'],['other-past','2026-10-21','other']])window.testStore.set('reservations/'+id,{...sample,title:id,date,ownerUid});
 await window.testAuth({uid:'teacher',displayName:'Mësimdhënës',email:'test@example.test'});
});
assert.match(await page.locator('#my-reservations').textContent(),/Mbledhje/);
assert.match(await page.locator('#my-reservations').textContent(),/future/);
assert.doesNotMatch(await page.locator('#my-reservations').textContent(),/past/);
assert.equal(await page.locator('#past-reservations-section').getAttribute('open'),null);
assert.equal(await page.locator('#past-reservations-summary').textContent(),'Rezervimet e kaluara (2)');
assert.match(await page.locator('#past-reservations .slot').first().textContent(),/past-new/);
await page.fill('#reservation-search','PAST-NEW');
assert.equal(await page.locator('#past-reservations .slot:visible').count(),1);
assert.equal(await page.locator('#my-reservations .slot:visible').count(),0);
assert.match(await page.locator('#reservation-search-results').textContent(),/1 rezervime të kaluara/);
await page.fill('#reservation-search','future');
assert.equal(await page.locator('#my-reservations .slot:visible').count(),1);
assert.equal(await page.locator('#past-reservations .slot:visible').count(),0);
await page.fill('#reservation-search','not-a-match');
assert.match(await page.locator('#my-reservations').textContent(),/Nuk ka rezervime që përputhen/);
await page.fill('#reservation-search','');

assert.doesNotMatch(await page.locator('#past-reservations').textContent(),/other-past/);
await page.click('#past-reservations-summary');
assert.equal(await page.locator('#past-reservations .slot').first().isVisible(),true);
await page.evaluate(async()=>{
 window.testStore.set('users/admin',{active:true,role:'admin',canCancelAll:true});
 await window.testAuth({uid:'admin',displayName:'Administrator',email:'admin@example.test'});
});
assert.match(await page.locator('#past-reservations').textContent(),/other-past/);
assert.equal(await page.locator('#past-reservations-summary').textContent(),'Rezervimet e kaluara (3)');
await page.clock.setFixedTime(new Date('2026-10-25T12:00:00Z'));
await page.evaluate(()=>window.testAuth({uid:'teacher',displayName:'Mësimdhënës',email:'test@example.test'}));
assert.match(await page.locator('#my-reservations').textContent(),/Nuk ka rezervime për sot/);
assert.equal(await page.locator('#past-reservations-summary').textContent(),'Rezervimet e kaluara (4)');
// Notification visibility and administrator retry use the existing worker queue.
await page.evaluate(()=>{
 window.testStore.set('mailSettings/publicEvents',{enabled:true,recipients:['active@example.test','optedout@example.test']});
 window.testStore.set('publicEventRecipients/optedout',{recipient:'optedout@example.test',unsubscribed:true});
 window.testStore.set('publicEventWeeks/2026-10-19',{weekStart:'2026-10-19',bookingIds:[]});
 window.testStore.set('publicEventDeliveries/digest',{weekStart:'2026-10-19',bookingIds:[],recipient:'active@example.test',status:'failed',attempts:5});
 window.testStore.set('cancellationNotifications/mail-own',{booking:{ownerUid:'teacher',title:'Email personal',date:'2026-10-23',creatorName:'Teacher'},status:'failed',attempts:5});
 window.testStore.set('cancellationNotifications/mail-other',{booking:{ownerUid:'other',title:'Email privat i tjetrit',date:'2026-10-23'},status:'sent'});
});
await page.locator('#email-delivery-section summary').click();
await page.waitForFunction(()=>document.querySelector('#email-delivery-list').textContent.includes('Email personal'));
assert.doesNotMatch(await page.locator('#email-delivery-list').textContent(),/Email privat i tjetrit/);
assert.equal(await page.locator('#email-delivery-list button').count(),0);
await page.evaluate(()=>window.testAuth({uid:'admin',displayName:'Administrator',email:'admin@example.test'}));
await page.locator('#email-delivery-section summary').click();
await page.waitForFunction(()=>document.querySelector('#email-delivery-list').textContent.includes('Email privat i tjetrit'));
const digestCard=page.locator('#email-delivery-list article').filter({hasText:'Përmbledhje javore · E hënë · 19 tetor 2026'});
assert.match(await digestCard.textContent(),/Dështuar: 1 · Në pritje: 0/);
assert.doesNotMatch(await digestCard.textContent(),/48 orë/);
await digestCard.getByRole('button',{name:'Riprovoni dërgimin'}).click();
await page.waitForFunction(()=>window.testStore.get('publicEventDeliveries/digest').status==='pending');
const retryCard=page.locator('#email-delivery-list article').filter({hasText:'Email personal'});
await retryCard.getByRole('button',{name:'Riprovoni dërgimin'}).click();
await page.waitForFunction(()=>window.testStore.get('cancellationNotifications/mail-own').status==='pending');
assert.equal(await page.evaluate(()=>window.testStore.get('cancellationNotifications/mail-own').attempts),0);
await page.goto('https://booking.test/?section=requests&signedout=1');
await page.waitForFunction(()=>window.testAuth);
await page.evaluate(async()=>{window.testStore.set('users/admin',{active:true,role:'admin',canCancelAll:true});await window.testAuth({uid:'admin',displayName:'Bardhok Bashota',email:'bardhok.bashota@uni-pr.edu'});});
assert.equal(await page.locator('#management-panel').isVisible(),false);
assert.equal(await page.locator('#approval-inbox-panel').isVisible(),true);
assert.equal(await page.locator('#management-status').inputValue(),'pending');
assert.equal(await page.locator('#requests-heading').textContent(),'Kërkesat për miratim');
// The dedicated management route keeps authentication and role scoping.
await page.clock.setFixedTime(new Date('2026-10-23T10:00:00Z'));
await page.goto('https://booking.test/?section=my-reservations&signedout=1');
await page.waitForFunction(()=>window.testAuth);
assert.equal(await page.locator('#app').isVisible(),false);
assert.equal(await page.locator('header h1').textContent(),'Rezervimet e mia');
assert.equal(await page.locator('[data-my-reservations]').getAttribute('aria-current'),'page');
assert.match(await page.locator('#staff-access-status').textContent(),/Hyni me llogarinë tuaj institucionale/);
await page.evaluate(()=>window.testAuth({uid:'teacher',displayName:'Mësimdhënës',email:'test@example.test'}));
await page.waitForSelector('#app:not([hidden])');
assert.equal(await page.locator('#reservation-entry').isVisible(),false);
assert.equal(await page.locator('#management-panel').isVisible(),true);
assert.equal(await page.locator('#requests-section').isVisible(),false);
assert.equal(await page.locator('#reservations-section').isVisible(),false);
assert.equal(await page.locator('#requests-heading').textContent(),'Kërkesat e mia');
assert.equal(await page.locator('#reservations-heading').textContent(),'Rezervimet e mia');
assert.match(await page.locator('#management-scope').textContent(),/vetëm.*tuaja/);
assert.equal(await page.locator('#booking-help').isVisible(),false);
await page.locator('#management-results').getByRole('button',{name:'Redaktoni',exact:true}).first().click();
assert.equal(await page.locator('#reservation-entry').isVisible(),true);
await page.locator('#stop-editing').click();
assert.equal(await page.locator('#reservation-entry').isVisible(),false);
await page.setViewportSize({width:390,height:844});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
await page.setViewportSize({width:1280,height:720});

await page.evaluate(async()=>{window.testStore.set('users/admin',{active:true,role:'admin',canCancelAll:true});await window.testAuth({uid:'admin',displayName:'Administrator',email:'admin@example.test'});});
assert.match(await page.locator('#management-scope').textContent(),/vetëm.*tuaja/);
await page.selectOption('#management-owner','everyone');
assert.match(await page.locator('#management-scope').textContent(),/të gjithë përdoruesve/);
// The booking tabs share the public site's saved preference, without translating stored data.
await page.clock.setFixedTime(new Date('2026-10-23T10:00:00Z'));
await page.goto('https://booking.test/?section=booking&signedout=1');
await page.waitForFunction(()=>window.testAuth);
await page.selectOption('#languagePicker','en');
assert.equal(await page.locator('html').getAttribute('lang'),'en');
assert.equal(await page.locator('#login').textContent(),'Sign in with Google');
assert.equal(await page.locator('header h1').textContent(),'Faculty room booking');
assert.match(await page.locator('#staff-access-status').textContent(),/Sign in with your institutional account/);
await page.evaluate(()=>window.testAuth({uid:'teacher',displayName:'Mësimdhënës',email:'test@example.test'}));
await page.waitForSelector('#app:not([hidden])');
assert.equal(await page.locator('#requests-section').isVisible(),false);
assert.equal(await page.locator('#booking-submit').textContent(),'Create reservation');
assert.equal(await page.locator('#room option:checked').textContent(),'Room 014');
if(process.env.FET_BOOKING_LANGUAGE_SCREENSHOTS)await page.screenshot({path:'/tmp/fet-booking-language-desktop.png'});
assert.match(await page.locator('#groups').textContent(),/Group 1/);
await page.selectOption('#event-type','Mbledhje');
await page.locator('#title').fill('Mbledhje');
assert.equal(await page.locator('#event-type option:checked').textContent(),'Meeting');
await page.selectOption('#visibility','public');
const originalDescription='Përshkrimi origjinal '+Array(98).fill('hollësi').join(' ');
await page.locator('#description').fill(originalDescription);
await page.locator('#notification-options').evaluate(el=>el.open=true);
await page.locator('#student-emails').fill('a@student.uni-pr.edu');
await page.locator('#groups input:enabled').first().check();
await page.selectOption('#through','p02');
await page.selectOption('#languagePicker','sq');
assert.equal(await page.locator('#title').inputValue(),'Mbledhje');
assert.equal(await page.locator('#description').inputValue(),originalDescription);
assert.equal(await page.locator('#groups input:enabled').first().isChecked(),true);
await page.selectOption('#languagePicker','en');
await page.locator('#booking-submit').click();
assert.equal(await page.locator('#reservation-heading').textContent(),'Confirm reservation');
assert.match(await page.locator('#reservation-summary').textContent(),/Meeting/);
assert.match(await page.locator('#reservation-summary').textContent(),/Mbledhje/);
assert.match(await page.locator('#reservation-summary').textContent(),/Përshkrimi origjinal/);
await page.evaluate(()=>{const picker=document.getElementById('languagePicker');picker.value='sq';picker.dispatchEvent(new Event('change'));});
assert.equal(await page.locator('#reservation-heading').textContent(),'Konfirmoni rezervimin');
await page.evaluate(()=>{const picker=document.getElementById('languagePicker');picker.value='en';picker.dispatchEvent(new Event('change'));});
await page.locator('#reservation-dialog button[value=confirm]').click();
await page.waitForFunction(()=>!document.querySelector('#booking-submit').disabled);
assert.match(await page.locator('#booking-message').textContent(),/Reservation created successfully/);
const savedBooking=await page.evaluate(()=>window.testStore.get('reservations/new'));
assert.equal(savedBooking.eventType,'Mbledhje');assert.equal(savedBooking.title,'Mbledhje');
assert.equal(savedBooking.creatorName,'Mësimdhënës');assert.equal(savedBooking.description,originalDescription);
assert.deepEqual(savedBooking.groupIds,['g_one']);
assert.deepEqual(await page.evaluate(()=>window.testStore.get('studentNotifications/new').recipients),['a@student.uni-pr.edu']);
await page.selectOption('#languagePicker','sq');
assert.match(await page.locator('#booking-message').textContent(),/Rezervimi u krijua me sukses/);
assert.match(await page.locator('#booking-receipt').textContent(),/Rezervimi shfaqet në orarin zyrtar/);
await page.selectOption('#languagePicker','en');
assert.match(await page.locator('#booking-receipt').textContent(),/The reservation appears in the official timetable/);
// Switching tabs via their URLs retains English, while records stay scoped by role.
await page.goto('https://booking.test/?section=my-reservations');
await page.waitForSelector('#app:not([hidden])');
assert.equal(await page.locator('#languagePicker').inputValue(),'en');
assert.equal(await page.locator('header h1').textContent(),'My reservations');
assert.equal(await page.locator('#requests-heading').textContent(),'My requests');
assert.equal(await page.locator('#reservations-heading').textContent(),'My reservations');
assert.match(await page.locator('#email-delivery-section summary').textContent(),/Email notification status/);
assert.match(await page.locator('#management-scope').textContent(),/Only your/);
assert.equal(await page.locator('#management-panel').isVisible(),true);
if(process.env.FET_BOOKING_LANGUAGE_SCREENSHOTS)await page.screenshot({path:'/tmp/fet-management-language-desktop.png'});
await page.locator('#management-results').getByRole('button',{name:'Edit',exact:true}).first().click();
await page.selectOption('#event-type','Panel');
await page.locator('#title').fill('Tekst i ruajtur gjatë ndërrimit');
await page.selectOption('#languagePicker','sq');
assert.equal(await page.locator('#title').inputValue(),'Tekst i ruajtur gjatë ndërrimit');
assert.equal(await page.locator('#booking-heading').textContent(),'Redaktoni rezervimin');
await page.selectOption('#languagePicker','en');await page.locator('#stop-editing').click();
assert.equal(await page.locator('#reservation-entry').isVisible(),false);
await page.setViewportSize({width:390,height:844});
assert.equal(await page.locator('#languagePicker').isVisible(),true);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
if(process.env.FET_BOOKING_LANGUAGE_SCREENSHOTS){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:'/tmp/fet-management-language-mobile.png'});}
// Email-status labels and reviewer actions are translated; queue data and reasons are not.
await page.evaluate(async()=>{
 const sample=window.testStore.get('reservations/existing');
 window.testStore.set('studentNotifications/lang-email',{booking:{...sample,title:'Titull origjinal',creatorName:'Arta'},kind:'students',status:'pending'});
 window.testStore.set('reservationRequests/lang-request',{...sample,ownerUid:'teacher',title:'Kërkesë origjinale',creatorName:'Arta',eventType:'Mbledhje',groupIds:[],teacherIds:[],description:'Përshkrim origjinal',isPublic:false,mode:'physical',onlineUrl:''});
 window.testStore.set('users/admin',{active:true,role:'admin',canCancelAll:true});
 await window.testAuth({uid:'admin',displayName:'Administrator',email:'admin@example.test'});
});
await page.selectOption('#management-owner','everyone');
if(await page.locator('#email-delivery-section').getAttribute('open')===null)await page.locator('#email-delivery-section > summary').click();
await page.getByRole('button',{name:'Refresh status',exact:true}).click();
await page.waitForFunction(()=>document.getElementById('email-delivery-list').textContent.includes('Student notification'));
assert.match(await page.locator('#email-delivery-list').textContent(),/Status: Pending/);
assert.match(await page.locator('#email-delivery-list').textContent(),/Titull origjinal/);
await page.locator('#management-results').getByRole('button',{name:'Reject',exact:true}).click();
assert.equal(await page.locator('#request-decision-heading').textContent(),'Reject request');
await page.locator('#request-decision-reason').fill('Arsyeja origjinale');
await page.locator('#request-decision-dialog').getByRole('button',{name:'Confirm decision',exact:true}).click();
await page.waitForFunction(()=>window.testStore.has('requestDecisions/lang-request'));
assert.equal(await page.evaluate(()=>window.testStore.get('requestDecisions/lang-request').reason),'Arsyeja origjinale');
assert.equal(await page.evaluate(()=>window.testStore.get('requestDecisions/lang-request').booking.eventType),'Mbledhje');
assert.equal(await page.evaluate(()=>window.testStore.get('requestDecisions/lang-request').outcome),'rejected');
await page.selectOption('#languagePicker','sq');
// Staff tools appear only after access is verified; anonymous and denied visitors
// get a usable entrance, account recovery and a direct route to the public timetable.
await page.setViewportSize({width:1440,height:1000});
await page.goto('https://booking.test/?section=my-reservations&signedout=1');
await page.waitForFunction(()=>window.testAuth);
assert.equal(await page.locator('#staff-access').isVisible(),true);
assert.equal(await page.locator('#login').isEnabled(),true);
assert.equal(await page.locator('a[data-staff-entry]').isVisible(),true);
assert.equal(await page.locator('[data-my-reservations]').isVisible(),false);
assert.equal(await page.locator('#booking-help').isVisible(),false);
assert.equal(await page.locator('.rail-links a:visible').count(),7);
assert.equal(await page.locator('#staff-access a').getAttribute('href'),'https://filozofiku.github.io/');
await page.evaluate(()=>window.testAuth({uid:'student',email:'student@student.uni-pr.edu'}));
assert.match(await page.locator('#staff-access-status').textContent(),/Kjo llogari nuk ka qasje/);
assert.equal(await page.locator('#switch-account').isVisible(),true);
assert.equal(await page.locator('#login').isVisible(),false);
assert.equal(await page.locator('#app').isVisible(),false);
assert.equal(await page.locator('[data-my-reservations]').isVisible(),false);
await page.selectOption('#languagePicker','en');
assert.match(await page.locator('#staff-access-status').textContent(),/This account does not have access/);
assert.equal(await page.locator('a[data-staff-entry]').innerText(),'Sign in to book');
await page.selectOption('#languagePicker','sq');
await page.locator('#switch-account').click();
assert.equal(await page.locator('#login').isVisible(),true);
await page.evaluate(async()=>{window.testStore.set('users/inactive',{active:false});await window.testAuth({uid:'inactive',email:'inactive@uni-pr.edu'});});
assert.match(await page.locator('#staff-access-status').textContent(),/Kjo llogari nuk ka qasje/);
await page.evaluate(async()=>{window.testStore.set('users/nonstaff',{active:true,role:'student'});await window.testAuth({uid:'nonstaff',email:'nonstaff@uni-pr.edu'});});
assert.equal(await page.locator('[data-my-reservations]').isVisible(),false);
assert.match(await page.locator('#staff-access-status').textContent(),/Kjo llogari nuk ka qasje/);
await page.evaluate(async()=>{window.testFail=true;await window.testAuth({uid:'teacher',email:'teacher@uni-pr.edu'});});
assert.equal(await page.locator('#retry-access').isVisible(),true);
assert.equal(await page.locator('[data-my-reservations]').isVisible(),false);
await page.evaluate(()=>{window.testFail=false;});
await page.locator('#retry-access').click();
await page.waitForSelector('#app:not([hidden])');
assert.equal(await page.locator('#staff-access').isVisible(),false);
assert.equal(await page.locator('[data-my-reservations]').isVisible(),true);
assert.equal(await page.locator('a[data-staff-entry]').isVisible(),false);
assert.equal(await page.locator('#reports-link').isVisible(),false);
await page.evaluate(async()=>{
 window.testStore.set('users/manager',{active:true,role:'admin',canCancelAll:true});
 await window.testAuth({uid:'manager',email:'jon.konjufca@uni-pr.edu'});
});
assert.equal(await page.locator('.rail-links a[data-staff-only]:visible').count(),5);
await page.selectOption('#languagePicker','en');
assert.equal(await page.locator('#reports-link').isVisible(),true);
assert.equal(await page.locator('#reports-link').textContent(),'Statistics and reports');
await page.selectOption('#languagePicker','sq');
await page.locator('#logout').click();
assert.equal(await page.locator('[data-my-reservations]').isVisible(),false);
assert.equal(await page.locator('#reports-link').isVisible(),false);
assert.equal(await page.locator('#staff-access').isVisible(),true);
// A late profile response cannot expose a signed-out user's staff navigation.
await page.evaluate(()=>{window.testAccessDelay=new Promise(resolve=>window.testReleaseAccess=resolve);window.testAuth({uid:'teacher'});});
assert.equal(await page.locator('[data-my-reservations]').isVisible(),false);
await page.evaluate(()=>window.testAuth(null));
await page.evaluate(()=>{window.testReleaseAccess();window.testAccessDelay=null;});
assert.equal(await page.locator('[data-my-reservations]').isVisible(),false);
await page.setViewportSize({width:390,height:844});
assert.equal(await page.locator('a[data-staff-entry]').isVisible(),true);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
await page.screenshot({path:'/tmp/fet-staff-signin-mobile.png',fullPage:true});
await page.setViewportSize({width:1440,height:1000});
await page.screenshot({path:'/tmp/fet-staff-signin-desktop.png',fullPage:true});
// Older imports name whole-year courses separately from numbered student groups.
const politicsCourses=['Hyrje në shkencën politike','Sistemi politik i Kosovës','Makroekonomi','Shkrim akademik dhe mendim kritik','Gjuhë angleze'];
await page.goto('https://booking.test/');
await page.waitForSelector('#app:not([hidden])');
await page.evaluate(async titles=>{
 const year='Shkenca Politike-1BA',group1=year+'-Grupi 1',group2=year+'-Grupi 2';
 const catalog=window.testStore.get('resourceCatalog/current');
 window.testStore.set('resourceCatalog/current',{...catalog,groups:{g_one:group1,g_two:group2},groupNames:{g_one:group1+' Automatic Subgroup',g_two:group2+' Automatic Subgroup'}});
 const activities=Object.fromEntries(titles.map((subject,i)=>['p0'+(i+1),{subject,studentSets:year}]));
 activities.p06={subject:titles[0],studentSets:group1};activities.p07={subject:'Vetëm grupi 2',studentSets:group2};
 window.testStore.set('weeklyRooms/1__r_123456abcdef',{activities});
 await window.testAuth({uid:'teacher',email:'teacher@uni-pr.edu'});
},politicsCourses);
await page.waitForSelector('#app:not([hidden])');
if(await page.locator('#booking-section').getAttribute('open')===null)await page.locator('#booking-section > summary').click();
await page.selectOption('#event-type','Zëvendësim i mësimit');
await page.locator('#groups input:enabled[value="g_one"]').check();
assert.deepEqual((await page.locator('#replacement-course option').evaluateAll(options=>options.filter(option=>option.value).map(option=>option.textContent))).sort(),[...politicsCourses].sort());
await page.selectOption('#replacement-course','Makroekonomi');
await page.selectOption('#languagePicker','en');
assert.equal(await page.locator('#replacement-course').inputValue(),'Makroekonomi');
assert.equal(await page.locator('#replacement-course option').count(),6);
await page.locator('#groups input:enabled[value="g_two"]').check();
assert.equal(await page.locator('#replacement-course option').count(),7);
assert.equal(await page.locator('#replacement-course').inputValue(),'Makroekonomi');
// Elevated management keeps access to make-up classes in both special rooms.
await page.evaluate(async()=>{
 window.testStore.set('rooms/r_9c3ca97a27ce',{name:'Salla 102'});
 window.testStore.set('rooms/r_a8ae63f60a13',{name:'Salla 127'});
 window.testStore.set('users/manager',{active:true,role:'admin',canCancelAll:true});
 await window.testAuth({uid:'manager',displayName:'Administrator',email:'admin@example.test'});
});
for(const room of ['r_9c3ca97a27ce','r_a8ae63f60a13']){
 await page.selectOption('#room',room);await page.selectOption('#event-type','Zëvendësim i mësimit');
 assert.equal(await page.locator('#makeup-room-notice').isVisible(),false);
 assert.equal(await page.locator('#booking-submit').isEnabled(),true);
}
assert.deepEqual(errors,[]);
console.log('Booking checks passed: staff navigation, denied accounts, access recovery, sign-out races, Albanian/English tabs, saved language, draft preservation, approvals, email status, unchanged stored values, validation, booking/cancellation, and mobile layout.');
}finally{await browser.close();}
