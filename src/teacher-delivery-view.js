import {teacherDeliveryRows,noticeEvent} from './teacher-delivery-status.js';
const actions={'teacher-created':'Rezervim i ri','teacher-modified':'Ndryshim i rezervimit','teacher-cancelled':'Anulim i aktivitetit','teacher-moved':'Zhvendosje e mësimit'};
export function renderTeacherDelivery(notice,{notices,teachers={},translate:t,statusLabel,formatTime}){
 const section=document.createElement('section');section.className='teacher-delivery';
 const heading=document.createElement('h4');heading.textContent=t(actions[noticeEvent(notice)]||'Njoftim për mësimdhënësit')+(notice.createdAt?' · '+formatTime(notice.createdAt):'');section.append(heading);
 const list=document.createElement('ul');list.className='teacher-delivery-list';
 const rows=teacherDeliveryRows(notice,notices).filter(row=>row.reason!=='self');
 for(const row of rows){
  const item=document.createElement('li');item.dataset.teacherId=row.teacherId;item.dataset.deliveryStatus=row.status;
  const name=document.createElement('strong');name.textContent=teachers[row.teacherId]||row.teacherId;item.append(name);
  const address=document.createElement('p');address.className='teacher-delivery-address';address.textContent=row.email||t(row.reason==='self'?'Nuk kërkohet email për veprimet e veta.':row.reason==='missing'?'Mungon lidhja me një llogari dhe email të mësimdhënësit.':row.reason==='owner'?'Emaili i marrësit nuk është regjistruar në historik.':row.reason==='obsolete'?'Njoftimi nuk është më i zbatueshëm.':'Emaili i marrësit ende nuk është verifikuar.');item.append(address);
  const status=document.createElement('span');status.className='teacher-delivery-status status-'+row.status;
  status.textContent=t(row.status==='unverified'?'Historik i paplotë':statusLabel(row.status));item.append(status);
  if(row.reason==='owner'){const note=document.createElement('p');note.textContent=t('Mbulohet nga njoftimi i krijuesit të rezervimit.');item.append(note);}
  if(row.sentAt){const sent=document.createElement('p');sent.textContent=t('Dërguar: {v0}',{v0:formatTime(row.sentAt)});item.append(sent);}
  list.append(item);
 }
 section.append(list);
 if(!notice.teacherRecipients&&new Set([...(notice.booking?.teacherIds||[]),...(notice.before?.teacherIds||[])]).size>1&&notice.sentRecipients?.length){
  const legacy=document.createElement('p');legacy.textContent=t('Marrës të regjistruar në historik, pa lidhje individuale me mësimdhënësit: {v0}',{v0:notice.sentRecipients.join(', ')});section.append(legacy);
 }
 const note=document.createElement('p');note.className='teacher-delivery-help';note.textContent=t('“Dërguar” konfirmon pranimin nga shërbimi i emailit, jo mbërritjen në inbox.');section.append(note);
 return section;
}
