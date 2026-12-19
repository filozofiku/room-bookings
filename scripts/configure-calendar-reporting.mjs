// Dedicated write-only registry identity. Never uses the email worker credentials.
import admin from 'firebase-admin';
import {readFileSync,writeFileSync} from 'node:fs';
import config from '../public-schedule/firebase-config.js';
if(process.argv.length!==3||process.argv[2]!=='--apply')throw Error('Usage: node scripts/configure-calendar-reporting.mjs --apply');
const credentials=process.env.GOOGLE_APPLICATION_CREDENTIALS?JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8')):null;
const credential=credentials?.type==='service_account'&&credentials.private_key?admin.credential.cert(credentials):admin.credential.applicationDefault();
admin.initializeApp({credential,projectId:config.projectId});
try{
 const auth=admin.auth(),uid='calendar-reporting-worker';let user;
 try{user=await auth.getUser(uid);}catch(error){if(error.code!=='auth/user-not-found')throw error;user=await auth.createUser({uid});}
 if(user.disabled||user.email||user.providerData.length||Object.keys(user.customClaims||{}).some(key=>key!=='calendarReportingWorker'))throw Error('Unexpected registry worker identity');
 await auth.setCustomUserClaims(uid,{calendarReportingWorker:true});
 const custom=await auth.createCustomToken(uid),response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key='+config.apiKey,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:custom,returnSecureToken:true}),signal:AbortSignal.timeout(30000)}),data=await response.json();
 if(!response.ok||!data.idToken||!data.refreshToken)throw Error('Registry worker sign-in failed');
 const identity=await auth.verifyIdToken(data.idToken);if(identity.uid!==uid||identity.calendarReportingWorker!==true)throw Error('Unexpected registry worker token');
 const file='.playwright-mcp/calendar-reporting.secret.json';
 writeFileSync(file,JSON.stringify({SUBSCRIPTION_REPORTING_REFRESH_TOKEN:data.refreshToken}),{mode:0o600,flag:'wx'});
 const ref=admin.firestore().doc('reportSettings/subscriptions');
 await admin.firestore().runTransaction(async tx=>{const snap=await tx.get(ref);if(!snap.data()?.calendarTrackedFrom)tx.set(ref,{calendarTrackedFrom:admin.firestore.FieldValue.serverTimestamp()},{merge:true});});
 console.log('Restricted registry worker configured. Private configuration saved to '+file+'. No emails sent.');
}finally{await admin.app().delete();}
