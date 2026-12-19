import {isStudentEmail,subscriptionSelections} from '../public-schedule/student-subscription-model.js';

// Count people/accounts, never the number of selected schedules. The two
// channels can overlap and must not be added to estimate a unique student total.
export function countStudentSubscriptions(emailSubscriptions,calendarConnections){
 const emails=new Set();
 for(const row of emailSubscriptions)if(row.active===true&&isStudentEmail(row.email)&&subscriptionSelections(row).length)emails.add(row.email.toLowerCase());
 const calendar=calendarConnections.filter(row=>row.active===true&&row.source==='google-calendar');
 return {emailActive:emails.size,calendarActive:calendar.filter(row=>row.identity==='student').length,calendarUnclassified:calendar.filter(row=>row.identity==='unknown').length};
}
export function subscriptionSnapshot(value){
 const keys=['emailActive','calendarActive','calendarUnclassified'];
 if(!value||!['ready','error'].includes(value.status)||!value.lastSuccessAt||!keys.every(key=>Number.isSafeInteger(value[key])&&value[key]>=0))return null;
 return Object.fromEntries(['status','lastSuccessAt','calendarTrackedFrom',...keys].map(key=>[key,value[key]]));
}
