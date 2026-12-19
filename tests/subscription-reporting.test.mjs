import {test} from 'node:test';import assert from 'node:assert/strict';
import {countStudentSubscriptions,subscriptionSnapshot} from '../src/subscription-reporting.js';
import {summarizeReport,reportCsv} from '../src/reporting-model.js';
import {rememberSubscriberIdentity,reportPersonalConnection} from '../calendar-sync/reporting.js';
import {encodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
const selections={'{"kind":"teachers","name":"Teacher"}':'2026-12-20T00:00Z'};
const email=(address,patch={})=>({active:true,email:address,selections,...patch});
test('counts unique active student email accounts with actual selections and confirmed Google student accounts',()=>{
 const counts=countStudentSubscriptions([email('a@student.uni-pr.edu'),email('A@student.uni-pr.edu'),email('b@student.uni-pr.edu'),email('staff@uni-pr.edu'),email('off@student.uni-pr.edu',{active:false}),email('empty@student.uni-pr.edu',{selections:{}}),email('bad@student.uni-pr.edu',{selections:{bad:'ignored'}})],
 [{active:true,source:'google-calendar',identity:'student'},{active:true,source:'google-calendar',identity:'other'},{active:true,source:'google-calendar',identity:'unknown'},{active:false,source:'google-calendar',identity:'student'},{active:true,source:'link-click',identity:'student'}]);
 assert.deepEqual(counts,{emailActive:2,calendarActive:1,calendarUnclassified:1});
});
test('subscriber totals are current snapshots and never change with historical report filters; missing is not zero',()=>{
 const source={status:'ready',emailActive:3,calendarActive:2,calendarUnclassified:1,lastSuccessAt:'2026-12-20T00:00Z',calendarTrackedFrom:'2026-12-20T00:00Z'};
 const data={subscriptionSettings:source};const current=summarizeReport(data,{start:'2026-12-01',end:'2026-12-31'}),old=summarizeReport(data,{start:'2026-10-01',end:'2026-10-31'});
 assert.deepEqual(current.subscriptions,old.subscriptions);assert.equal(summarizeReport({}, {start:'2026-12-01',end:'2026-12-31'}).subscriptions,null);
 assert.equal(subscriptionSnapshot({...source,emailActive:-1}),null);assert.equal(subscriptionSnapshot({...source,calendarActive:1.5}),null);
 const csv=reportCsv(old);assert.match(csv,/"Email student subscribers","3","","2026-12-20T00:00:00.000Z"/);assert.doesNotMatch(csv,/@student|private@/);
});
const properties=()=>{const values=new Map();return {values,getProperty:key=>values.get(key)||null,setProperty:(key,value)=>values.set(key,value),deleteProperty:key=>values.delete(key)};};
test('identity comes from Google event creator, never titles, user-supplied addresses or widget clicks',()=>{
 const props=properties();rememberSubscriberIdentity(props,[{summary:'a@student.uni-pr.edu'}]);assert.equal(props.getProperty('personalSubscriberType'),null);
 rememberSubscriberIdentity(props,[{creator:{email:'A@STUDENT.UNI-PR.EDU'}}]);assert.equal(props.getProperty('personalSubscriberType'),'student');
 rememberSubscriberIdentity(props,[]);assert.equal(props.getProperty('personalSubscriberType'),'student');
 rememberSubscriberIdentity(props,[{creator:{email:'staff@uni-pr.edu'}}]);assert.equal(props.getProperty('personalSubscriberType'),'other');
});
test('calendar registry is idempotent per account, excludes preview, stops and clears correctly, never stores personal data',()=>{
 const props=properties(),settings=properties(),requests=[];settings.setProperty('SUBSCRIPTION_REPORTING_REFRESH_TOKEN','private-refresh');
 globalThis.PropertiesService={getScriptProperties:()=>settings};globalThis.Utilities={getUuid:()=> '00000000-0000-4000-8000-000000000001'};
 globalThis.UrlFetchApp={fetch:(url,options)=>{requests.push({url,options});return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(url.includes('securetoken')?{id_token:'private-id',user_id:'calendar-reporting-worker'}:{writeResults:[{}]})};}};
 let now=100000000;const report=automatic=>reportPersonalConnection({props,automatic,now:()=>now});
 report(true);assert.equal(requests.length,0,'preview or legacy activity has no personal connection');
 props.setProperty('personalCalendarProfile',encodeCalendarProfile({version:1,selections:[{kind:'teacher',id:'t_111111111111'}]}));props.setProperty('personalCalendarId','private-calendar');props.setProperty('personalSubscriberType','student');
 report(true);assert.equal(requests.length,2);const first=JSON.parse(requests[1].options.payload);assert.equal(first.writes[0].update.fields.active.booleanValue,true);assert.equal(first.writes[0].update.fields.identity.stringValue,'student');
 assert.doesNotMatch(requests[1].options.payload,/private-calendar|@student|t_111111111111|private-refresh/);report(true);assert.equal(requests.length,2,'no write for unchanged state within heartbeat interval');
 report(false);assert.equal(JSON.parse(requests.at(-1).options.payload).writes[0].update.fields.active.booleanValue,false);
 props.deleteProperty('personalCalendarProfile');report(false);assert.equal(requests.length,4,'same inactive state is idempotent');
 now+=86400001;report(false);assert.equal(requests.length,6,'heartbeat refreshes last known state');
 delete globalThis.PropertiesService;delete globalThis.Utilities;delete globalThis.UrlFetchApp;
});
