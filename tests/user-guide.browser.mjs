import {authorizeStudentFixture} from './fixtures/student-session.mjs';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(process.env.TEST_MODULES_DIR+'/package.json');
const {chromium}=require('playwright');
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
async function serve(context){
 await context.route('**/*',route=>{
  const url=new URL(route.request().url()),path=url.pathname.slice(1)||'index.html';
  if(url.origin!=='https://guide.test'||!existsSync('public-schedule/'+path))return route.abort();
  const contentType=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/javascript';
  return route.fulfill({body:readFileSync('public-schedule/'+path),contentType});
 });
}
try{
 const context=await browser.newContext(),page=await context.newPage(),errors=[],requests=[];
 page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(request.url()));await serve(context);await authorizeStudentFixture(page);
 await page.goto('https://guide.test/guide.html');await page.waitForFunction(()=>document.getElementById('guide-search-status').textContent.includes('udhëzime'));
 assert.equal(await page.locator('.guide-topic').count(),26);
 assert.equal(await page.locator('.guide-section').count(),4);
 assert(await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(node=>node.id);return ids.length===new Set(ids).size;}),'IDs must be unique for search, labels and anchors');
 assert.equal(await page.locator('.guide-topic:not(:has(ol li))').count(),0,'Every task provides ordered instructions');
 assert(!requests.some(url=>/firebase|firestore|googleapis|WinterF_|staff-navigation|public-bookings/.test(url)),'Guide instructions need no timetable services');
 await page.click('#guide-collapse');assert.equal(await page.locator('.guide-topic[open]').count(),0);
 await page.fill('#guide-search','zhvendos');assert(await page.locator('.guide-topic:not([hidden])').count()>0);
 const filtered=await page.locator('.guide-topic[hidden]').count();assert(filtered>0);
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));assert.equal(await page.locator('.guide-topic[open]:not([hidden])').count(),26);
 await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));assert.equal(await page.locator('.guide-topic[hidden]').count(),filtered);
 await page.fill('#guide-search','no-results-example-xyz');assert.equal(await page.locator('.guide-topic:not([hidden])').count(),0);assert.match(await page.locator('#guide-search-status').textContent(),/Nuk u gjet/);
 await page.press('#guide-search','Escape');assert.equal(await page.locator('.guide-topic[hidden]').count(),0);assert.equal(await page.locator('.guide-topic[open]').count(),0,'Clearing search restores collapsed state');
 await page.fill('#guide-search','mesimdhenes');assert(await page.locator('.guide-topic:not([hidden])').count()>0,'Search ignores Albanian accents');
 await page.fill('#guide-search','calendar');assert(await page.locator('#guide-calendar').isVisible(),'English terms work in Albanian');
 await page.selectOption('#languagePicker','en');assert.equal(await page.locator('html').getAttribute('lang'),'en');assert.equal(await page.locator('h1').textContent(),'App guide');assert.match(await page.locator('#guide-calendar summary').textContent(),/calendar/i);
 assert.equal(await page.locator('.rail-links [aria-current=page]').getAttribute('aria-label'),'Guide');assert.match(await page.title(),/App guide/);
 await page.selectOption('#languagePicker','sq');assert.equal(await page.locator('h1').textContent(),'Udhëzuesi i platformës');
 await page.goto('https://guide.test/guide.html#guide-move-class');assert.equal(await page.locator('#guide-move-class').getAttribute('open'),'');
 await page.click('#guide-expand');assert.equal(await page.locator('.guide-topic[open]').count(),26);
 await page.click('#guide-collapse');await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile layout must fit viewport');
 await page.screenshot({path:'/tmp/fet-user-guide-mobile.png',fullPage:true});assert.deepEqual(errors,[]);
 await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'/tmp/fet-user-guide-desktop.png',fullPage:true});
 const noScript=await browser.newContext({javaScriptEnabled:false});await serve(noScript);const staticPage=await noScript.newPage();await staticPage.goto('https://guide.test/guide.html');assert.equal(await staticPage.locator('#studentet').isVisible(),false,'Guide stays locked when JavaScript is disabled');await noScript.close();
 const blocked=await browser.newContext();await serve(blocked);await blocked.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage blocked');}}));const blockedPage=await blocked.newPage();await authorizeStudentFixture(blockedPage);await blockedPage.goto('https://guide.test/guide.html');await blockedPage.selectOption('#languagePicker','en');assert.equal(await blockedPage.locator('h1').textContent(),'App guide');await blocked.close();
 // Both existing entry points expose the guide before any account service runs.
 for(const path of ['index.html','public-schedule/index.html']){
  const html=readFileSync(path,'utf8');await page.setContent(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
  const link=page.locator('[data-user-guide]');assert.equal(await link.isVisible(),true,path+' exposes documentation without signing in');assert.equal(await link.getAttribute('href'),'https://filozofiku.github.io/guide.html');assert.equal(await link.getAttribute('data-staff-only'),null);
 }
 console.log('User guide passed: authenticated access, ordered instructions, independent timetable loading, search, language switching, deep links, print state, mobile layout, disabled JavaScript/storage and both navigation entry points.');
}finally{await browser.close();}
