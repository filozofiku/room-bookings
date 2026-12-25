// Preview by default. Only create missing calendar days; preserve existing policy.
import admin from 'firebase-admin';
import {readFileSync,writeFileSync} from 'node:fs';
import {EXAM_SESSION} from '../public-schedule/exams.js';
const args=process.argv.slice(2);
if(args.some(arg=>arg!=='--apply'))throw Error('Usage: node scripts/configure-exam-session.mjs [--apply]');
const credentials=JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8'));
if(credentials.project_id!=='filozofiku')throw Error('Unexpected Firebase project');
admin.initializeApp({credential:admin.credential.cert(credentials)});
const db=admin.firestore();
try{
  const dates=[];
  for(let date=new Date(EXAM_SESSION.startDate+'T12:00:00Z');date.toISOString().slice(0,10)<=EXAM_SESSION.endDate;date.setUTCDate(date.getUTCDate()+1))dates.push(date.toISOString().slice(0,10));
  const plan=async tx=>{
    const snapshots=await Promise.all(dates.map(date=>tx?tx.get(db.doc('calendarDays/'+date)):db.doc('calendarDays/'+date).get()));
    const blocked=snapshots.filter(snap=>snap.exists&&!snap.data().bookingAllowed).map(snap=>snap.id);
    if(blocked.length)throw Error('Existing closed dates require review: '+blocked.join(', '));
    const missing=snapshots.filter(snap=>!snap.exists);
    return {snapshots,missing};
  };
  const preview=await plan();
  console.log(JSON.stringify({session:EXAM_SESSION,dates:dates.length,create:preview.missing.map(snap=>snap.id),apply:args.includes('--apply')},null,2));
  if(args.includes('--apply')){
    await db.runTransaction(async tx=>{
      const {snapshots,missing}=await plan(tx);
      writeFileSync('/tmp/fet-before-exam-session-'+Date.now()+'.json',JSON.stringify(snapshots.map(snap=>({id:snap.id,data:snap.data()||null}))),{mode:0o600});
      if(missing.length)tx.set(db.doc('publicSchedule/current'),{updatedAt:admin.firestore.FieldValue.serverTimestamp()});
      for(const snap of missing)tx.create(snap.ref,{weekday:String(new Date(snap.id+'T12:00:00Z').getUTCDay()),bookingAllowed:true,fetActive:false});
    });
    if((await plan()).missing.length)throw Error('Exam calendar verification failed');
    console.log('Exam calendar verified. Semester dates and teaching schedules are preserved.');
  }
}finally{await admin.app().delete();}
