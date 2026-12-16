import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(`${process.env.TEST_MODULES_DIR}/package.json`),{chromium}=require('playwright');
const source=readFileSync('public-schedule/index.html','utf8'),section=source.slice(source.indexOf('    <details id="studentEmailSubscriptions"'),source.indexOf('    <details id="scheduleChanges"')).replace(' hidden>','>');
const styles=[...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(match=>match[0]).join('');
const harness=`<!doctype html><html lang="sq"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">${styles}<link rel="stylesheet" href="/university-shell.css"></head><body>${section}<script type="module">
 import {createStudentSubscriptions} from '/student-subscriptions.js';
 import {EN} from '/i18n.js';
 window.saved=[{kind:'subgroups',name:'Group 1'},{kind:'rooms',name:'Room 1'},{kind:'activities',name:'booking',booking:true,id:'event',title:'Event',date:'2026-12-21',source:{kind:'reservations',name:'all'},lesson:{d:0,start:'09:00',end:'09:15',t:'Event',a:'',r:'',p:'',g:''}}];
 let user=window.initialAccount||null,watch,stored=null;window.fail=false;window.saves=0;window.apiCalls=0;window.reads=0;window.lang='sq';
 const api={currentUser:()=>user,watch:cb=>{watch=cb;cb(user);},login:async()=>{user={uid:'ana',email:window.loginEmail||'ana@student.uni-pr.edu',emailVerified:window.verified!==false};if(!window.silentLogin)await watch(user);return {user};},logout:async()=>{user=null;await watch(null);},timestamp:()=>({seconds:1}),read:async()=>{window.reads++;return stored;},resolve:async item=>item,
 save:async(uid,data)=>{if(window.fail)throw Error('offline');stored=data;window.stored=data;window.saves++;},stop:async()=>{stored={...stored,active:false,selections:{}};window.stored=stored;}};
 window.controller=createStudentSubscriptions({root:document.querySelector('details'),context:()=>({saved:window.saved}),t:(s,values={})=>Object.entries(values).reduce((text,[key,value])=>text.replaceAll('{'+key+'}',value),window.lang==='en'?(EN[s]||s):s),label:item=>item.title||item.name,connect:async()=>{window.apiCalls++;await new Promise(resolve=>window.finishConnection=resolve);return api;}});controller.render();
 </script></body></html>`;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://subscriptions.test/**',route=>{
  const path=new URL(route.request().url()).pathname.slice(1);if(!path)return route.fulfill({body:harness,contentType:'text/html'});
  if(!existsSync('public-schedule/'+path))return route.abort();return route.fulfill({body:readFileSync('public-schedule/'+path),contentType:path.endsWith('.css')?'text/css':'text/javascript'});
 });
 await page.goto('https://subscriptions.test/');assert.equal(await page.evaluate(()=>apiCalls),0,'loading a schedule does not load subscription services');
 await page.click('summary');await page.waitForFunction(()=>typeof window.finishConnection==='function');
 assert.equal(await page.locator('#studentEmailChoices input:disabled').count(),0,'choices work while sign-in services are still loading');
 await page.getByText('Group 1',{exact:true}).click();await page.locator('#studentEmailChoices input').nth(2).check();
 assert.equal(await page.locator('#studentEmailChoices input:checked').count(),2,'schedule names and checkboxes can be clicked before sign-in');
 await page.click('summary');await page.click('summary');assert.equal(await page.locator('#studentEmailChoices input:checked').count(),2);assert.equal(await page.evaluate(()=>apiCalls),1);
 await page.evaluate(()=>finishConnection());await page.waitForFunction(()=>!document.querySelector('#studentEmailLogin').disabled);
 assert.equal(await page.locator('#studentEmailChoices input').count(),3);assert.equal(await page.locator('#studentEmailSave').isVisible(),false);
 assert.equal(await page.locator('#studentEmailState').textContent(),'Nuk jeni abonuar.');assert.match(await page.locator('#studentEmailStatus').textContent(),/@student.uni-pr.edu/);
 await page.evaluate(()=>{window.loginEmail='jon.konjufca@uni-pr.edu';window.silentLogin=true;});
 for(let attempt=0;attempt<2;attempt++){
  await page.click('#studentEmailLogin');await page.waitForFunction(()=>!document.querySelector('#studentEmailLogin').disabled);
  assert.equal(await page.locator('#studentEmailState').textContent(),'Nuk jeni abonuar.');assert.match(await page.locator('#studentEmailIdentity').textContent(),/jon.konjufca@uni-pr.edu/);
  assert.match(await page.locator('#studentEmailStatus').textContent(),/Nuk jeni abonuar.*jon.konjufca@uni-pr.edu.*@student.uni-pr.edu/);assert.equal(await page.locator('#studentEmailStatus').getAttribute('role'),'alert');
  assert.equal(await page.locator('#studentEmailSave').isVisible(),false);assert.equal(await page.evaluate(()=>reads),0);assert.equal(await page.evaluate(()=>saves),0);
 }
 await page.evaluate(()=>document.getElementById('studentEmailSave').onclick());assert.equal(await page.evaluate(()=>saves),0,'the save handler independently rejects a non-student account');
 await page.locator('#studentEmailChoices input').first().uncheck();await page.locator('#studentEmailChoices input').first().check();await page.click('summary');await page.click('summary');
 assert.match(await page.locator('#studentEmailStatus').textContent(),/jon.konjufca@uni-pr.edu/,'rejected-account notice survives selections and reopening');
 assert((await page.locator('#studentEmailStatus').boundingBox()).y<(await page.locator('#studentEmailChoices').boundingBox()).y,'the rejection is above the choices');
 await page.evaluate(()=>{window.lang='en';controller.render();});assert.equal(await page.locator('#studentEmailState').textContent(),'You are not subscribed.');assert.match(await page.locator('#studentEmailStatus').textContent(),/jon.konjufca@uni-pr.edu is not a student email/);
 await page.screenshot({path:'/tmp/fet-subscription-staff-rejected-mobile.png',fullPage:true});await page.evaluate(()=>{window.lang='sq';window.silentLogin=false;controller.render();});
 await page.evaluate(()=>window.loginEmail='outside@gmail.com');await page.click('#studentEmailLogin');await page.waitForFunction(()=>!document.querySelector('#studentEmailLogin').disabled);
 assert.match(await page.locator('#studentEmailStatus').textContent(),/@student.uni-pr.edu/);assert.equal(await page.locator('#studentEmailSave').isVisible(),false);
 await page.evaluate(()=>{window.loginEmail='ana@student.uni-pr.edu';window.verified=false;});await page.click('#studentEmailLogin');await page.waitForFunction(()=>!document.querySelector('#studentEmailLogin').disabled);assert.equal(await page.locator('#studentEmailSave').isVisible(),false);
 await page.evaluate(()=>{window.verified=true;window.silentLogin=true;});await page.click('#studentEmailLogin');await page.waitForSelector('#studentEmailSave:visible');
 assert.equal(await page.locator('#studentEmailChoices input:checked').count(),2,'visitor choices survive rejected accounts and verified student sign-in');
 await page.locator('#studentEmailChoices input').nth(0).uncheck();await page.locator('#studentEmailChoices input').nth(2).uncheck();
 await page.click('#studentEmailSave');assert.match(await page.locator('#studentEmailStatus').textContent(),/së paku një/);
 await page.locator('#studentEmailChoices input').nth(0).check();await page.locator('#studentEmailChoices input').nth(2).check();await page.click('#studentEmailSave');
 await page.waitForFunction(()=>window.saves===1);assert.equal(await page.evaluate(()=>Object.keys(stored.selections).length),2);assert.equal(await page.locator('#studentEmailStop').isVisible(),true);
 assert.equal(await page.locator('#studentEmailState').textContent(),'Abonimi është aktiv.');
 await page.locator('#studentEmailChoices input').first().uncheck();await page.click('summary');await page.click('summary');assert.equal(await page.locator('#studentEmailChoices input:checked').count(),1,'reopening keeps unsaved checkbox edits');await page.locator('#studentEmailChoices input').first().check();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/fet-student-subscriptions-active-mobile.png',fullPage:true});
 // Saved subscriptions remain visible when local selections are removed.
 await page.evaluate(()=>{window.saved=[];controller.render();});assert.equal(await page.locator('#studentEmailChoices input').count(),2);
 await page.click('summary');await page.click('summary');await page.waitForFunction(()=>!document.querySelector('#studentEmailSave').disabled);assert.equal(await page.locator('#studentEmailChoices input:checked').count(),2);
 await page.evaluate(()=>window.fail=true);await page.locator('#studentEmailChoices input').first().uncheck();await page.click('#studentEmailSave');await page.waitForFunction(()=>!document.querySelector('#studentEmailSave').disabled);assert.match(await page.locator('#studentEmailStatus').textContent(),/nuk u ruajtën/);assert.equal(await page.evaluate(()=>Object.keys(stored.selections).length),2);
 await page.click('#studentEmailStop');await page.waitForFunction(()=>stored.active===false);assert.equal(await page.locator('#studentEmailStop').isVisible(),false);assert.match(await page.locator('#studentEmailStatus').textContent(),/u ndal/);
 assert.equal(await page.locator('#studentEmailState').textContent(),'Nuk jeni abonuar.');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:'/tmp/fet-student-subscriptions-mobile.png',fullPage:true});
 await page.click('#studentEmailLogout');await page.waitForSelector('#studentEmailLogin:visible');assert.deepEqual(errors,[]);
 await page.addInitScript(()=>window.initialAccount={uid:'staff',email:'jon.konjufca@uni-pr.edu',emailVerified:true});
 await page.reload();await page.click('summary');await page.waitForFunction(()=>typeof window.finishConnection==='function');await page.evaluate(()=>finishConnection());
 await page.waitForFunction(()=>document.querySelector('#studentEmailSubscriptions').dataset.subscriptionState==='ineligible');assert.match(await page.locator('#studentEmailStatus').textContent(),/Nuk jeni abonuar.*jon.konjufca@uni-pr.edu/);assert.equal(await page.evaluate(()=>reads),0);assert.equal(await page.evaluate(()=>saves),0);
 console.log('Student subscription browser checks passed: clickable labels and checkboxes before sign-in/loading, draft preservation through sign-in/reopening, student authentication, multiple selections, persistence, failures, stopping notifications and mobile layout.');
}finally{await browser.close();}
