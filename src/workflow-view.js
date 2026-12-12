import {requestReference,reservationReference} from './booking-reference.js';
import {historyEntries,changedFields} from './reservation-history.js';
import {approvalGroups} from './approval-model.js';
const labels={requested:'Kërkesa u dërgua',created:'Rezervimi u konfirmua',approved:'Kërkesa u miratua',declined:'Kërkesa u refuzua',edited:'Rezervimi u ndryshua',cancelled:'Rezervimi u anulua',withdrawn:'Kërkesa u tërhoq',moved:'Mësimi u zhvendos'};
export function historyView(id,context,{t,time,field,load,reference=reservationReference(id)}){
 const details=document.createElement('details');details.className='booking-history';
 const summary=document.createElement('summary');summary.textContent=t('Historiku')+' · '+reference;details.append(summary);
 const body=document.createElement('div');details.append(body);let loaded=false;
 details.addEventListener('toggle',async()=>{
  if(!details.open||loaded)return;loaded=true;body.textContent=t('Duke ngarkuar…');
  try{
   const {events,truncated}=await load();const entries=historyEntries(id,{...context,events});body.replaceChildren();
   const list=document.createElement('ol');list.className='history-events';
   for(const entry of entries){
    const item=document.createElement('li'),heading=document.createElement('strong');heading.textContent=t(labels[entry.kind]||entry.kind)+' · '+time(entry.at);item.append(heading);
    const actor=document.createElement('p');actor.textContent=t('Nga: {v0}',{v0:entry.actor||t('Emri nuk është regjistruar')});item.append(actor);
    if(entry.requestId){const ref=document.createElement('p');ref.className='booking-reference';ref.textContent=requestReference(entry.requestId);item.append(ref);}
    const changes=changedFields(entry.before,entry.after);
    if(changes.length){const rows=document.createElement('dl');for(const key of changes){const term=document.createElement('dt'),value=document.createElement('dd');term.textContent=t({title:'Titulli',date:'Data',roomId:'Salla',periodIds:'Ora',teacherIds:'Mësimdhënësit',groupIds:'Grupet',mode:'Mënyra e zhvillimit',onlineUrl:'Linku i ngjarjes online',titleEn:'Titulli në anglisht',eventType:'Lloji i aktivitetit',location:'Lokacioni',isPublic:'Përfshijeni në emailin javor',description:'Përshkrimi i aktivitetit',descriptionEn:'Përshkrimi në anglisht',studentEmails:'Studentë për njoftim',replacementDate:'Data e mësimit që zëvendësohet',lessonType:'Lloji i mësimit',courseType:'Statusi i lëndës'}[key]);value.textContent=field(key,entry.before)+' → '+field(key,entry.after);rows.append(term,value);}item.append(rows);}
    else if(entry.after||entry.before){const snapshot=entry.after||entry.before,note=document.createElement('p');note.textContent=[field('title',snapshot),field('date',snapshot),field('periodIds',snapshot),field('roomId',snapshot)].filter(Boolean).join(' · ');item.append(note);}
    if(entry.reason){const note=document.createElement('p');note.textContent=t('Arsyeja')+': '+entry.reason;item.append(note);}list.append(item);
   }
   body.append(list);if(!entries.length)body.textContent=t('Nuk ka histori të regjistruar.');
   const note=document.createElement('p');note.className='history-note';note.textContent=t(truncated?'Shfaqen deri në 100 veprime të regjistruara.':'Historiku paraqet veprimet e regjistruara. Hollësitë që mungojnë në të dhënat e vjetra nuk plotësohen me supozime.');body.append(note);
  }catch{loaded=false;body.textContent=t('Historiku nuk u ngarkua. Mbylleni dhe hapeni përsëri për të riprovuar.');}
 });return details;
}
export function renderApprovalInbox({list,feedback,requests,decisions,links,cards,sort,search,today,t,time,when,onUnlink}){
 list.replaceChildren();const groups=approvalGroups(requests,decisions,links,{sort,search,today});
 feedback.textContent=t('{count} kërkesa në pritje',{count:requests.filter(r=>!r.withdrawnAt).length});
 if(!groups.length){list.textContent=t('Nuk ka kërkesa që përputhen me filtrat.');return;}
 for(const group of groups){
  const section=document.createElement('section');section.className='approval-group'+(group.urgent?' approval-urgent':'');
  const info=document.createElement('p');info.className='approval-priority';info.textContent=(group.urgent?t(group.date<today?'Data e aktivitetit ka kaluar.':'Aktiviteti është brenda 48 orëve.')+' ':'')+(group.waitingHours===null?t('Koha e pritjes nuk është regjistruar.'):t('Në pritje: {hours} orë',{hours:group.waitingHours}));section.append(info);
  if(group.rows.length>1){const heading=document.createElement('h3');heading.textContent=t('Kërkesa të lidhura');section.append(heading);}
  for(const row of group.rows){
   if(row.state==='pending'){const card=cards.get(row.id);if(card)section.append(card);}
   else{const note=document.createElement('p');note.className='related-request-status';note.textContent=[requestReference(row.id),row.booking.title,when(row.booking),t({approved:'Miratuar',rejected:'Refuzuar',withdrawn:'E tërhequr'}[row.state]||row.state),time(row.createdAt)].join(' · ');section.append(note);}
  }
  for(const edge of group.links){const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=t('Hiqni lidhjen')+' · '+requestReference(edge.firstId)+' / '+requestReference(edge.secondId);button.onclick=()=>onUnlink(edge.id);section.append(button);}
  list.append(section);
 }
}
