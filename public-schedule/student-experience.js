import {dayIndex,reservationEvents,bookingText} from './booking-model.js';
import {combinedAgenda} from './personal-agenda.js';
import {activitySnapshot,createScheduleObserver,selectionKey} from './schedule-changes.js';
import {buildScheduleSearch,searchSchedules} from './schedule-search.js';
import {activitySelection} from './activity-selections.js';

const changesLabels={room:'Salla u ndryshua',cancelled:'Mësimi u anulua',moved:'Mësimi u zhvendos',rescheduled:'Orari u ndryshua',added:'Aktivitet i ri',removed:'Nuk shfaqet më në këtë javë',restored:'Mësimi u rikthye',updated:'Aktiviteti u përditësua'};
export function createStudentExperience({context,t,label,dateLabel,timeLabel,language,openResource,openActivity,openHistorical,activityHref,addSelection,isSelected}){
 const $=id=>document.getElementById(id),observer=createScheduleObserver();
 let index=[],indexedData,indexedLanguage,lastInput,changeResult,changeScope='',changeLimit=20,announced=false,personalKind='';
 const kinds={subgroups:'Zgjidhni grupet e studentëve',rooms:'Zgjidhni sallat',teachers:'Zgjidhni mësimdhënësit',activity:'Zgjidhni rezervimet',course:'Zgjidhni aktivitetet mësimore',exams:'Zgjidhni grupet e provimeve'};
 function selectKind(kind,query=''){
  if(!Object.hasOwn(kinds,kind))return;
  personalKind=kind;$('scheduleSearch').value=query;renderSearch();$('scheduleSearch').focus({preventScroll:true});$('scheduleSearchPanel').scrollIntoView({block:'nearest'});
 }
 document.querySelectorAll('[data-personal-kind]').forEach(button=>button.onclick=()=>selectKind(button.dataset.personalKind));
 function renderSearch(){
  const {data,publicState,dates,personal}=context();if(!data)return;
  if(indexedData!==data||indexedLanguage!==language()){index=buildScheduleSearch(data,label);indexedData=data;indexedLanguage=language();}
  const bookings=publicState.status==='ready'?reservationEvents(publicState.rows,null,dates,data.days,data.times,'reservations').map(e=>({...e,canonicalTitle:e.t,t:bookingText(e,language()).title})):[];
  $('personalSetup').hidden=!personal;$('scheduleSearchPanel').hidden=personal&&!personalKind;
  $('personalReservationWeek').hidden=!personal||personalKind!=='activity';$('personalReservationDate').value=$('bookingDate').value;
  $('scheduleSearch').placeholder=t(personal?'Shkruani emrin për të ngushtuar përzgjedhjet…':'P.sh. Psikologji edukimi, emri ose 127');
  $('studentSearchHeading').textContent=t(personal?kinds[personalKind]||'Çfarë dëshironi të shtoni?':'Kërkoni në të gjitha oraret');
  $('scheduleSearchLabel').textContent=t(personal?'Kërkoni brenda përzgjedhjes':'Lënda, mësimdhënësi, grupi ose salla');
  document.querySelectorAll('[data-personal-kind]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.personalKind===personalKind)));
  const query=$('scheduleSearch').value.trim(),result=searchSchedules(index,query,{bookings,kind:personal?personalKind:''});
  const show=personal?Boolean(personalKind):Boolean(query),list=$('scheduleSearchResults');list.replaceChildren();list.hidden=!show;
  $('scheduleSearchStatus').textContent=!show?'':personal&&personalKind==='activity'&&publicState.status!=='ready'?t('Duke ngarkuar rezervimet…'):personal&&personalKind==='activity'&&!result.total&&!query?t('Nuk ka rezervime në javën e zgjedhur.'):result.total?t('Shfaqen {shown} nga {total} rezultate.',{shown:result.rows.length,total:result.total}):t('Nuk u gjet asnjë rezultat.');
  if(!show)return;
  for(const row of result.rows){
   const li=document.createElement('li'),button=document.createElement('button'),name=document.createElement('strong'),description=document.createElement('span');
   button.type='button';name.textContent=row.title;description.textContent=t({subgroups:'Grup studentësh',teachers:'Mësimdhënës',rooms:'Sallë',course:'Lëndë',activity:'Aktivitet i rezervuar',exams:'Grupi i provimeve'}[row.kind]);
   if(row.event){const e=row.event;description.textContent+=' · '+[e.date?dateLabel(e.date):t(data.days[e.d]),timeLabel(e),label(e.r),e.p,label(e.g)].filter(Boolean).join(' · ');}
   button.append(name,description);button.onclick=()=>{
    if(personal&&!row.event){addSelection(row.target);return;}
    if(row.event){const date=row.event.date||dates.find(d=>dayIndex(data.days,new Date(d+'T12:00:00Z').getUTCDay())===row.event.d);openActivity({...row.event,date,savedSources:row.event.savedSources||[row.target]});}
    else openResource(row.target.kind,row.target.name);
    $('scheduleSearch').value='';renderSearch();
   };li.append(button);
   if(personal){
    const selection=row.event?activitySelection({...row.event,t:row.event.canonicalTitle||row.event.t},data.times,data):row.target;
    const add=document.createElement('button');add.type='button';add.className='tool-btn search-add';add.dataset.addSelection='';
    const selected=isSelected(selection);add.textContent=t(selected?'U shtua në orarin tim':'Shtoni në orarin tim');add.disabled=selected;add.setAttribute('aria-label',t(selected?'U shtua: {name}':'Shtoni {name} në orarin tim',{name:row.title}));
    add.onclick=()=>{addSelection(selection);};li.append(add);
   }
   list.append(li);
  }
 }
 $('personalReservationDate').addEventListener('change',event=>{if(!event.target.value)return;$('bookingDate').value=event.target.value;$('bookingDate').dispatchEvent(new Event('change'));});
 $('scheduleSearch').addEventListener('input',renderSearch);
 $('scheduleSearch').addEventListener('keydown',event=>{if(event.key==='ArrowDown'){const button=$('scheduleSearchResults').querySelector('button');if(button){event.preventDefault();button.focus();}}if(event.key==='Escape'){$('scheduleSearch').value='';renderSearch();}});
 $('scheduleSearchForm').addEventListener('submit',event=>{event.preventDefault();$('scheduleSearchResults').querySelector('button')?.click();});
 $('scheduleSearchResults').addEventListener('keydown',event=>{
  const buttons=[...$('scheduleSearchResults').querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
  if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();const next=i+(event.key==='ArrowDown'?1:-1);if(next<0)$('scheduleSearch').focus();else buttons[Math.min(buttons.length-1,next)]?.focus();}
  if(event.key==='Escape'){event.preventDefault();$('scheduleSearch').value='';renderSearch();$('scheduleSearch').focus();}
 });
 function snapshotText(snapshot){
  if(!snapshot)return t('Nuk ishte në këtë javë.');
  return [snapshot.booking?snapshot.title:label(snapshot.title),dateLabel(snapshot.date),snapshot.start+'–'+snapshot.end,label(snapshot.room),t({scheduled:'I planifikuar',cancelled:'Anuluar',moved:'Zhvendosur'}[snapshot.status]||'I planifikuar')].filter(Boolean).join(' · ');
 }
 function renderChanges(result){
  changeResult=result;if(result.changes.length&&!announced){$('scheduleChanges').open=true;announced=true;}const list=$('scheduleChangesList');list.replaceChildren();
  $('scheduleChangesCount').textContent=result.changes.length?' · '+result.changes.length:'';
  $('acknowledgeScheduleChanges').hidden=result.state!=='ready'||!result.changes.length;
  const messages={empty:'Ruani një grup, mësimdhënës ose sallë për të parë ndryshimet që ju prekin.',unverified:'Ndryshimet do të krahasohen pasi të konfirmohen të dhënat e javës. Të dhënat e paplota nuk regjistrohen si anulime.',large:'Kjo përzgjedhje ka shumë aktivitete për historikun lokal. Ruani më pak orare për krahasim.'};
  $('scheduleChangesStatus').textContent=result.state!=='ready'?t(messages[result.state]):result.changes.length?t('Krahasuar me vizitën e fundit: {date}',{date:new Intl.DateTimeFormat(language()==='en'?'en-GB':'sq-AL',{timeZone:'Europe/Tirane',dateStyle:'medium',timeStyle:'short'}).format(new Date(result.at))}):result.first?t('Kjo javë u ruajt për herë të parë për këto orare në këtë pajisje. Ndryshimet e mëparshme nuk mund të krahasohen.'):t('Nuk ka ndryshime të reja të regjistruara për këtë javë.');
  $('scheduleChangesStorage').textContent=result.state==='ready'&&!result.stored?t('Historiku lokal nuk mund të ruhet në këtë shfletues.'):'';
  for(const change of result.changes.slice(0,changeLimit)){
   const item=document.createElement('li'),heading=document.createElement('h3');heading.textContent=t(changesLabels[change.kind]);item.append(heading);
   const comparison=document.createElement('div');comparison.className='schedule-change-comparison';
   for(const [key,snapshot] of [['Më parë',change.before],['Tani',change.after]]){
    const p=document.createElement('p'),strong=document.createElement('strong'),value=document.createElement('span');strong.textContent=t(key)+': ';value.textContent=snapshot?snapshotText(snapshot):t(key==='Tani'?'Nuk shfaqet më në këtë javë. Anulimi nuk është konfirmuar.':'Nuk ishte në këtë javë.');p.append(strong,value);comparison.append(p);
    if(key==='Më parë'){const arrow=document.createElement('span');arrow.className='schedule-change-arrow';arrow.textContent='→';arrow.setAttribute('aria-hidden','true');comparison.append(arrow);}
   }item.append(comparison);
   if(change.source.reason){const reason=document.createElement('p');reason.textContent=t('Arsyeja')+': '+change.source.reason;item.append(reason);}
   const link=document.createElement('a'),target=change.after||change.before;link.href=activityHref(target);link.className='tool-btn';link.textContent=t(change.after?'Shihni aktivitetin':'Shihni të dhënat e regjistruara');
   link.onclick=event=>{if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();if(change.after)openActivity(change.after);else openHistorical(change.before);};item.append(link);list.append(item);
  }
  $('moreScheduleChanges').hidden=result.changes.length<=changeLimit;
 }
 $('moreScheduleChanges').onclick=()=>{changeLimit+=20;renderChanges(changeResult);};
 $('acknowledgeScheduleChanges').onclick=()=>{if(lastInput?.verified)renderChanges(observer.acknowledge(lastInput));};
 return {selectKind,render(){
  const {data,saved,publicState,dates,personal}=context();if(!data)return;
  renderSearch();if(!personal)return;
  const events=combinedAgenda(saved,data,{dates,days:publicState.days,rows:publicState.rows,ready:publicState.status==='ready'});
  const scope=JSON.stringify([selectionKey(saved),dates[0]]);if(scope!==changeScope){changeScope=scope;changeLimit=20;announced=false;}
  const replacements=publicState.status==='ready'?reservationEvents(publicState.rows,null,dates,data.days,data.times,'reservations').map(e=>activitySnapshot(e,data.times)):[];
  lastInput={saved,week:dates[0],events:events.map(e=>activitySnapshot(e,data.times)),verified:publicState.status==='ready'&&dates.every(date=>Object.hasOwn(publicState.days||{},date)),replacements};
  renderChanges(observer.observe(lastInput));
 }};
}
