// Run with Admin credentials locally, or the restricted reporting worker in CI.
// Only aggregate counts are written to the report; identities are never logged.
import config from '../public-schedule/firebase-config.js';
import {encode,decode} from '../mailer/firestore-rest.js';
import {countStudentSubscriptions} from '../src/subscription-reporting.js';
const args=process.argv.slice(2),apply=args.includes('--apply'),local=args.includes('--admin');
if(args.some(arg=>!['--apply','--admin'].includes(arg)))throw Error('Usage: node scripts/sync-subscription-reporting.mjs [--apply] [--admin]');
let token,app;
try{
 if(local){const {default:admin}=await import('firebase-admin');app=admin.initializeApp({credential:admin.credential.applicationDefault(),projectId:config.projectId});token=(await app.options.credential.getAccessToken()).access_token;}
 else{
  const refresh=process.env.REPORTING_FIREBASE_REFRESH_TOKEN;if(!refresh)throw Error('Missing reporting worker configuration');
  const response=await fetch('https://securetoken.googleapis.com/v1/token?key='+config.apiKey,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:refresh}),signal:AbortSignal.timeout(30000)}),data=await response.json();
  if(!response.ok||data.user_id!=='reporting-worker'||!data.id_token)throw Error('Reporting worker authentication failed');token=data.id_token;
 }
 const base=`https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/(default)/documents`;
 async function request(path,options={}){const response=await fetch(base+path,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Subscription reporting source failed ('+response.status+')');return response.json();}
 async function rows(collection){let pageToken='',rows=[];do{const data=await request('/'+collection+'?pageSize=1000'+(pageToken?'&pageToken='+encodeURIComponent(pageToken):''));rows.push(...(data.documents||[]).map(doc=>decode({mapValue:{fields:doc.fields}})));if(rows.length>100000)throw Error('Subscription reporting collection too large');pageToken=data.nextPageToken||'';}while(pageToken);return rows;}
 const [emails,calendar]=await Promise.all([rows('scheduleSubscriptions'),rows('calendarSubscriberReports')]);
 const counts=countStudentSubscriptions(emails,calendar);
 if(apply){
  const fields=encode({...counts,status:'ready'}).mapValue.fields;
  await request(':commit',{method:'POST',body:JSON.stringify({writes:[{update:{name:base.replace('https://firestore.googleapis.com/v1/','')+'/reportSettings/subscriptions',fields},updateMask:{fieldPaths:Object.keys(fields)},updateTransforms:[{fieldPath:'updatedAt',setToServerValue:'REQUEST_TIME'},{fieldPath:'lastSuccessAt',setToServerValue:'REQUEST_TIME'}]}]})});
 }
 console.log(JSON.stringify({apply,...counts}));
}catch{console.error('Subscription statistics could not be synchronized. Previous counts were preserved.');process.exitCode=1;}
finally{if(app)await app.delete();}
