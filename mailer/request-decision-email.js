import {requestReference,reservationReference} from '../src/booking-reference.js';
import {reservationTime} from '../src/booking-ui.js';
import {emailDate} from './email-format.js';
export function requestDecisionEmail(work,periods,roomName,id) {
  if(!['approved','rejected'].includes(work.outcome))throw Error('invalid-request-decision');
  const selected=work.booking.periodIds.map(id=>periods.find(p=>p.id===id));
  if(!selected.length||selected.some(p=>!p))throw Error('missing-periods');
  selected.sort((a,b)=>a.start.localeCompare(b.start));
  const approved=work.outcome==='approved';
  return {
    subject:approved?'Kërkesa juaj për rezervim është miratuar':'Kërkesa juaj për rezervim është refuzuar',
    text:[
      'Përshëndetje,','',...(id?['Referenca e kërkesës: '+requestReference(id),...(approved||work.reservationId?['Referenca e rezervimit: '+reservationReference(work.reservationId||id)]:[]),'']:[]),
      approved?'Ju njoftojmë se kërkesa juaj për rezervim është miratuar. Rezervimi është krijuar dhe është publikuar në orar.':'Ju njoftojmë se kërkesa juaj për rezervim është refuzuar. Kërkesa është fshirë dhe nuk është krijuar rezervim.','',
      `Aktiviteti: ${work.booking.title}`,`Data: ${emailDate(work.booking.date)}`,
      `Ora: ${selected[0].start}–${selected.at(-1).end}`,...(work.booking.roomId?[`Salla: ${roomName||work.booking.roomId}`]:[]),'',
      ...(work.booking.classMove?[`Mësimi origjinal: ${emailDate(work.booking.classMove.originalDate)} · ${reservationTime(work.booking.classMove.original.periodIds,periods)} · ${work.booking.classMove.original.roomName||work.booking.classMove.original.roomId}`,`Arsyeja e zhvendosjes: ${work.booking.classMove.reason}`,approved?'Mësimi origjinal u zhvendos dhe rezervimi zëvendësues është konfirmuar.':'Mësimi origjinal mbetet në fuqi.','']:[]),`${approved?'Miratuar':'Refuzuar'} nga: ${work.deciderName}`,'',
      'Arsyeja e vendimit:',work.reason,'',
      'Orari: https://filozofiku.github.io/#orari/reservations/te-gjitha','',
      'Fakulteti Filozofik','Universiteti i Prishtinës','',
      'Ky është një njoftim automatik. Ju lutemi, mos iu përgjigjni këtij emaili, sepse përgjigjet nuk do të lexohen.'
    ].join('\n')
  };
}
