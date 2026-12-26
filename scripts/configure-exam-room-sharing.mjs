// Preview by default. Upgrade only the January exam dates, in one transaction.
import admin from 'firebase-admin';
import {readFileSync,writeFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
import {EXAM_SESSION} from '../public-schedule/exams.js';
import {changeOccupancy,sharedDay,sharedStorage} from '../src/booking-occupancy.js';
const key=JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8'));
if(key.project_id!=='filozofiku')throw Error('Unexpected Firebase project');
admin.initializeApp({credential:admin.credential.cert(key)});
const db=admin.firestore(),apply=process.argv.includes('--apply'),dates=[];
for(let day=new Date(EXAM_SESSION.startDate+'T12:00:00Z');day.toISOString().slice(0,10)<=EXAM_SESSION.endDate;day.setUTCDate(day.getUTCDate()+1))dates.push(day.toISOString().slice(0,10));
const refs=dates.map(date=>db.doc('eventDays/'+date));
const query=db.collection('reservations').where('date','>=',EXAM_SESSION.startDate).where('date','<=',EXAM_SESSION.endDate);
function prepare(bookings,snapshots){
 return snapshots.map((snapshot,i)=>{
  const rows=bookings.docs.filter(doc=>doc.data().date===dates[i]);
  let expected=sharedStorage(snapshot.data())?{...sharedDay(),examRoomStorage:snapshot.data().examRoomStorage}:{bookings:{}},desired=sharedDay();
  for(const row of rows){expected=changeOccupancy(expected,row.id,null,row.data());desired=changeOccupancy(desired,row.id,null,row.data());}
  const before=snapshot.data()||{bookings:{}};
  if(!isDeepStrictEqual(before.bookings,expected.bookings)||sharedStorage(before)&&(!isDeepStrictEqual(before.examRooms,expected.examRooms)||!isDeepStrictEqual(before.examBusy,expected.examBusy)))throw Error('Occupancy does not match reservations for '+dates[i]);
  desired.changedReservationId=before.changedReservationId||rows.at(-1)?.id||'';
  return {ref:refs[i],before: snapshot.exists?before:null,after:desired,changed:!isDeepStrictEqual(before,desired)};
 });
}
try{
 if(!apply){const [bookings,snapshots]=await Promise.all([query.get(),db.getAll(...refs)]);const changes=prepare(bookings,snapshots);console.log(JSON.stringify({apply:false,reservations:bookings.size,days:dates.length,changes:changes.filter(row=>row.changed).length}));}
 else{
  const result=await db.runTransaction(async tx=>{
   const control=await tx.get(db.doc('settings/control'));
   if(control.data()?.slotStorage!=='resources-v2'||control.data()?.csvImportPending||control.data()?.resourcesMigrationPending)throw Error('Database is not ready for migration');
   const bookings=await tx.get(query),snapshots=await tx.getAll(...refs),changes=prepare(bookings,snapshots);
   const backup='/tmp/fet-before-exam-room-sharing-'+Date.now()+'.json';
   writeFileSync(backup,JSON.stringify({project:key.project_id,days:changes.map(row=>({date:row.ref.id,data:row.before}))}),{mode:0o600});
   for(const change of changes.filter(row=>row.changed))tx.set(change.ref,change.after);
   if(changes.some(row=>row.changed))tx.set(db.doc('publicSchedule/current'),{updatedAt:admin.firestore.FieldValue.serverTimestamp()});
   return {apply:true,reservations:bookings.size,days:dates.length,changes:changes.filter(row=>row.changed).length,backup};
  });console.log(JSON.stringify(result));
 }
}finally{await admin.app().delete();}
