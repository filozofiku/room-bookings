import {reservationReference} from '../src/booking-reference.js';
import {emailDate} from './email-format.js';
import {parseStudentEmails} from '../src/student-emails.js';
import {requestSubmittedEmail,REQUEST_REVIEWER_EMAIL} from './request-submitted-email.js';
import {requestDecisionEmail} from './request-decision-email.js';
import {modificationEmail} from './modification-email.js';
import {createHash} from 'node:crypto';
import {deliverTeacherNotification,teacherMovedEmail} from './teacher-notification.js';
export function cancellationEmail(booking, reason, periods, roomName,actorName='administratori',id='') {
  const selected = booking.periodIds.map(id=>periods.find(p=>p.id===id));
  if (!selected.length || selected.some(p=>!p)) throw Error('missing-periods');
  selected.sort((a,b)=>a.start.localeCompare(b.start));
  return {
    subject:'Njoftim për anulimin e rezervimit',
    text:[
      'Përshëndetje,', '',
      `Ju njoftojmë se rezervimi juaj është anuluar nga ${actorName}.`, '',
      ...(id?[`Referenca e rezervimit: ${reservationReference(id)}`]:[]),`Aktiviteti: ${booking.title}`,
      `Data: ${emailDate(booking.date)}`,
      `Ora: ${selected[0].start}–${selected.at(-1).end}`,
      ...(booking.roomId?[`Salla: ${roomName || booking.roomId}`]:[]), '',
      'Arsyeja e anulimit:', reason, '',
      'Fakulteti Filozofik',
      'Universiteti i Prishtinës', '',
      'Ky është një njoftim automatik. Ju lutemi, mos iu përgjigjni këtij emaili, sepse përgjigjet nuk do të lexohen.'
    ].join('\n')
  };
}

