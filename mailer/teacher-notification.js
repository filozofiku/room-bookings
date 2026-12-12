import {reservationReference} from '../src/booking-reference.js';
import {reservationTime} from '../src/booking-ui.js';
import {createHash} from 'node:crypto';
import {emailDate} from './email-format.js';
import {modificationEmail} from './modification-email.js';

export function teacherEmail(work,actorName,periods,roomName){
  const slots=work.booking.periodIds.map(id=>periods.find(p=>p.id===id)).sort((a,b)=>(a?.start||'').localeCompare(b?.start||''));
  if(!slots.length||slots.some(p=>!p))throw Error('missing-periods');
  const cancelled=work.kind==='teacher-cancelled';
  return {subject:cancelled?'Njoftim për anulimin e aktivitetit tuaj':'Njoftim për rezervimin e aktivitetit tuaj',text:[
    'Përshëndetje,','',
    cancelled?`Aktiviteti juaj është anuluar nga ${actorName}.`:`${actorName} ka bërë një rezervim duke ju zgjedhur si mësimdhënës.`,'',
    ...(work.source==='reservation'&&work.entityId?[`Referenca e rezervimit: ${reservationReference(work.entityId)}`]:[]),`Aktiviteti: ${work.booking.title}`,`Data: ${emailDate(work.booking.date)}`,
    `Ora: ${slots[0].start}–${slots.at(-1).end}`,
    ...(work.booking.roomId?[`Salla: ${roomName||work.booking.roomId}`]:[]),
    ...(work.booking.location?[`Lokacioni: ${work.booking.location}`]:[]),
    ...(work.booking.onlineUrl?[`Linku i ngjarjes online: ${work.booking.onlineUrl}`]:[]),
    ...(cancelled&&work.reason?['','Arsyeja e anulimit:',work.reason]:[]),'',
    'Fakulteti Filozofik · Universiteti i Prishtinës','',
    'Ky është një njoftim automatik. Ju lutemi, mos iu përgjigjni këtij emaili, sepse përgjigjet nuk do të lexohen.'
  ].join('\n')};
}

export function teacherMovedEmail(work,actorName,periods,roomName){
 const original=work.before||work.booking.classMove.original;
 return {subject:'Njoftim për zhvendosjen e mësimit',text:['Përshëndetje,','',`Mësimi juaj është zhvendosur nga ${actorName}.`,'',`Referenca e rezervimit: ${reservationReference(work.entityId)}`,`Aktiviteti: ${work.booking.title}`,
  `Më parë: ${emailDate(original.date)} · ${reservationTime(original.periodIds,periods)} · ${original.roomName||original.roomId}`,
  `Tani: ${emailDate(work.booking.date)} · ${reservationTime(work.booking.periodIds,periods)} · ${roomName||work.booking.roomId}`,'','Arsyeja:',work.reason||work.booking.classMove.reason,'','Fakulteti Filozofik · Universiteti i Prishtinës','','Ky është një njoftim automatik. Ju lutemi, mos iu përgjigjni këtij emaili, sepse përgjigjet nuk do të lexohen.'].join('\n')};
}

