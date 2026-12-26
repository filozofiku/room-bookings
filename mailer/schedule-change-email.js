import {EXAM_GROUPS,isExam,modeLabel} from '../public-schedule/exams.js';
import {createHash} from 'node:crypto';
import {timestamp} from './firestore-rest.js';
import {subscriptionSelections} from '../public-schedule/student-subscription-model.js';

const clean=value=>String(value||'').normalize('NFC').replace(/\s+/g,' ').trim();
const split=value=>clean(value).split(' · ').filter(Boolean);
const millis=value=>typeof value?.toMillis==='function'?value.toMillis():NaN;
const names=(ids,map)=>ids?.map(id=>map?.[id]||id)||[];
function regularView(lesson,date=''){
 const info=lesson?.publicInfo;if(!info)return null;
 return {title:info.subject,tag:info.tag||lesson.tag||'',date,weekday:Number(lesson.weekday)-1,start:info.start,end:info.end,room:info.room||'',teachers:info.teachers||[],groups:info.groups||[]};
}
function bookingView(booking,catalog,periods){
 if(!booking)return null;
 const selected=(booking.periodIds||[]).map(id=>periods.find(p=>p.id===id)).filter(Boolean).sort((a,b)=>a.start.localeCompare(b.start));
 return {title:booking.title,tag:booking.lessonType||'',date:booking.date,weekday:(new Date(booking.date+'T12:00:00Z').getUTCDay()+6)%7,start:selected[0]?.start||'',end:selected.at(-1)?.end||'',room:catalog.rooms?.[booking.roomId]||booking.location||'',teachers:names(booking.teacherIds,catalog.teachers),groups:names(booking.groupIds,{...catalog.groups,...catalog.groupNames,...EXAM_GROUPS}),mode:isExam(booking)?modeLabel(booking.mode):'',description:booking.description||'',onlineUrl:booking.onlineUrl||''};
}
export function changeViews(event,catalog={},periods=[]){
 if(event.source==='regular')return [regularView(event.lesson,event.date)];
 if(event.source==='timetable')return [regularView(event.before),regularView(event.after)].filter(Boolean);
 const values=[event.before,event.after].filter(Boolean),result=values.map(b=>bookingView(b,catalog,periods));
 for(const b of values)if(b.classMove?.original)result.push(bookingView(b.classMove.original,catalog,periods));
 return result;
}
export function matchesSelection(item,event,catalog={},periods=[]){
 if(item.kind==='exams')return event.source==='reservation'&&[event.before,event.after].some(booking=>isExam(booking)&&booking.groupIds?.includes(item.groupId));
 if(item.kind==='activities'&&item.booking)return event.source==='reservation'&&item.id===event.entityId;
 if(item.kind==='activities'&&Array.isArray(item.classIds)&&item.classIds.length){
  return event.source==='reservation'?[event.before,event.after].some(b=>item.classIds.includes(b?.classMove?.classId)):item.classIds.includes(event.entityId);
 }
 return changeViews(event,catalog,periods).some(view=>{
  if(item.kind==='teachers')return view.teachers.includes(item.name);
  if(item.kind==='rooms')return view.room===item.name;
  if(item.kind==='subgroups')return view.groups.includes(item.name);
  if(item.kind!=='activities'||item.booking)return false;
  const lesson=item.lesson;
  // Match the complete original slot, never every class with the same title.
  // Moves carry their original slot through subsequent edits/cancellation.
  return clean(view.title)===clean(lesson.t)&&(!view.tag||clean(view.tag)===clean(lesson.a))&&view.weekday===lesson.d&&view.start===lesson.start&&view.end===lesson.end&&clean(view.room)===clean(lesson.r)&&
   (!lesson.p||split(lesson.p).some(name=>view.teachers.includes(name)))&&
   (item.source.kind!=='subgroups'||view.groups.includes(item.source.name));
 });
}
export function subscribedToChange(subscription,event,catalog,periods){
 // Rules bind each subscription email to its university or approved account.
 if(!subscription?.active||typeof subscription.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subscription.email))return false;
 const at=millis(event.occurredAt),created=millis(subscription.createdAt);
 return Number.isFinite(at)&&Number.isFinite(created)&&subscriptionSelections(subscription).some(({item,since})=>
  Number.isFinite(millis(since))&&at>=Math.max(created,millis(since))&&matchesSelection(item,event,catalog,periods));
}
const url='https://filozofiku.github.io/#orari/im';
export function scheduleChangeEmail(event,catalog,periods){
 const views=changeViews(event,catalog,periods),moved=Boolean(event.after?.classMove)&&event.action==='created';
 const exam=event.source==='reservation'&&[event.before,event.after].some(isExam);
 const action=exam?({created:'Provim i ri',edited:'Provimi u ndryshua',cancelled:'Provimi u anulua'}[event.action]||'Ndryshim në provim'):moved?'Mësimi u zhvendos':({created:'Rezervim i ri',edited:'Rezervimi u ndryshua',cancelled:event.source==='regular'?'Mësimi u anulua':'Rezervimi u anulua',restored:'Mësimi u rikthye',updated:'Orari u ndryshua'})[event.action]||'Ndryshim në orar';
 const lines=[action,''];
 const describe=view=>[view.title,view.date||['E hënë','E martë','E mërkurë','E enjte','E premte','E shtunë','E diel'][view.weekday],view.start+'–'+view.end,view.mode,view.room,view.teachers.join(' · '),view.groups.join(' · '),view.onlineUrl,view.description].filter(Boolean).join('\n');
 if(event.source==='timetable'){
  const before=regularView(event.before),after=regularView(event.after);
  if(before)lines.push('Më parë:',describe(before),'');if(after)lines.push('Tani:',describe(after),'');
  if(!after)lines.push('Ky aktivitet u hoq nga orari.','');
 }else if(event.source==='reservation'&&event.before&&event.after){
  if(views[0])lines.push('Më parë:',describe(views[0]),'');if(views[1])lines.push('Tani:',describe(views[1]),'');
 }else if(moved){lines.push('Më parë:',describe(views.at(-1)),'','Tani:',describe(views[0]),'');}
 else if(views[0])lines.push(describe(views[0]),'');
 const reason=event.after?.reason||event.before?.reason||event.after?.classMove?.reason;
 if(reason)lines.push('Arsyeja: '+reason,'');
 lines.push('Shihni orarin dhe menaxhoni ose ndaloni abonimin te “Njoftime me email” në “Orari im”:',url);
 return {subject:action+': '+(views.at(-1)?.title||''),text:lines.join('\n')};
}

