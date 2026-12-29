import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(process.env.TEST_MODULES_DIR?`${process.env.TEST_MODULES_DIR}/package.json`:import.meta.url);
const {chromium}=require('playwright');
const fixture=readFileSync('tests/booking-app.browser.mjs','utf8');
const subgroupFixture=JSON.parse(readFileSync('tests/fixtures/planning-subgroups.json','utf8'));
let {authModule,firestoreModule}=new Function(fixture.slice(fixture.indexOf('const authModule='),fixture.indexOf('const browser='))+';return {authModule,firestoreModule}')();
firestoreModule=firestoreModule.replace("export const doc=", "let nextId=0;export const doc=").replace("db+'/new'","db+'/new'+(++nextId)");
const seed=`
import {durationPeriods,planningCohorts} from '/src/teaching-plan-model.js';
import {teachingCohorts} from '/src/teaching-model.js';
store.clear();const term='next-semester-2027';
store.set('users/teacher',{active:true,role:'teacher',departmentRole:'chair',teachingDepartmentIds:['histori']});
store.set('users/admin',{active:true,role:'teacher',canCancelAll:true});
store.set('users/other',{active:true,role:'teacher',email:'secretary@example.test'});
store.set('settings/control',{bookingOpen:false,regularClassesVersion:'current-semester'});
store.set('teachingConfig/current',{enabled:true,mode:'planning',label:'Semestri i ardhshëm',semesterId:term,roomIds:['r02','r03','r127'],mondayBlockedRoomIds:['r02'],durationPeriods:durationPeriods(periods),cohorts:{eg_11:{name:'Histori-2BA',departmentId:'histori',groupIds:['g1','g2']}}});
const config=store.get('teachingConfig/current');for(const [id,name,departmentId] of [['eg_08','Filozofi Politike-1MA','filozofi'],['eg_09','Filozofi Politike-2MA','filozofi'],['eg_14','Koha e Re-2MA','histori'],['eg_20','Psikologji Klinike dhe Komuniteti-2MA','psikologji'],['eg_22','Psikologji Shkollore dhe Këshillim-2MA','psikologji'],['eg_31','Marrëdhënie Ndërkombëtare dhe Diplomaci-2MA','shkenca_politike'],['eg_36','Sociologji-2MA','sociologji']])config.cohorts[id]={name,departmentId,groupIds:['g1']};
store.set('resourceCatalog/current',{rooms:{r02:'Salla 02',r03:'Salla 03',r102:'Salla 102',r127:'Salla 127'},teachers:{t1:'Teacher 1',t2:'Teacher 2',t3:'Teacher 3'},groups:{g1:'Histori-2BA-Zgjedhore 1',g2:'Histori-2BA-Zgjedhore 2'}});
const subgroupCatalog=${JSON.stringify(subgroupFixture)};Object.assign(store.get('resourceCatalog/current').groups,subgroupCatalog.groups);store.get('resourceCatalog/current').groupNames=subgroupCatalog.groupNames;Object.assign(config.cohorts,planningCohorts(teachingCohorts(subgroupCatalog),subgroupCatalog));
store.set('teachingActivities/old',{title:'Current semester imported class',departmentId:'histori',semesterId:'2026-fall',legacyClassId:'class-1'});
for(const p of periods)store.set('periods/'+p.id,p);
`;
firestoreModule+=seed;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date('2026-11-16T08:00:00Z'));
 await page.route('https://teaching.test/**',route=>{
  const path=new URL(route.request().url()).pathname;let body,contentType='text/javascript';
  if(path==='/teaching.html'){body=readFileSync('teaching.html','utf8');contentType='text/html';}
  else if(path==='/auth.js')body=authModule;
  else if(path==='/firestore.js')body=firestoreModule;
  else if(path==='/src/firebase.js')body='export const auth={};export const db={};';
  else if(path==='/university-shell.js')body=readFileSync('public/university-shell.js','utf8');
  else if(path==='/university-shell.css'){body=readFileSync('public/university-shell.css','utf8');contentType='text/css';}
  else if(path==='/university-logo.png')return route.fulfill({contentType:'image/png',body:readFileSync('public/university-logo.png')});
  else if((path.startsWith('/src/')||path.startsWith('/public-schedule/'))&&existsSync(path.slice(1))){body=readFileSync(path.slice(1),'utf8').replaceAll("'firebase/auth'","'/auth.js'").replaceAll("'firebase/firestore'","'/firestore.js'");if(path.endsWith('.css'))contentType='text/css';}
  else return route.abort();return route.fulfill({contentType,body});
 });
 await page.goto('https://teaching.test/teaching.html');await page.waitForSelector('#teaching-app:not([hidden])');
 await page.waitForFunction(()=>window.testQueries.includes('teachingPlans'));
 assert.deepEqual(await page.locator('#teaching-department option').evaluateAll(xs=>xs.map(x=>x.value).filter(Boolean)),['histori']);
 assert.equal(await page.locator('[data-teaching-tab="electives"]').isVisible(),false);
 assert.equal(await page.locator('.rail-links a[href*="panel=electives"]').count(),0);
 assert.equal(await page.locator('#session-date,#session-through,#session-mode,#session-link').count(),0);
 assert.equal(await page.locator('#session-activity option').count(),1);
 assert.equal(await page.locator('#session-room option[value=r102]').count(),0);
 assert.equal(await page.locator('#session-room option[value=r02]').count(),0);
 assert.equal(await page.locator('#session-room option[value=r127]').count(),1);
 assert.deepEqual(await page.locator('#session-duration option').evaluateAll(xs=>xs.map(x=>x.textContent)),['1 orë akademike — 45 minuta','2 orë akademike — 90 minuta','3 orë akademike — 135 minuta','4 orë akademike — 180 minuta']);
 await page.locator('[data-teaching-tab=activities]').click();assert.equal(await page.locator('label[for=activity-title]').textContent(),'Lënda (emri shqip)');assert.equal(await page.locator('label[for=activity-title-en]').textContent(),'Lënda (emri anglisht)');
 assert.equal(await page.locator('#activity-title').evaluate(el=>el.required),true);assert.equal(await page.locator('#activity-title-en').evaluate(el=>el.required),true);
 const queriesBeforeNames=await page.evaluate(()=>window.testQueries.length),activitiesBeforeNames=await page.evaluate(()=>[...window.testStore.keys()].filter(k=>k.startsWith('teachingActivities/')).length);
 await page.locator('#activity-title').fill('Lëndë shqip');await page.locator('#teaching-teachers input[value=t1]').check();await page.locator('#teaching-activity-form button[type=submit]').click();assert.equal(await page.locator('#activity-title-en').evaluate(el=>el.validity.valueMissing),true);
 await page.locator('#activity-title-en').fill('English name');await page.locator('#activity-title').fill('');await page.locator('#teaching-activity-form button[type=submit]').click();assert.equal(await page.locator('#activity-title').evaluate(el=>el.validity.valueMissing),true);
 await page.locator('#activity-title').fill('Lëndë shqip');await page.locator('#activity-title-en').fill('   ');await page.locator('#teaching-activity-form button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#teaching-status').textContent.includes('shqip dhe anglisht'));assert.equal(await page.evaluate(()=>window.testQueries.length),queriesBeforeNames);assert.equal(await page.evaluate(()=>[...window.testStore.keys()].filter(k=>k.startsWith('teachingActivities/')).length),activitiesBeforeNames);
 async function addActivity(title,teacher,type='elective'){
  await page.locator('[data-teaching-tab="activities"]').click();assert.equal(await page.locator('#activity-cohort option:checked').textContent(),'Histori-2BA');assert.equal((await page.locator('#activity-cohort').textContent()).includes('Zgjedhore'),false);
  await page.locator('#activity-title').fill(title);await page.locator('#activity-title-en').fill('English '+title);await page.locator('#activity-course-type').selectOption(type);for(const input of await page.locator('#teaching-teachers input:checked').all())await input.uncheck();await page.locator('#teaching-teachers input[value='+teacher+']').check();await page.locator('#teaching-activity-form button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('[data-teaching-panel="sessions"]').hidden===false&&!document.querySelector('#session-save').disabled);return page.locator('#session-activity').inputValue();
 }
 const a=await addActivity('New semester A','t1'),b=await addActivity('New semester B','t2'),required=await addActivity('Required course','t3','obligatory');
 const countBefore=await page.evaluate(()=>window.testQueries.length);await page.locator('#session-weekday').selectOption('2');assert.equal(await page.locator('#session-room option[value=r02]').count(),1);assert.equal(await page.evaluate(()=>window.testQueries.length),countBefore);
 async function save(activity,room='r02',duration='2'){
  if(!await page.locator('#session-activity').isDisabled())await page.locator('#session-activity').selectOption(activity);await page.locator('#session-room').selectOption(room);await page.locator('#session-duration').selectOption(duration);await page.locator('#session-from').selectOption('p01');
  await page.locator('#session-save').click();await page.waitForSelector('#teaching-confirm[open]');await page.locator('#teaching-confirm button[value=confirm]').click();await page.waitForFunction(()=>!document.querySelector('#session-save').disabled);
 }
 await save(a);assert.match(await page.locator('#teaching-status').textContent(),/u ruajt në planifikim/);await save(b,'r03');assert.match(await page.locator('#teaching-status').textContent(),/Grupi/);
 await page.evaluate(()=>window.testAuth({uid:'admin',displayName:'Admin',email:'admin@example.test'}));await page.waitForFunction(()=>document.querySelector('#teaching-department').options.length===8);
 await page.locator('#teaching-department').selectOption('histori');await page.waitForFunction(()=>document.querySelector('#session-activity').options.length===4);await page.locator('[data-teaching-tab=electives]').click();
 assert.equal(await page.locator('#pair-cohort option[value=eg_14]').count(),0);assert.equal(await page.locator('#pair-first option[value=\"'+required+'\"],#pair-second option[value=\"'+required+'\"]').count(),0);
 await page.locator('#pair-first').selectOption(a);assert.equal(await page.locator('#pair-second option[value=\"'+a+'\"]').count(),0);await page.locator('#pair-second').selectOption(b);await page.locator('#teaching-pair-form button[type=submit]').click();await page.waitForFunction(()=>document.querySelector('#teaching-pairs article'));
 for(const department of ['filozofi','histori','psikologji','shkenca_politike','sociologji']){await page.locator('#teaching-department').selectOption(department);await page.waitForFunction(()=>!document.querySelector('#teaching-department').disabled);const values=await page.locator('#activity-cohort option,#pair-cohort option').evaluateAll(xs=>xs.map(x=>x.value));assert.ok(!values.some(id=>['eg_09','eg_14','eg_20','eg_22','eg_31','eg_36'].includes(id)));if(department==='filozofi')assert.ok(values.includes('eg_08'));}
 await page.locator('#teaching-department').selectOption('histori');await page.waitForFunction(()=>!document.querySelector('#teaching-department').disabled);
 await page.locator('[data-teaching-tab=sessions]').click();await page.locator('#session-weekday').selectOption('2');await save(b,'r03');assert.match(await page.locator('#teaching-status').textContent(),/u ruajt në planifikim/);
 assert.equal(await page.locator('.teaching-session').count(),2);assert.equal(await page.locator('.planning-event').count(),2);
 const positions=await page.locator('.planning-event').evaluateAll(xs=>xs.map(x=>{const r=x.getBoundingClientRect();return {top:r.top,left:r.left,width:r.width};}));assert.equal(positions[0].top,positions[1].top);assert.notEqual(positions[0].left,positions[1].left);
 let planned=await page.evaluate(()=>[...window.testStore].filter(([k])=>k.startsWith('teachingPlans/')).map(([k,b])=>({id:k.split('/')[1],...b})));
 assert.ok(planned.every(b=>b.titleEn==='English '+b.title));assert.ok(planned.every(b=>b.mode==='physical'&&!('date' in b)&&b.periodIds.length===6));const first=planned.find(x=>x.teachingActivityId===a);
 await page.locator('.teaching-session[data-session-id="'+first.id+'"] button').first().click();await page.locator('#session-weekday').selectOption('3');await save(a,'r03','4');
 assert.match(await page.locator('#session-time-note').textContent(),/08:00–11:00/);assert.equal(await page.evaluate(id=>window.testStore.get('teachingPlans/'+id).periodIds.length,first.id),12);
 await page.locator('#session-weekday').selectOption('1');assert.equal(await page.locator('#session-room option[value=r02]').count(),0);await page.locator('#session-weekday').selectOption('3');
 await page.locator('.teaching-session[data-session-id="'+first.id+'"] button').last().click();await page.locator('#teaching-confirm button[value=confirm]').click();await page.waitForFunction(id=>!window.testStore.has('teachingPlans/'+id),first.id);
 assert.equal(await page.locator('.planning-event').count(),1);
 assert.equal(await page.evaluate(()=>[...window.testStore.keys()].filter(k=>/^(reservations|publicBookings|eventDays|teacherNotifications|scheduleChangeEvents)\//.test(k)).length),0);
 // Verify all six whole-year/group-1/group-2 triplets and persist the exact second-subgroup membership.
 const requested=[['eg_28','shkenca_politike','Administrim Publik-3BA'],['eg_16','psikologji','Psikologji-1BA'],['eg_17','psikologji','Psikologji-2BA'],['eg_32','sociologji','Sociologji-1BA'],['eg_26','shkenca_politike','Shkenca Politike-1BA'],['eg_27','shkenca_politike','Shkenca Politike-2BA']];
 for(const [id,department,name]of requested){await page.locator('#teaching-department').selectOption(department);await page.waitForFunction(()=>!document.querySelector('#teaching-department').disabled);await page.locator('[data-teaching-tab=activities]').click();for(const [value,label]of [[id,name],[id+'_g1',name+'-Grupi 1'],[id+'_g2',name+'-Grupi 2']])assert.equal(await page.locator('#activity-cohort option[value=\"'+value+'\"]').textContent(),label);await page.locator('#activity-cohort').selectOption(id);assert.match(await page.locator('#activity-cohort-info').textContent(),/të gjithë studentët/);await page.locator('#activity-cohort').selectOption(id+'_g1');assert.match(await page.locator('#activity-cohort-info').textContent(),/vetëm nëngrupin/);await page.locator('#activity-cohort').selectOption(id+'_g2');await page.locator('#activity-title').fill('Plan '+name+' Grupi 2');await page.locator('#activity-title-en').fill('English course '+name+' Group 2');await page.locator('#activity-course-type').selectOption('obligatory');for(const input of await page.locator('#teaching-teachers input:checked').all())await input.uncheck();await page.locator('#teaching-teachers input[value=t3]').check();await page.locator('#teaching-activity-form button[type=submit]').click();await page.waitForFunction(()=>!document.querySelector('#session-save').disabled&&document.querySelector('[data-teaching-panel=sessions]').hidden===false);const selected=await page.locator('#session-activity').inputValue();const stored=await page.evaluate(id=>window.testStore.get('teachingActivities/'+id),selected);assert.equal(stored.titleEn,'English course '+name+' Group 2');assert.equal(stored.cohortName,name+'-Grupi 2');assert.equal(stored.cohortId,id+'_g2');const expected=await page.evaluate(id=>window.testStore.get('teachingConfig/current').cohorts[id+'_g2'].groupIds,id);assert.deepEqual(stored.groupIds,expected);assert.equal(stored.groupIds.length,1);}
 await page.locator('#teaching-department').selectOption('histori');await page.waitForFunction(()=>!document.querySelector('#teaching-department').disabled);await page.locator('[data-teaching-tab=sessions]').click();
 await page.locator('#session-weekday').selectOption('2');await page.screenshot({path:'/tmp/fet-planning-desktop.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:'/tmp/fet-planning-mobile.png',fullPage:true});
 await page.locator('#languagePicker').selectOption('en');assert.equal(await page.locator('#session-duration option[value="4"]').textContent(),'4 academic hours — 180 minutes');assert.equal(await page.locator('[data-teaching-tab="sessions"]').textContent(),'Teaching sessions');assert.match(await page.locator('#teaching-sessions').textContent(),/English New semester B/);assert.match(await page.locator('#teaching-preview').textContent(),/English New semester B/);assert.equal(await page.locator('label[for=activity-title-en]').textContent(),'Course (English name)');await page.locator('#languagePicker').selectOption('sq');assert.match(await page.locator('#teaching-sessions').textContent(),/New semester B/);
 assert.deepEqual(errors,[]);console.log('PASS mandatory Albanian/English names, separate persistence and translated plan display; whole-year and subgroup selections for all six requested years; empty next-semester workspace, teacher-added activities, weekday and duration controls, room restrictions, exact pairs, weekly preview, editing, removal, English and mobile; no live reservations or notifications');
}finally{await browser.close();}
