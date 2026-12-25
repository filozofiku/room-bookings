import {collection,query,where,orderBy,limit,startAfter,documentId,getDocs} from 'firebase/firestore';
import {calendarInstant} from './calendar-export.js';
import {validReportDate} from './reporting-model.js';
export function reportBounds(start,end){
 if(!validReportDate(start)||!validReportDate(end)||start>end)throw Error('invalid-report-range');
 const next=new Date(end+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);
 const instant=date=>new Date(calendarInstant(date,'00:00').replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/,'$1-$2-$3T$4:$5:$6Z'));
 return {from:instant(start),until:instant(next.toISOString().slice(0,10))};
}
// Reports read every matching page, so totals never silently stop at a UI limit.
async function rows(db,name,constraints){
 const found=[];let cursor;
 do{
  const snapshot=await getDocs(query(collection(db,name),...constraints,...(cursor?[startAfter(cursor)]:[]),limit(250)));
  found.push(...snapshot.docs.map(d=>({...d.data(),id:d.id})));
  if(snapshot.docs.length<250)break;cursor=snapshot.docs.at(-1);
 }while(true);
 return found;
}
export async function loadReportData(db,{start,end}){
 const {from,until}=reportBounds(start,end);
 const between=field=>[where(field,'>=',from),where(field,'<',until),orderBy(field)];
 const before=field=>[where(field,'<',until),orderBy(field)];
 const plans={activityEvents:between('occurredAt'),reservations:between('createdAt'),reservationRequests:before('createdAt'),requestNotifications:before('createdAt'),requestDecisions:before('createdAt'),modificationNotifications:between('createdAt'),cancellationNotifications:between('createdAt'),publicEventDeliveries:between('createdAt'),timetableImports:between('appliedAt'),trafficDaily:[where(documentId(),'>=',start),where(documentId(),'<=',end),orderBy(documentId())]};
 const result=Object.fromEntries(await Promise.all(Object.entries(plans).map(async([name,constraints])=>[name,await rows(db,name,constraints)])));
 // A batch created earlier can send within this period or finish later. Include
 // later completions and active/failed jobs to retain exact recipient receipts.
 for(const name of ['studentNotifications','studentChangeNotifications']){
  const groups=await Promise.all([rows(db,name,between('createdAt')),rows(db,name,[where('sentAt','>=',from),orderBy('sentAt')]),rows(db,name,[where('lastAttemptAt','>=',from),orderBy('lastAttemptAt')]),rows(db,name,[where('status','in',['pending','retrying','sending','failed'])])]);
  result[name]=[...new Map(groups.flat().map(row=>[row.id,row])).values()];
 }
 return result;
}