async function deliver(eventId,event,uid,{db,catalog,periods,send,now,token}){
 const ref=db.doc(`scheduleChangeEvents/${eventId}/deliveries/${uid}`);
 const work=await db.runTransaction(async tx=>{
  const previous=(await tx.get(ref)).data()||{};
  if(['sent','skipped'].includes(previous.status))return null;
  if(previous.status==='sending'&&millis(previous.leaseUntil)>now())throw Error('delivery-in-progress');
  const patch={status:'sending',leaseToken:token,leaseUntil:timestamp(now()+300000),attempts:(previous.attempts||0)+1};
  tx.update(ref,patch);return patch;
 });
 if(!work)return;
 const finish=patch=>db.runTransaction(async tx=>{if((await tx.get(ref)).data()?.leaseToken!==token)throw Error('delivery-lease-lost');tx.update(ref,patch);});
 try{
  // Read again after claiming: stopping a subscription also cancels queued mail.
  const current=(await db.doc('scheduleSubscriptions/'+uid).get()).data();
  if(!subscribedToChange(current,event,catalog,periods)){await finish({status:'skipped'});return;}
  const id=createHash('sha256').update(eventId+'\n'+uid).digest('hex');
  await send({to:current.email,...scheduleChangeEmail(event,catalog,periods),messageId:`<schedule-${id}@filozofiku.github.io>`});
  await finish({status:'sent',sentAt:timestamp(now())});
 }catch(error){
  if(error.code==='RESOURCE_EXHAUSTED')throw error;
  await finish({status:'retrying',lastAttemptAt:timestamp(now())});throw error;
 }
}
export async function processScheduleChanges({db,send,now=Date.now,token,exhausted=()=>false}){
 const events=await db.pending('scheduleChangeEvents');
 if(!events.length)return;
 const subscriptions=(await db.collection('scheduleSubscriptions').get()).docs;
 const [catalogSnap,periodSnap]=await Promise.all([db.doc('resourceCatalog/current').get(),db.collection('periods').get()]);
 const catalog=catalogSnap.data()||{},periods=periodSnap.docs.map(d=>({id:d.id,...d.data()}));
 const changes=await Promise.all(events.map(async ref=>({ref,event:(await ref.get()).data()})));
 changes.sort((a,b)=>millis(a.event?.occurredAt)-millis(b.event?.occurredAt));
 let errors=0;
 for(const {ref,event} of changes){
  if(exhausted())return;
  if(!event||event.status==='sent')continue;
  let failed=false;
  for(const subscription of subscriptions){
   if(exhausted())return;
   if(subscribedToChange(subscription.data(),event,catalog,periods)){
    try{await deliver(ref.id,event,subscription.id,{db,catalog,periods,send,now,token});}
    catch(error){if(['worker-budget','RESOURCE_EXHAUSTED'].includes(error.code))throw error;failed=true;errors++;}
   }
  }
  if(!failed)await db.runTransaction(async tx=>{const current=(await tx.get(ref)).data();if(current?.status!=='sent')tx.update(ref,{status:'sent',processedAt:timestamp(now())});});
 }
 if(errors)throw Error('schedule-change-delivery-retry');
}
