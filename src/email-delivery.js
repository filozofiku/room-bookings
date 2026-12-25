import {weekForDate} from './public-event-week.js';
import {collection,doc,getDocs,getDoc,query,where,runTransaction,serverTimestamp,orderBy,limit,startAfter} from 'firebase/firestore';
export const EMAIL_QUEUES={teacherNotifications:'Njoftim për mësimdhënësit',studentChangeNotifications:'Ndryshim / anulim për studentët',studentNotifications:'Njoftim për studentët',cancellationNotifications:'Anulim',modificationNotifications:'Ndryshim',requestDecisions:'Vendim për kërkesën',requestNotifications:'Kërkesë për miratim'};
export function deliveryLabel(status){return {pending:'Në pritje',retrying:'Në pritje — riprovim automatik',sending:'Në proces dërgimi',sent:'Dërguar',failed:'Dështuar',skipped:'Nuk u dërgua','awaiting-approval':'Në pritje të miratimit',cancelled:'Nuk u dërgua — kërkesë e refuzuar ose e tërhequr',recorded:'Pa email — ndryshim nga vetë krijuesi'}[status]||'Status i panjohur';}
export async function retryEmail(db,path,user){
 if(![...Object.keys(EMAIL_QUEUES),'publicEventDeliveries'].includes(path.split('/')[0]))throw Error('invalid-queue');
 return runTransaction(db,async tx=>{const ref=doc(db,path),snap=await tx.get(ref);if(!snap.exists()||snap.data().status!=='failed')return false;
 tx.update(ref,{status:'pending',attempts:0,retryRequestedAt:serverTimestamp(),retryRequestedBy:user.uid});return true;});
}
export async function loadEmailDeliveries(db,user,elevated,{page={},week=weekForDate(new Date().toISOString().slice(0,10)).start,older=false,previous={}}={}){
 const cursors={},more={};
 const notices=(await Promise.all(Object.keys(EMAIL_QUEUES).map(async name=>{
  if(older&&!page.more?.[name])return [];
  const ref=collection(db,name),owner=elevated?[]:[where('booking.ownerUid','==',user.uid)];
  const recent=await getDocs(query(ref,...owner,orderBy('createdAt','desc'),...(older&&page.cursors?.[name]?[startAfter(page.cursors[name])]:[]),limit(20)));
  cursors[name]=recent.docs.at(-1)||page.cursors?.[name];more[name]=recent.docs.length===20;
  // Keep actionable older failures visible without reading completed history.
  const active=older?{docs:[]}:await getDocs(query(ref,...owner,where('status','in',['pending','retrying','sending','failed']),limit(50)));
  const rows=new Map([...active.docs,...recent.docs].map(d=>[d.id,d]));
  return [...rows.values()].map(d=>({...d.data(),path:`${name}/${d.id}`,queue:name,eventKind:d.data().kind,kind:EMAIL_QUEUES[name]}));}))).flat();
 const nextPage={cursors:{...page.cursors,...cursors},more:{...page.more,...more}};
 if(!elevated)return {notices,publicEvents:[],page:nextPage};
 if(older)return {notices,publicEvents:previous.publicEvents||[],page:nextPage};
 const selected=weekForDate(week);
 const [deliveries,settings,subscriptions,summary,events]=await Promise.all([
  getDocs(query(collection(db,'publicEventDeliveries'),where('weekStart','==',selected.start))),
  getDoc(doc(db,'mailSettings','publicEvents')),getDocs(collection(db,'publicEventRecipients')),getDoc(doc(db,'publicEventWeeks',selected.start)),getDocs(query(collection(db,'publicBookings'),where('date','>=',selected.start),where('date','<',selected.end)))]);
 const optedOut=new Set(subscriptions.docs.filter(d=>d.data().unsubscribed).map(d=>d.data().recipient));
 const expected=new Set((settings.data()?.recipients||[]).filter(r=>!optedOut.has(r)));
 const records=deliveries.docs.map(d=>({...d.data(),path:`publicEventDeliveries/${d.id}`})).filter(r=>expected.has(r.recipient));
 const hasWeek=summary.exists()||records.length>0||events.docs.some(d=>d.data().isPublic===true);
 return {notices,page:nextPage,publicEvents:hasWeek?[{id:selected.start,week:selected,booking:{date:selected.start,title:selected.start+' – '+selected.end},bookingIds:summary.data()?.bookingIds||[],deliveries:records,expected:expected.size,enabled:settings.data()?.enabled===true}]:[]};
}