export async function deliverTeacherNotification(ref,work,{db,send,now,timestamp},finish){
  const current=async()=>{
    if(work.source==='regular')return (await db.doc(`calendarDays/${work.booking.date}`).get()).data()?.cancelledClasses?.[work.entityId]?.notificationId===ref.id;
    if(['teacher-modified','teacher-moved'].includes(work.kind)){
      const booking=(await db.doc(`publicBookings/${work.entityId}`).get()).data();
      return !!booking&&(booking.revision||0)===(work.booking.revision||0);
    }
    return work.kind==='teacher-created'?!!(await db.doc(`publicBookings/${work.entityId}`).get()).data():true;
  };
  if(!await current()){await finish({status:'skipped'});return;}
  const actor=(await db.doc(`users/${work.actorUid}`).get()).data()||{};
  const actorName=work.actorName||actor.bookingName||actor.displayName||actor.email||'përdoruesi i autorizuar';
  // Existing owner change/cancellation notices already cover the booking creator.
  const owner=['teacher-cancelled','teacher-modified'].includes(work.kind)&&work.source==='reservation'&&work.booking.ownerUid!==work.actorUid?
    (await db.doc(`users/${work.booking.ownerUid}`).get()).data():null;
  const skipEmails=new Set([actor.email,owner?.email].filter(Boolean).map(email=>email.toLowerCase()));
  const recipients=new Set(),teacherRecipients={};let missing=false;
  const delivered=[...(work.sentRecipients||[])],recipientSentAt={...(work.recipientSentAt||{})};
  const complete=patch=>finish({...patch,teacherRecipients});
  try{
  const teacherIds=[...new Set([...(work.booking.teacherIds||[]),...(work.kind==='teacher-modified'?work.before.teacherIds||[]:[])])];
  for(const id of teacherIds){
    const route=teacherRecipients[id]={emails:[...new Set((work.teacherRecipients?.[id]?.emails||[]).filter(email=>delivered.includes(email)))],ownerEmails:[],self:false,missing:false};
    if(actor.teacherIds?.includes(id)){route.self=true;continue;}
    const accounts=await db.collection('users').where('teacherIds','array-contains',id).get();
    let found=false;
    for(const snapshot of accounts.docs){
      const account=snapshot.data();
      if(!account.email||!['teacher','admin'].includes(account.role))continue;
      found=true;
      const email=account.email.toLowerCase();
      if(snapshot.id===work.actorUid||email===actor.email?.toLowerCase()){route.self=true;continue;}
      if(owner&&(snapshot.id===work.booking.ownerUid||email===owner.email?.toLowerCase())){if(!route.ownerEmails.includes(email))route.ownerEmails.push(email);continue;}
      if(!skipEmails.has(email)){recipients.add(email);if(!route.emails.includes(email))route.emails.push(email);}
    }
    if(!found){missing=true;route.missing=true;}
  }
  if(recipients.size){
    const [periods,room]=await Promise.all([db.collection('periods').get(),work.booking.roomId?db.doc(`rooms/${work.booking.roomId}`).get():null]);
    let content;
    if(work.kind==='teacher-moved')content=teacherMovedEmail(work,actorName,periods.docs.map(p=>({id:p.id,...p.data()})),room?.data()?.name);
    else if(work.kind==='teacher-modified'){
      const [rooms,catalog]=await Promise.all([db.collection('rooms').get(),db.doc('resourceCatalog/current').get()]);
      content=modificationEmail({...work,modifierName:actorName},periods.docs.map(p=>({id:p.id,...p.data()})),rooms.docs.map(r=>({id:r.id,...r.data()})),catalog.data()||{});
      content.subject='Njoftim për ndryshimin e aktivitetit tuaj';
      content.text=content.text.replace(`Rezervimi juaj është ndryshuar nga ${actorName}.`,`Aktiviteti juaj është ndryshuar nga ${actorName}.`);
    }else content=teacherEmail(work,actorName,periods.docs.map(p=>({id:p.id,...p.data()})),room?.data()?.name);
    for(const recipient of recipients){
      if(delivered.includes(recipient))continue;
      if(!await current()){await complete({status:'skipped'});return;}
      await send({to:recipient,...content,messageId:`<teacher-${createHash('sha256').update(ref.id+':'+recipient).digest('hex')}@filozofiku.github.io>`});
      delivered.push(recipient);recipientSentAt[recipient]=timestamp(now());
      await complete({sentRecipients:[...delivered],recipientSentAt:{...recipientSentAt},leaseUntil:timestamp(now()+300000)});
    }
  }
  if(missing)throw Object.assign(Error('missing-teacher-recipient'),{code:'missing-teacher-recipient'});
  await complete(delivered.length?{status:'sent',sentAt:timestamp(now())}:{status:'skipped'});
  }catch(error){error.teacherRecipients=teacherRecipients;throw error;}
}
