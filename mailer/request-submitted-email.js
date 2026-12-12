import {requestReference,requestLink} from '../src/booking-reference.js';
import {reservationTime} from '../src/booking-ui.js';
import {emailDate} from './email-format.js';
export const REQUEST_REVIEWER_EMAIL='arsim.sinani@uni-pr.edu';
export function requestSubmittedEmail(booking,periods,roomName,id){
 const selected=booking.periodIds.map(id=>periods.find(p=>p.id===id));
 if(!selected.length||selected.some(p=>!p))throw Error('missing-periods');
 selected.sort((a,b)=>a.start.localeCompare(b.start));
 return {descriptionSections:[{label:'Përshkrimi:',text:booking.description||''}],subject:'Kërkesë e re për rezervim'+(id?' · '+requestReference(id):''),text:[
  'Përshëndetje,','',
  'Është paraqitur një kërkesë e re për rezervim që kërkon miratim.','',...(id?['Referenca e kërkesës: '+requestReference(id),'']:[]),
  `Aktiviteti: ${booking.title}`,`Lloji: ${booking.eventType}`,
  ...(booking.roomId?[`Salla: ${roomName||booking.roomId}`]:[]),`Data: ${emailDate(booking.date)}`,`Ora: ${selected[0].start}–${selected.at(-1).end}`,
  ...(booking.classMove?['',`Mësimi origjinal: ${emailDate(booking.classMove.originalDate)} · ${reservationTime(booking.classMove.original.periodIds,periods)} · ${booking.classMove.original.roomName||booking.classMove.original.roomId}`,`Arsyeja e zhvendosjes: ${booking.classMove.reason}`,'Mësimi origjinal mbetet në fuqi deri në miratimin e zhvendosjes.']:[]),...(booking.description?['','Përshkrimi:',booking.description]:[]),'',
  'Për të parë gjendjen aktuale dhe për ta miratuar ose refuzuar kërkesën, hyni në aplikacion dhe hapni rubrikën “Kërkesat për miratim”:',
  id?requestLink(id):'https://filozofiku.github.io/room-bookings/?section=requests','',
  'Kërkesa mund të jetë shqyrtuar ndërkohë nga një përdorues tjetër me të drejta miratimi.','',
  'Fakulteti Filozofik','Universiteti i Prishtinës','',
  'Ky është një njoftim automatik. Ju lutemi, mos iu përgjigjni këtij emaili, sepse përgjigjet nuk do të lexohen.'
 ].join('\n')};
}