// Claim work transactionally; duplicate trigger deliveries cannot send concurrently.
// SMTP cannot guarantee exactly-once delivery after a process crash following acceptance.
export async function deliverCancellation(ref, {db, auth, send, now, timestamp, token}) {
  const work = await db.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    if(!snap.exists) return null;
    const data=snap.data();
    if(!['pending','retrying','sending'].includes(data.status)) return null;
    if(data.kind==='request-submitted'&&data.withdrawnAt){tx.update(ref,{status:'skipped'});return null;}
    if(data.status==='sending' && data.leaseUntil.toMillis()>now()) throw Error('delivery-in-progress');
    const attempts=(data.attempts||0)+1;
    tx.update(ref,{status:'sending',attempts,leaseToken:token,leaseUntil:timestamp(now()+300000),...(data.kind==='teacher-modified'?{deliveryVersion:2}:data.kind==='teacher-moved'?{deliveryVersion:3}:{})});
    return {...data,attempts};
  });
  if(!work) return;
  const finish=patch=>db.runTransaction(async tx=>{
    const snap=await tx.get(ref);
    if(snap.data()?.leaseToken!==token) throw Error('delivery-lease-lost');
    tx.update(ref,patch);
  });
  try {
    if(['teacher-created','teacher-cancelled','teacher-modified','teacher-moved'].includes(work.kind)){
      await deliverTeacherNotification(ref,work,{db,send,now,timestamp},finish);return;
    }
    const owner=work.kind==='students'?{email:'students'}:work.kind==='request-submitted'?{email:REQUEST_REVIEWER_EMAIL}:await auth.getUser(work.booking.ownerUid);
    if(!owner.email) throw Object.assign(Error('missing-recipient'),{code:'missing-recipient'});
    const [periods,room]=await Promise.all([
      db.collection('periods').get(),
      work.booking.roomId ? db.doc(`rooms/${work.booking.roomId}`).get() : null
    ]);
    let content;
    if(work.kind==='students'){
      const recipients=parseStudentEmails(work.recipients.join(';'));
      if(!recipients.length)throw Object.assign(Error('missing-recipient'),{code:'missing-recipient'});
      const slots=periods.docs.map(p=>({id:p.id,...p.data()})).filter(p=>work.booking.periodIds.includes(p.id)).sort((a,b)=>a.start.localeCompare(b.start));
      if(slots.length!==work.booking.periodIds.length)throw Error('missing-periods');
      const currentStudentEvent=async()=>{
        const current=(await db.doc(`publicBookings/${work.reservationId||ref.id}`).get()).data();
        return work.eventAction==='cancelled'?!current:!!current&&(current.revision||0)===(work.booking.revision||0);
      };
      if(!await currentStudentEvent()){await finish({status:'skipped'});return;}
      content={descriptionSections:[{label:'Përshkrimi:',text:work.booking.description||''}],subject:'Njoftim për rezervimin e sallës',text:['Përshëndetje,','','Ju njoftojmë për rezervimin e ri:',`Referenca e rezervimit: ${reservationReference(work.reservationId||ref.id)}`,`Aktiviteti: ${work.booking.title}`,`Data: ${emailDate(work.booking.date)}`,`Ora: ${slots[0].start}–${slots.at(-1).end}`,...(work.booking.roomId?[`Salla: ${room?.data()?.name||work.booking.roomId}`]:[]),...(work.booking.location?[`Lokacioni: ${work.booking.location}`]:[]),...(work.booking.onlineUrl?[`Linku i ngjarjes online: ${work.booking.onlineUrl}`]:[]),...(work.booking.description?['','Përshkrimi:',work.booking.description]:[]),'','Fakulteti Filozofik · Universiteti i Prishtinës'].join('\n')};
      if(work.booking.classMove&&!work.eventAction){content=teacherMovedEmail({booking:work.booking,entityId:work.reservationId||ref.id},work.booking.creatorName,periods.docs.map(p=>({id:p.id,...p.data()})),room?.data()?.name);content.text=content.text.replace('Mësimi juaj është zhvendosur','Mësimi i mëposhtëm është zhvendosur');}
      if(work.eventAction==='cancelled'){
        content=cancellationEmail(work.booking,work.reason||'',periods.docs.map(p=>({id:p.id,...p.data()})),room?.data()?.name,'administratori',work.reservationId||ref.id);
        content.text=content.text.replace('Ju njoftojmë se rezervimi juaj është anuluar nga administratori.','Ju njoftojmë se aktiviteti i mëposhtëm është anuluar.');
        if(!work.reason)content.text=content.text.replace('Arsyeja e anulimit:\n\n','');
        content.subject='Njoftim për anulimin e aktivitetit';
      }else if(work.eventAction==='modified'){
        const [rooms,catalog]=await Promise.all([db.collection('rooms').get(),db.doc('resourceCatalog/current').get()]);
        content=modificationEmail({...work,modifierName:'administratori'},periods.docs.map(p=>({id:p.id,...p.data()})),rooms.docs.map(r=>({id:r.id,...r.data()})),catalog.data()||{});
        content.text=content.text.replace('Rezervimi juaj është ndryshuar nga administratori.','Ju njoftojmë se aktiviteti i mëposhtëm është ndryshuar.');
        content.subject='Njoftim për ndryshimin e aktivitetit';
      }
      const delivered=[...(work.sentRecipients||[])];
      const recipientSentAt={...(work.recipientSentAt||{})};
      for(const recipient of recipients){
        if(delivered.includes(recipient))continue;
        if(!await currentStudentEvent()){await finish({status:'skipped'});return;}
        await send({to:recipient,...content,messageId:`<student-${createHash('sha256').update(ref.id+':'+recipient).digest('hex')}@filozofiku.github.io>`});
        delivered.push(recipient);
        recipientSentAt[recipient]=timestamp(now());
        await finish({sentRecipients:[...delivered],recipientSentAt:{...recipientSentAt},leaseUntil:timestamp(now()+300000)});
      }
      await finish({status:'sent',sentAt:timestamp(now())});
      return;
    }else if(work.kind==='request-submitted'){
      content=requestSubmittedEmail(work.booking,periods.docs.map(p=>({id:p.id,...p.data()})),room?.data()?.name,ref.id);
    }else if(work.outcome){
      content=requestDecisionEmail(work,periods.docs.map(p=>({id:p.id,...p.data()})),room?.data()?.name,ref.id);
    }else if(work.before){
      const [rooms,catalog]=await Promise.all([db.collection('rooms').get(),db.doc('resourceCatalog/current').get()]);
      content=modificationEmail(work,periods.docs.map(p=>({id:p.id,...p.data()})),rooms.docs.map(r=>({id:r.id,...r.data()})),catalog.data()||{});
    }else {
      const actor=work.cancelledBy?(await db.doc(`users/${work.cancelledBy}`).get()).data():null;
      content=cancellationEmail(work.booking,work.reason,periods.docs.map(p=>({id:p.id,...p.data()})),room?.data()?.name,work.cancellerName||actor?.bookingName||actor?.displayName||actor?.email||'administratori',ref.id);
    }
    if(work.kind==='request-submitted'&&(await ref.get()).data()?.withdrawnAt){await finish({status:'skipped'});return;}
    await send({to:owner.email,...content,messageId:`<${work.kind==='request-submitted'?'request-submitted':work.outcome?'request-decision':work.before?'modification':'cancellation'}-${createHash('sha256').update(ref.id).digest('hex')}@filozofiku.github.io>`});
    await finish({status:'sent',sentAt:timestamp(now()),...((work.before||work.cancelledBy)?{recipientEmail:owner.email.toLowerCase()}:{})});
  } catch(error) {
    if(error.code==='RESOURCE_EXHAUSTED')throw error;
    const terminal=error.code!=='worker-budget' && (['auth/user-not-found','missing-recipient','missing-teacher-recipient'].includes(error.code) || work.attempts>=5);
    await finish({status:terminal?'failed':'retrying',...(error.code==='worker-budget'?{attempts:Math.max(0,work.attempts-1)}:{}),lastErrorCode:String(error.code || 'delivery-error').slice(0,80),lastAttemptAt:timestamp(now()),...(error.teacherRecipients?{teacherRecipients:error.teacherRecipients}:{})});
    if(error.code==='worker-budget')throw error;
    if(!terminal) throw Error('cancellation-email-retry');
  }
}
