import {changeTeachingUsage} from './teaching-model.js';
import {changeOccupancy,occupancyConflict,occupancyBooking} from './booking-occupancy.js';
import {EXAM_SESSION,EXAM_GROUPS,isExam,examDate,examError,modeLabel} from '../public-schedule/exams.js';
import {bt,getLanguage,locale,initLanguage,displayRoom,displayGroup} from './booking-i18n.js';
const requestedSection=new URLSearchParams(location.search).get('section');
const managementView=['my-reservations','requests'].includes(requestedSection);
const reportsView=requestedSection==='reports';
const classesView=requestedSection==='class-cancellations';
import {isReplacement,requiresPrivateVisibility,timetableCourses,coursesForGroups,validReplacementDate} from './replacement-courses.js';
import {recordActivity} from './activity-events.js';
import {classMoveOriginal,submitClassMove} from './class-moves.js';
import {requestReference,reservationReference,referenceId} from './booking-reference.js';
import {historyView,renderApprovalInbox} from './workflow-view.js';
import {linkRequests,unlinkRequests} from './request-links.js';
import {notifyTeachers} from './teacher-notifications.js';
import {parseStudentEmails} from './student-emails.js';
import {weekForDate} from './public-event-week.js';
import {loadEmailDeliveries,deliveryLabel,retryEmail} from './email-delivery.js';
import {isTeacherNotice,reservationNotices,teacherNotificationAlerts,noticeAnchor,visibleEmailNotices} from './teacher-delivery-status.js';
import {renderTeacherDelivery} from './teacher-delivery-view.js';
import {calendarActions,calendarInstant} from './calendar-export.js';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, query, where, runTransaction, serverTimestamp } from 'firebase/firestore';
import { BookingError, selectPeriods, reservationTime, errorText, MAX_PERIODS } from './booking-ui.js';
import { EVENT_TYPES, slotKeys, conflictMessage, wordCount, publicDescriptionError, restrictedMakeupRoom, MAKEUP_ROOM_NOTICE } from './booking-resources.js';
import {readDraft,writeDraft,clearDraft,DRAFT_FIELDS} from './booking-drafts.js';
import {availabilityModel,bookingConflicts,bookingAlternatives} from './booking-availability.js';
import {updateReservation} from './update-reservation.js';
import {isSpecialRoom,submitReservationRequest,decideReservationRequest,submitReservationEditRequest,decideReservationEditRequest,needsReapproval,withdrawReservationRequest} from './reservation-requests.js';
import { auth, db } from './firebase.js';
import {formatDate,formatDateTime} from '../public-schedule/dates.js';
import {inlineCalendar} from '../public-schedule/date-picker.js';
import {bookingText} from '../public-schedule/booking-model.js';
import {LESSON_TYPES,COURSE_TYPES,replacementDetails} from '../public-schedule/replacement-details.js';
import {hasStaffAccess,setStaffNavigation} from '../public-schedule/staff-navigation.js';

const $ = (id) => document.getElementById(id);
const dateCalendar=inlineCalendar($('date'),{language:getLanguage});
const displayDate=value=>formatDate(value,getLanguage());
const provider = new GoogleAuthProvider();
auth.languageCode = getLanguage();
provider.setCustomParameters({hl:getLanguage(),prompt:'select_account'});
let currentUser = null;
let canCancelAll = false;
let departmentProfile=null;
let ownTeacherIds=[];
let requiresApproval = false;
let reportsController=null;
let classesController=null;
let authenticationGeneration=0;
let staffAccessState='checking';
let rooms = [];
let periods = [];
let settings = null;
let catalog = null;
let courses = [],coursesReady=false,coursesPromise=null;
async function ensureCourses(){
 if(coursesReady)return;
 if(coursesPromise)return coursesPromise;
 const generation=authenticationGeneration;
 coursesPromise=getDocs(collection(db,'weeklyRooms')).then(snapshot=>{
  if(generation!==authenticationGeneration)throw new BookingError('Llogaria ndryshoi. Provoni përsëri.');
  courses=timetableCourses(snapshot.docs.map(d=>({id:d.id,...d.data()})),catalog);coursesReady=true;
 }).finally(()=>{if(generation===authenticationGeneration)coursesPromise=null;});
 return coursesPromise;
}
let occupied = new Map();
let availabilityState = null;
let availabilityGeneration = 0;
let availabilityErrorMessage = '';
let lastConflictMessage = '';
let reservationCards=[],requestCards=[],decisionCards=[],managementNotices=[],historyNotices=[],requestLinks=[],managementEmailLoaded=false;
const activityHistoryCache=new Map();let cancelledHistoryRows=[],cancelledHistoryTruncated=false,cancelledHistoryScope=null;
let editing = null,movingClass=null;
let draftReady=false,draftDirty=false,draftTimer=null,applyingForm=false;
let confirmationData=null,decisionPreviewData=null,cancellationPreviewData=null,lastReceipt=null;
const errText = error=>bt(errorText(error));
const localizedText=data=>bookingText(data,getLanguage());
function message(text, isError = false) {
  $('message').textContent = bt(text);
  $('message').className = isError ? 'error' : 'ok';
}
function setStaffAccess(state) {
  staffAccessState=state;
  const authorized=state==='authorized';
  setStaffNavigation(authorized,currentUser?.email||'',canCancelAll,Boolean(departmentProfile?.departmentRole));
  $('staff-access').hidden=authorized;
  $('booking-help-panel').hidden=!authorized||managementView||reportsView||classesView;
  $('login').hidden=Boolean(currentUser);
  $('login').disabled=state==='checking';
  $('switch-account').hidden=!currentUser||authorized;
  $('retry-access').hidden=state!=='unavailable';
  $('staff-access-identity').hidden=!currentUser||authorized;
  $('staff-access-identity').textContent=currentUser?.email||'';
  const status={
    checking:'Duke kontrolluar qasjen…',
    signedout:'Hyni me llogarinë tuaj institucionale për të vazhduar.',
    denied:'Rezervimet janë të disponueshme vetëm për stafin akademik të autorizuar. Kjo llogari nuk ka qasje. Përdorni llogarinë tuaj @uni-pr.edu; nëse jeni pjesë e stafit dhe qasja mungon, kontaktoni administratorin për miratimin e saj.',
    unavailable:'Qasja nuk mund të verifikohej. Kontrolloni lidhjen dhe provoni përsëri.'
  };
  $('staff-access-status').textContent=bt(status[state]||'');
  const entry=document.querySelector('a[data-staff-entry]');
  if(authorized){entry.removeAttribute('aria-current');if(requestedSection==='requests'){document.querySelector('[data-my-reservations]').removeAttribute('aria-current');document.querySelector(canCancelAll?'[data-approval-inbox]':'[data-my-reservations]').setAttribute('aria-current','page');}}
  else entry.setAttribute('aria-current','page');
}
function selectedPeriodIds() {
  return selectPeriods(periods, $('from').value, $('through').value);
}
function prepareReservation(period) {
  $('booking-section').open=true;
  const minutes = time => {
    const [hours, mins] = time.split(':').map(Number);
    return hours * 60 + mins;
  };
  const from = periods.findIndex(p => p.id === period.id);
  if(movingClass&&from+movingClass.lesson.periodIds.length>periods.length)return bookingMessage(bt('Kohëzgjatja duhet të mbetet e njëjtë me mësimin origjinal.'),true);
  const duration=movingClass?minutes(periods.find(p=>p.id===movingClass.lesson.periodIds.at(-1)).end)-minutes(periods.find(p=>p.id===movingClass.lesson.periodIds[0]).start):90;
  const target = minutes(period.start) + duration;
  const candidates = periods.slice(from, from + MAX_PERIODS);
  const through = candidates.filter(p => minutes(p.end) <= target).at(-1) || period;
  $('from').value = period.id;
  $('through').value = through.id;
  $('selection-hint').textContent = minutes(through.end) === target ? '' :
    bt("Ora e përfundimit u vendos në {v0}, sipas periudhave të orarit. Mund ta ndryshoni para rezervimit.",{v0:through.end});
  renderAvailability();
  $('booking-form').scrollIntoView({behavior:'smooth', block:'start'});
  $(isReplacement($('event-type').value)?'replacement-course':'title').focus({preventScroll:true});
}
function renderConfirmation(data) {
  const dialog = $('reservation-dialog');
  const requestOnly=bookingNeedsApproval(data);
  $('reservation-heading').textContent=movingClass?bt('Konfirmoni zhvendosjen'):editing?bt('Konfirmoni ndryshimet'):requestOnly?bt('Konfirmoni kërkesën për rezervim'):bt('Konfirmoni rezervimin');
  dialog.querySelector('[value=confirm]').textContent=editing?bt('Konfirmo ndryshimet'):requestOnly?bt('Dërgo kërkesën'):bt('Konfirmo rezervimin');
  const summary = $('reservation-summary');
  summary.replaceChildren();
  const fields = [
    ...(movingClass?[[bt('Mësimi origjinal'),displayDate(movingClass.originalDate)+' · '+reservationTime(movingClass.lesson.periodIds,periods)+' · '+historyField('roomId',movingClass.lesson)],[bt('Arsyeja'),$('class-move-reason').value.trim()]]:[]),
    [bt('Titulli'),localizedText(data).title], [bt('Lloji i aktivitetit'),bt(data.eventType)],
    [bt('Data'),displayDate(data.date)], [bt('Ora'),reservationTime(data.periodIds,periods)],
    [bt('Salla'),displayRoom(rooms.find(room=>room.id===data.roomId)?.name || bt('Pa sallë'))],
    [bt('Grupet e studentëve'),data.groupIds.map(id=>displayGroup(catalog.groups[id] || id)).join(', ') || bt('Pa grup të studentëve')],
    [bt('Mësimdhënësit'),data.teacherIds.map(id=>catalog.teachers[id] || id).join(', ') || bt('Pa mësimdhënës')],
    [bt('Përfshijeni në emailin javor'),data.isPublic ? bt('Po — çdo të hënë në 08:00') : bt('Jo')],
    [bt('Mënyra e zhvillimit'),bt(modeLabel(data.mode))],
    [bt('Rezervuar nga'),data.creatorName]
  ];
  if(data.replacementDate)fields.push([bt('Data e mësimit që zëvendësohet'),displayDate(data.replacementDate)]);
  fields.push(...replacementDetails(data).map(([label,value])=>[bt(label),bt(value)]));
  if(requestOnly)fields.push([bt('Miratimi'),bt(editing?'Kërkesa për ndryshim u dërgua për miratim. Rezervimi ekzistues mbetet në fuqi.':requiresApproval?'Kërkesa shfaqet në orar vetëm pas miratimit nga një përdorues me autorizim.':'Kërkesa nuk rezervon sallën. Rezervimi dhe njoftimet publike bëhen vetëm pas miratimit.')]);
  if(data.location)fields.push([bt('Lokacioni'),data.location]);
  if(data.onlineUrl)fields.push([bt('Linku i ngjarjes online'),data.onlineUrl]);
  if(data.studentEmails?.length)fields.push([bt('Studentë për njoftim'),data.studentEmails.join('; ')]);
  if(localizedText(data).description)fields.push([bt('Përshkrimi'),localizedText(data).description]);
  for(const [label,value] of fields){
    const term=document.createElement('dt'),detail=document.createElement('dd');
    term.textContent=bt(label);term.style.fontWeight='600';
    detail.textContent=value;detail.style.margin='0 0 .75rem';
    summary.append(term,detail);
  }
}
function confirmReservation(data){
  confirmationData=data;renderConfirmation(data);
  const dialog=$('reservation-dialog');
  dialog.returnValue='back';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true});
    dialog.showModal();
  });
}
function confirmCancellation(data) {
  cancellationPreviewData=data;
  const dialog = $('cancel-dialog');
  $('cancel-question').textContent = bt("Ta anuloni rezervimin \"{v0}\" më {v1}?",{v0:localizedText(data).title,v1:displayDate(data.date)});
  const otherOwner = data.ownerUid !== currentUser.uid;
  $('cancel-reason-field').hidden = !otherOwner;
  $('cancel-reason').required = otherOwner;
  $('cancel-reason').value = '';
  $('cancel-error').textContent = '';
  dialog.returnValue = 'keep';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve({confirmed:dialog.returnValue === 'cancel',reason:otherOwner ? $('cancel-reason').value.trim() : ''}), {once:true});
    dialog.showModal();
  });
}
function safeText(value) { return document.createTextNode(String(value)); }
function fillOptions(element, values, getValue, getLabel) {
  element.replaceChildren();
  for (const v of values) {
    const option = document.createElement('option');
    option.value = getValue(v);
    option.dataset.sourceLabel=getLabel(v);
    option.textContent = displayRoom(bt(getLabel(v)));
    element.appendChild(option);
  }
}
function selectedBooking() {
  return {date:$('date').value, roomId:$('room').value, periodIds:selectedPeriodIds(),
    eventType:$('event-type').value,mode:$('mode').value,ownerUid:editing?.data.ownerUid||currentUser?.uid,
    groupIds:[...$('groups').querySelectorAll('input:checked')].map(input=>input.value),
    teacherIds:[...$('teachers').querySelectorAll('input:checked')].map(input=>input.value)};
}
function renderBookingSummary() {
  const title=isReplacement($('event-type').value)?$('replacement-course').value:localizedText({title:$('title').value.trim(),titleEn:$('title-en').value.trim()}).title;
  $('booking-summary-title').textContent=title||bt($('event-type').value)||bt('Rezervoni një aktivitet');
  let time='';try{time=reservationTime(selectedPeriodIds(),periods);}catch{}
  $('booking-summary-selection').textContent=[displayDate($('date').value),time,
    displayRoom(rooms.find(r=>r.id===$('room').value)?.name||bt('Pa sallë'))].filter(Boolean).join(' · ');
  const names=[];
  for(const [kind,format] of [['groups',displayGroup],['teachers',value=>value]])
    for(const input of $(kind).querySelectorAll('input:checked'))names.push(format(catalog?.[kind]?.[input.value]||input.value));
  $('booking-summary-resources').textContent=names.join(' · ');
}
function renderAvailability() {
  renderBookingSummary();
  const state=availabilityState, status=$('availability-status'), list=$('availability-conflicts'), options=$('availability-alternatives');
  list.replaceChildren();options.replaceChildren();status.className='';
  $('booking-availability').setAttribute('aria-busy',String(state?.status==='loading'));
  if(!state || state.date!==$('date').value || state.status==='loading'){
    status.textContent=bt('Duke kontrolluar disponueshmërinë…');return;
  }
  if(state.status==='empty'){status.textContent=bt('Zgjidhni datën për të kontrolluar disponueshmërinë.');return;}
  if(state.status==='error'){
    status.className='error';status.textContent=bt('Disponueshmëria nuk mund të verifikohet. Rikontrolloni para rezervimit.');return;
  }
  if(!state.day?.bookingAllowed){
    status.className='error';status.textContent=bt('Rezervimet janë të mbyllura për këtë datë.');return;
  }
  let booking;try{booking=selectedBooking();}catch(e){status.className='error';status.textContent=errText(e);return;}
  const model=availabilityModel({...state,editing,moving:movingClass,booking:selectedBooking()});
  const conflicts=bookingConflicts(booking,model);
  const blocked=restrictedMakeupRoom(booking,canCancelAll);
  status.textContent=bt(blocked?MAKEUP_ROOM_NOTICE:conflicts.length?'Ka përplasje në intervalin e zgjedhur.':'Burimet e zgjedhura janë të lira sipas kontrollit të fundit.');
  status.className=blocked||conflicts.length?'error':'ok';
  for(const conflict of conflicts){
    const li=document.createElement('li');
    const id=conflict.resourceId;
    const name=catalog?.groups?.[id]?displayGroup(catalog.groups[id]):catalog?.teachers?.[id]||displayRoom(rooms.find(r=>r.id===id)?.name||id);
    li.textContent=conflict.daily?bt('{name}: ka tashmë një provim në këtë datë.',{name}):bt('{name}: i zënë në {time}',{name,time:conflict.periodIds.map(id=>reservationTime([id],periods)).join(', ')});
    list.append(li);
  }
  if(!conflicts.length&&!blocked){
    if(lastConflictMessage){
      if($('booking-message').textContent===bt(lastConflictMessage))$('booking-message').textContent='';
      if($('message').textContent===bt(lastConflictMessage))message('');
      lastConflictMessage='';
    }
    return;
  }
  const alternatives=bookingAlternatives(booking,model,periods,rooms,canCancelAll);
  const appendOptions=(heading,items,label,apply)=>{
    if(!items.length)return;
    const title=document.createElement('strong');title.textContent=bt(heading);options.append(title);
    const row=document.createElement('div');row.className='availability-options';
    for(const item of items){
      const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label(item);
      button.onclick=()=>{apply(item);$('selection-hint').textContent=bt('Alternativa u përzgjodh. Kontrolloni përmbledhjen para konfirmimit.');
        updateRequestHint();updateLocationField();renderAvailability();renderRoomSlots();
        $(heading==='E njëjta orë, sallë tjetër'?'room':'from').focus();};
      row.append(button);
    }
    options.append(row);
  };
  appendOptions('E njëjta orë, sallë tjetër',alternatives.rooms,room=>displayRoom(room.name)+
    ((requiresApproval||!canCancelAll&&isSpecialRoom(room.id))?' · '+bt('Kërkon miratim'):''),room=>{$('room').value=room.id;});
  appendOptions('Orari i ardhshëm me të njëjtat burime',alternatives.times,ids=>reservationTime(ids,periods),ids=>{
    $('from').value=ids[0];$('through').value=ids.at(-1);
  });
  if(!alternatives.rooms.length&&!alternatives.times.length){const note=document.createElement('p');note.textContent=bt('Nuk ka alternativa me këto burime dhe kohëzgjatje sot. Provoni një datë tjetër ose ndryshoni burimet.');options.append(note);}
}
function refreshSelectedAvailability() {
  renderAvailability();
  if(currentUser&&periods.length&&availabilityState?.status!=='loading'&&
    (!availabilityState||availabilityState.date!==$('date').value||availabilityState.status!=='ready'||Date.now()-availabilityState.checkedAt>=30000))
    readAvailability().catch(e=>message(errText(e),true));
}
function renderRoomSlots() {
  const state=availabilityState,roomId=$('room').value;
  $('slots').replaceChildren();
  if(!state||state.date!==$('date').value||state.status!=='ready')return;
  if(!roomId){$('slots').textContent=bt('Pa sallë të përzgjedhur.');return;}
  const model=availabilityModel({...state,editing,moving:movingClass,booking:selectedBooking()});
  occupied=new Map(periods.map(p=>[p.id,!state.day.bookingAllowed?'closed':model.busy.has(`${roomId}__${p.id}`)?
    ((state.locks[`${roomId}__${p.id}`]||state.occupancy?.examBusy&&Object.values(state.occupancy.examBusy).some(keys=>keys.split('|').includes(`${roomId}__${p.id}`)))&&!(editing?.data.date===state.date&&state.locks[`${roomId}__${p.id}`]===editing.id)?'booking':'fet'):null]));
  for(const p of periods){
    const item=document.createElement('div');item.className='slot';
    const time=document.createElement('time');time.textContent=p.label;
    const busy=occupied.get(p.id),label=document.createElement('span');label.className=busy?'busy':'free';
    label.textContent=bt(busy==='closed'?'Data është e mbyllur':busy==='booking'?'E rezervuar':busy?'Mësim sipas orarit':'Salla e lirë');item.append(time,label);
    if(!busy){const button=document.createElement('button');button.type='button';button.className='reserve-from';button.textContent=bt('Rezervo nga kjo orë');
      button.setAttribute('aria-label',bt('Rezervo nga kjo orë: {v0}',{v0:p.start}));button.onclick=()=>prepareReservation(p);item.append(button);}
    $('slots').append(item);
  }
}
async function readAvailability({force=false}={}) {
  dateCalendar.render();renderBookingSummary();updateRequestHint();updateLocationField();
  if(!currentUser||!periods.length)return null;
  const date=$('date').value,user=currentUser.uid,generation=++availabilityGeneration;
  if(!date){availabilityState={date,status:'empty'};renderAvailability();renderRoomSlots();return null;}
  if(!force&&availabilityState?.date===date&&availabilityState.status==='ready'&&Date.now()-availabilityState.checkedAt<30000){renderAvailability();renderRoomSlots();return availabilityState;}
  availabilityState={date,status:'loading'};renderAvailability();renderRoomSlots();
  try{
    const [daySnap,booked]=await Promise.all([getDoc(doc(db,'calendarDays',date)),getDoc(doc(db,'eventDays',date))]);
    if(!daySnap.exists())throw new BookingError('Data nuk është konfiguruar. Kontaktoni administratorin për importimin e semestrit.');
    const day=daySnap.data();
    const weekly=day.fetActive?await getDoc(doc(db,'weeklyResources',String(day.weekday))):null;
    if([daySnap,booked,weekly].some(snap=>snap?.metadata?.fromCache)||day.fetActive&&!weekly?.exists())throw new BookingError('Disponueshmëria nuk mund të verifikohet. Rikontrolloni para rezervimit.');
    if(generation!==availabilityGeneration||user!==currentUser?.uid||date!==$('date').value)return null;
    if(availabilityErrorMessage){
      if($('message').textContent===bt(availabilityErrorMessage))message('');
      if($('booking-message').textContent===bt(availabilityErrorMessage))$('booking-message').textContent='';
      availabilityErrorMessage='';
    }
    availabilityState={date,day,occupancy:booked.data()||{},locks:booked.data()?.bookings||{},busyKeys:weekly?.data()?.busyKeys||[],status:'ready',checkedAt:Date.now()};
    renderAvailability();renderRoomSlots();return availabilityState;
  }catch(error){
    if(generation!==availabilityGeneration||user!==currentUser?.uid)return null;
    availabilityErrorMessage=errText(error);
    availabilityState={date,status:'error'};renderAvailability();renderRoomSlots();throw error;
  }
}
function stopEditing() {
  $('reservation-entry').hidden=managementView;
  editing=null;
  $('student-emails-field').hidden=false;
  $('student-emails').value='';
  $('edit-banner').hidden=true;$('copy-notice').hidden=true;
  $('booking-heading').textContent=bt('Rezervoni një aktivitet');
  $('booking-submit').textContent=bt('Bëni rezervimin');
  $('title').value='';
  $('replacement-course').value='';$('replacement-date').value='';
  $('replacement-lesson-type').value='';$('replacement-course-type').value='';
  $('title-en').value='';$('description-en').value='';$('english-fields').open=false;$('description-en').oninput();
  $('booking-message').textContent='';
  updateRequestHint();
  if(availabilityState?.status==='ready'){renderAvailability();renderRoomSlots();}
}
async function startEditing(id,data) {
  if(data.eventType==='Mësim'){location.href='./teaching.html?session='+encodeURIComponent(id);return;}
  const user=currentUser;
  if(isReplacement(data.eventType)){try{await ensureCourses();}catch(error){message(errText(error),true);return;}}
  let studentEmails=data.studentEmails;
  try{
   if(!studentEmails)studentEmails=(await getDoc(doc(db,'studentNotifications',id))).data()?.recipients||[];
  }catch(e){message(errText(e),true);return;}
  if(currentUser?.uid!==user?.uid)return;
  data={...data,studentEmails};
  $('reservation-entry').hidden=false;
  $('booking-section').open=true;
  $('booking-receipt').hidden=true;$('copy-notice').hidden=true;
  editing={id,data,revision:data.revision||0};
  $('student-emails-field').hidden=false;
  $('student-emails').value=studentEmails.join('\n');
  $('notification-options').open=studentEmails.length>0;
  $('date').value=data.date;$('room').value=data.roomId;
  $('title-en').value=data.titleEn||'';$('description-en').value=data.descriptionEn||'';
  $('english-fields').open=Boolean(data.titleEn||data.descriptionEn);$('description-en').oninput();
  $('title').value=data.title;$('event-type').value=data.eventType||EVENT_TYPES[0];
  $('replacement-date').value=data.replacementDate||'';
  $('replacement-lesson-type').value=data.lessonType||'';$('replacement-course-type').value=data.courseType||'';
  $('from').value=data.periodIds[0];$('through').value=data.periodIds.at(-1);
  $('visibility').value=data.isPublic?'public':'private';$('visibility').onchange();
  $('mode').value=data.mode||'physical';$('mode').onchange();
  $('location').value=data.location||'';
  $('online-url').value=data.onlineUrl||'';$('description').value=data.description||'';$('description').oninput();
  for(const [kind,ids] of [['groups',data.groupIds||[]],['teachers',data.teacherIds||[]]]){
    $(`${kind}-search`).value='';
    for(const input of $(kind).querySelectorAll('input'))input.checked=ids.includes(input.value);
    filterChoices(kind);
  }
  updateParticipantRequirements();
  $('replacement-course').value=coursesForGroups(courses,selectedGroups()).some(course=>course.title===data.title)?data.title:'';
  $('booking-heading').textContent=bt('Redaktoni rezervimin');
  $('booking-submit').textContent=bt('Ruani ndryshimet');
  $('edit-banner').hidden=false;
  $('edit-notice').textContent=data.ownerUid===currentUser.uid?bt('Po redaktoni rezervimin tuaj.'):bt('Po redaktoni rezervimin e një përdoruesi tjetër. Krijuesi do të njoftohet me email për ndryshimet.');
  $('booking-message').textContent='';$('selection-hint').textContent='';
  readAvailability().catch(e=>message(errText(e),true));
  $('booking-heading').scrollIntoView({behavior:'smooth'});
}
function formValues(){
  return {fields:Object.fromEntries(DRAFT_FIELDS.map(id=>[id,$(id).value])),groups:selectedGroups(),teachers:[...$('teachers').querySelectorAll('input:checked')].map(input=>input.value)};
}
function saveFormDraft(){
  if(movingClass)return;
  clearTimeout(draftTimer);
  if(!draftReady||!draftDirty||!currentUser||applyingForm)return;
  const saved=writeDraft(currentUser.uid,{values:formValues(),edit:editing?{id:editing.id,revision:editing.revision}:null});
  $('draft-status').textContent=bt(saved?'Drafti u ruajt në këtë pajisje. Ndryshimet në emailat e studentëve nuk ruhen në draft.':'Drafti nuk mund të ruhet në këtë shfletues.');
}
function showSavedDraft(){
 if(movingClass)return;
  const draft=readDraft(currentUser?.uid);
  $('saved-draft').hidden=!draft||draftDirty;
  $('saved-draft-message').textContent=bt(draft?.edit?'Keni një draft redaktimi të paruajtur. Dëshironi ta riktheni?':'Keni një rezervim të papërfunduar në këtë pajisje. Dëshironi ta riktheni?');
}
function applyFormValues(values,{keepRecipients=false}={}){
  applyingForm=true;
  try{
    for(const id of DRAFT_FIELDS)if(id!=='replacement-course'&&typeof values.fields?.[id]==='string')$(id).value=values.fields[id];
    for(const kind of ['groups','teachers'])for(const input of $(kind).querySelectorAll('input'))input.checked=(values[kind]||[]).includes(input.value);
    for(const kind of ['groups','teachers']){$(`${kind}-search`).value='';filterChoices(kind);}
    updateParticipantRequirements();
    $('replacement-course').value=values.fields?.['replacement-course']||'';
    if(!keepRecipients)$('student-emails').value='';$('notification-options').open=keepRecipients&&Boolean($('student-emails').value);
    $('english-fields').open=Boolean($('title-en').value||$('description-en').value);
    $('mode').onchange();$('visibility').onchange();$('description').oninput();$('description-en').oninput();
    dateCalendar.render();$('reservation-entry').hidden=false;$('booking-section').open=true;
    $('booking-receipt').hidden=true;renderBookingSummary();
  }finally{applyingForm=false;}
  readAvailability({force:true}).catch(e=>message(errText(e),true));
}
async function restoreFormDraft(){
  const user=currentUser,draft=readDraft(user?.uid);if(!draft)return;
  try{
    if(draft.edit){
      const snap=await getDoc(doc(db,'reservations',draft.edit.id));
      if(currentUser?.uid!==user.uid)return;
      if(!snap.exists()||(snap.data().revision||0)!==draft.edit.revision)throw new BookingError('Rezervimi ka ndryshuar. Drafti nuk mund të rikthehet; hapeni rezervimin përsëri.');
      await startEditing(snap.id,snap.data());
    }else stopEditing();
    if(currentUser?.uid!==user.uid)return;
    if(isReplacement(draft.values.fields?.['event-type']))await ensureCourses();
    applyFormValues(draft.values,{keepRecipients:Boolean(draft.edit)});draftDirty=true;$('saved-draft').hidden=true;
    $('draft-status').textContent=bt('Drafti u rikthye. Kontrolloni datën, burimet dhe njoftimet para konfirmimit.');
    $('booking-form').scrollIntoView({block:'start'});
  }catch(error){message(errText(error),true);}
}
function clearFormDraft(){
  clearTimeout(draftTimer);clearDraft(currentUser?.uid);draftDirty=false;
  $('saved-draft').hidden=true;$('draft-status').textContent='';
}
async function duplicateBooking(data){
  if(data.eventType==='Mësim'){location.href='./teaching.html?activity='+encodeURIComponent(data.teachingActivityId);return;}
  if(isReplacement(data.eventType)){try{await ensureCourses();}catch(error){message(errText(error),true);return;}}
  stopEditing();clearFormDraft();
  const fields={'date':'','room':data.roomId||'','from':data.periodIds[0],'through':data.periodIds.at(-1),'event-type':data.eventType,
    'mode':data.mode||'physical','location':data.location||'','online-url':data.onlineUrl||'','title':data.title||'','title-en':data.titleEn||'',
    'description':data.description||'','description-en':data.descriptionEn||'','visibility':'private','replacement-course':isReplacement(data.eventType)?data.title:'',
    'replacement-date':'','replacement-lesson-type':data.lessonType||'','replacement-course-type':data.courseType||''};
  applyFormValues({fields,groups:data.groupIds,teachers:data.teacherIds});
  $('copy-notice').hidden=false;$('copy-notice').textContent=bt('Po krijoni një kopje të re. Zgjidhni datën dhe kontrolloni burimet. Emailat e studentëve nuk u kopjuan; emaili javor është çaktivizuar derisa ta zgjidhni përsëri.');
  draftDirty=true;saveFormDraft();$('date-calendar').scrollIntoView({block:'center'});
}
function bookingNeedsApproval(data){return requiresApproval||!canCancelAll&&(movingClass?(isSpecialRoom(movingClass.lesson.roomId)||isSpecialRoom(data.roomId)):editing?needsReapproval(editing.data,data):isSpecialRoom(data.roomId));}
async function applyClassMoveLink(profile){
 const params=new URLSearchParams(location.search),id=params.get('move'),originalDate=params.get('original-date');if(!id)return;
 if(!/^class-[A-Za-z0-9_-]+$/.test(id)||!/^\d{4}-\d{2}-\d{2}$/.test(originalDate||''))throw new BookingError('Lidhja e zhvendosjes nuk është e vlefshme.');
 const uid=currentUser.uid;const [lessonSnap,daySnap]=await Promise.all([getDoc(doc(db,'regularClasses',id)),getDoc(doc(db,'calendarDays',originalDate))]);if(currentUser?.uid!==uid)return;
 const lesson=lessonSnap.data(),day=daySnap.data();
 if(!lesson||(!canCancelAll&&!lesson.teacherIds.some(t=>profile.teacherIds?.includes(t)))||!day?.fetActive||day.cancelledClasses?.[id]||String(day.weekday)!==lesson.weekday)throw new BookingError('Mësimi origjinal ka ndryshuar ose është anuluar. Rifreskoni dhe provoni përsëri.');
 await ensureCourses();
 const course=coursesForGroups(courses,lesson.groupIds).find(course=>course.title===lesson.publicInfo.subject);if(!course)throw new BookingError('Lënda nuk u gjet në orarin zyrtar. Kontaktoni administratorin.');
 stopEditing();movingClass={classId:id,originalDate,lesson};
 const tag=String(lesson.tag||'').toLowerCase();
 applyFormValues({fields:{date:originalDate,room:lesson.roomId,from:lesson.periodIds[0],through:lesson.periodIds.at(-1),'event-type':'Zëvendësim i mësimit',mode:'physical',visibility:'private','replacement-course':course.title,'replacement-date':originalDate,'replacement-lesson-type':tag.includes('ushtr')?'exercises':'lecture','replacement-course-type':tag.includes('zgjedh')?'elective':'obligatory'},groups:lesson.groupIds,teachers:lesson.teacherIds});
 $('class-move-source').hidden=false;$('class-move-reason').required=true;$('room').querySelector('option[value=""]').disabled=true;
 $('class-move-original').textContent=lesson.publicInfo.subject+' · '+displayDate(originalDate)+' · '+reservationTime(lesson.periodIds,periods)+' · '+historyField('roomId',lesson);
 for(const input of document.querySelectorAll('#groups input,#teachers input'))input.disabled=true;
 for(const key of ['event-type','replacement-course','replacement-date','mode','visibility','through'])$(key).disabled=true;
 $('booking-heading').textContent=bt('Zhvendosni mësimin');await readAvailability({force:true});
}
function clearClassMove(){movingClass=null;if($('room').querySelector('option[value=""]'))$('room').querySelector('option[value=""]').disabled=false;$('class-move-source').hidden=true;$('class-move-reason').required=false;$('class-move-reason').value='';for(const input of document.querySelectorAll('#groups input,#teachers input'))input.disabled=false;for(const key of ['event-type','replacement-course','replacement-date','mode','visibility','through'])$(key).disabled=false;}
$('stop-class-move').onclick=()=>{location.href=location.pathname+'?section=class-cancellations';};
async function applyMakeupLink(profile){
  const params=new URLSearchParams(location.search),id=params.get('makeup'),original=params.get('original-date');
  if(!id)return;
  if(!/^class-[A-Za-z0-9_-]+$/.test(id)||!validReplacementDate(original)||original<settings.startDate||original>settings.endDate)throw new BookingError('Lidhja për zëvendësimin e mësimit nuk është e vlefshme.');
  const makeupUser=currentUser?.uid;
  const [lessonSnap,daySnap]=await Promise.all([getDoc(doc(db,'regularClasses',id)),getDoc(doc(db,'calendarDays',original))]);
  if(currentUser?.uid!==makeupUser)return;
  const lesson=lessonSnap.data();
  if(!lesson||(!canCancelAll&&!lesson.teacherIds.some(id=>profile.teacherIds?.includes(id)))||!daySnap.data()?.cancelledClasses?.[id])throw new BookingError('Kjo orë nuk është e anuluar ose nuk i përket mësimit tuaj.');
  const tag=String(lesson.tag||lesson.publicInfo?.tag||'').toLowerCase();
  await ensureCourses();
 const course=coursesForGroups(courses,lesson.groupIds).find(course=>course.title===lesson.subject);
  const room=restrictedMakeupRoom({...lesson,eventType:'Zëvendësim i mësimit'},canCancelAll)?'':lesson.roomId;
  applyFormValues({fields:{'date':'','room':room||'','from':lesson.periodIds[0],'through':lesson.periodIds.at(-1),'event-type':'Zëvendësim i mësimit',
    'mode':'physical','location':'','online-url':'','title':'','title-en':'','description':'','description-en':'','visibility':'private','replacement-course':course?.title||'',
    'replacement-date':original,'replacement-lesson-type':tag.includes('ligj')?'lecture':tag.includes('ushtr')?'exercises':'','replacement-course-type':tag.includes('oblig')?'obligatory':tag.includes('zgjedh')?'elective':''},groups:lesson.groupIds,teachers:lesson.teacherIds});
  $('copy-notice').hidden=false;$('copy-notice').textContent=bt('Të dhënat e mësimit të anuluar u plotësuan. Zgjidhni datën e re dhe kontrolloni lëndën, klasifikimin dhe burimet.');
}
$('restore-draft').onclick=restoreFormDraft;$('discard-draft').onclick=clearFormDraft;
for(const eventName of ['input','change'])$('booking-form').addEventListener(eventName,()=>{
  if(!draftReady||applyingForm)return;draftDirty=true;clearTimeout(draftTimer);draftTimer=setTimeout(saveFormDraft,400);
});
window.addEventListener('pagehide',saveFormDraft);
function updateRequestHint() {
  const special=bookingNeedsApproval({roomId:$('room').value});
  const blocked=restrictedMakeupRoom({roomId:$('room').value,eventType:$('event-type').value},canCancelAll);
  $('makeup-room-notice').hidden=canCancelAll||!isSpecialRoom($('room').value);
  $('makeup-room-notice').textContent=bt(MAKEUP_ROOM_NOTICE);
  $('request-hint').hidden=!special||blocked;
  $('request-hint').textContent=movingClass?bt('Mësimi origjinal mbetet në fuqi deri në konfirmimin e rezervimit zëvendësues. Nëse kërkohet miratim, nuk ndryshon deri në miratim.'):requiresApproval
    ? bt('Çdo rezervim dhe ndryshim nga kjo llogari kërkon miratim. Kërkesat, me ose pa sallë, shfaqen në orar vetëm pas miratimit. Deri atëherë, rezervimi ekzistues mbetet në fuqi.')
    : editing
    ? bt('Vetëm ndryshimi i sallës, datës ose orës kërkon miratim. Të dhënat e tjera mund të ruhen menjëherë. Deri në miratim, rezervimi ekzistues mbetet në fuqi.')
    : bt('Kjo sallë kërkon miratim. Kërkesa nuk e zë sallën dhe nuk shfaqet në orarin publik deri në miratim.');
  $('booking-submit').textContent=movingClass?bt(special?'Dërgoni kërkesën për zhvendosje':'Zhvendosni mësimin'):editing?bt('Ruani ndryshimet'):special?bt('Dërgoni kërkesën për rezervim'):bt('Bëni rezervimin');
  const submit=$('booking-submit');
  submit.disabled=blocked||submit.dataset.saving==='true';
}
function statusBadge(kind){
 const badge=document.createElement('strong');badge.className='reservation-status status-'+kind;
 badge.textContent={confirmed:bt('E konfirmuar'),pending:bt('Në pritje të miratimit'),rejected:bt('E refuzuar'),withdrawn:bt('E tërhequr'),cancelled:bt('Anuluar')}[kind];return badge;
}
function bookingCalendar(id,data){
 const slots=periods.filter(p=>data.periodIds.includes(p.id)).sort((a,b)=>a.start.localeCompare(b.start));
 return calendarActions({id,...localizedText(data),date:data.date,start:slots[0].start,end:slots.at(-1).end,room:data.roomId?displayRoom(rooms.find(r=>r.id===data.roomId)?.name||data.roomId):data.location||bt('Pa sallë'),onlineUrl:data.onlineUrl},bt);
}
function requestDetails(data) {
  const lines=[`${displayDate(data.date)} · ${displayRoom(rooms.find(r=>r.id===data.roomId)?.name||data.roomId)} · ${reservationTime(data.periodIds,periods)}`,localizedText(data).title,
    bt("Kërkuesi: {v0}",{v0:data.creatorName}),bt("Lloji: {v0}",{v0:bt(data.eventType)}),
    bt("Grupet: {v0}",{v0:data.groupIds.map(id=>displayGroup(catalog.groups[id]||id)).join(', ')||bt('Pa grup')}),
    bt("Mësimdhënësit: {v0}",{v0:data.teacherIds.map(id=>catalog.teachers[id]||id).join(', ')||bt('Pa mësimdhënës')}),
    bt("Emaili javor: {v0} · {v1}",{v0:data.isPublic?bt('Po'):bt('Jo'),v1:bt(modeLabel(data.mode))})];
  if(data.classMove)lines.push(bt('Mësimi origjinal')+': '+displayDate(data.classMove.originalDate)+' · '+reservationTime(data.classMove.original.periodIds,periods)+' · '+data.classMove.original.roomName,bt('Arsyeja')+': '+data.classMove.reason);
  if(data.replacementDate)lines.push(bt('Data e mësimit që zëvendësohet')+': '+displayDate(data.replacementDate));
  lines.push(...replacementDetails(data).map(([label,value])=>bt(label)+': '+bt(value)));
  if(data.studentEmails?.length)lines.push(bt('Studentë për njoftim')+': '+data.studentEmails.join('; '));
  if(data.location)lines.push(bt("Lokacioni: {v0}",{v0:data.location}));
  if(data.onlineUrl)lines.push(data.onlineUrl);
  if(localizedText(data).description)lines.push(localizedText(data).description);
  return lines.join('\n');
}
function confirmRequestDecision(data,outcome) {
  decisionPreviewData=data;
  $('request-decision-heading').textContent=outcome==='approved'?bt('Miratoni kërkesën'):bt('Refuzoni kërkesën');
  $('request-decision-summary').textContent=(data.requestId?requestReference(data.requestId)+'\n':'')+requestDetails(data);
  $('request-decision-reason').value='';$('request-decision-error').textContent='';
  const dialog=$('request-decision-dialog');dialog.returnValue='back';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'?$('request-decision-reason').value.trim():null),{once:true});
    dialog.showModal();
  });
}
function decisionTimestamp(value) {
  return formatDateTime(value,getLanguage(),bt('Nuk është regjistruar'));
}

function decisionCard(decision) {
  const data=decision.booking,card=document.createElement('article');card.className='decision-card';
  const heading=document.createElement('h3');
  heading.textContent=`${decision.reservationId?bt('Ndryshim rezervimi')+' · ':''}${decision.outcome==='approved'?bt('Miratuar'):bt('Refuzuar')} · ${localizedText(data).title}`;
  const details=document.createElement('dl');details.className='decision-details';
  const fields=[
    [bt('Kërkuesi'),data.creatorName||bt('Emri nuk është i disponueshëm')],
    [bt('Salla'),displayRoom(rooms.find(room=>room.id===data.roomId)?.name||catalog.rooms?.[data.roomId]||data.roomId||bt('Pa sallë'))],
    [bt('Data e aktivitetit'),displayDate(data.date)],[bt('Ora'),reservationTime(data.periodIds,periods)],
    [bt('Lloji i aktivitetit'),bt(data.eventType)||bt('Nuk është regjistruar')],
    ...(data.replacementDate?[[bt('Data e mësimit që zëvendësohet'),displayDate(data.replacementDate)]]:[]),
    ...replacementDetails(data).map(([label,value])=>[bt(label),bt(value)]),
    [bt('Mësimdhënësit'),(data.teacherIds||[]).map(id=>catalog.teachers[id]||id).join(', ')||bt('Pa mësimdhënës')],
    [bt('Grupet e studentëve'),(data.groupIds||[]).map(id=>displayGroup(catalog.groups[id]||id)).join(', ')||bt('Pa grup të studentëve')],
    [bt('Përfshijeni në emailin javor'),data.isPublic?bt('Po'):bt('Jo')],
    [bt('Mënyra e zhvillimit'),bt(modeLabel(data.mode))],
    ...(data.location?[[bt('Lokacioni'),data.location]]:[]),
    ...(data.onlineUrl?[[bt('Linku i ngjarjes online'),data.onlineUrl]]:[]),
    ...(localizedText(data).description?[[bt('Përshkrimi i aktivitetit'),localizedText(data).description]]:[]),
    ...(data.studentEmails?.length?[[bt('Studentë për njoftim'),data.studentEmails.join('; ')]]:[]),
    [bt('Kërkesa u dërgua më'),decisionTimestamp(data.createdAt)],
    [bt('Vendimi nga'),decision.deciderName||bt('Emri nuk është i disponueshëm')],
    [bt('Vendimi u mor më'),decisionTimestamp(decision.createdAt)],
    [bt('Arsyeja e vendimit'),decision.reason]
  ];
  for(const [label,value] of fields){
    const term=document.createElement('dt'),detail=document.createElement('dd');term.textContent=bt(label);detail.textContent=value;
    if(label===bt('Linku i ngjarjes online')&&/^https?:\/\//i.test(value)){
      const link=document.createElement('a');link.textContent=value;link.href=value;link.target='_blank';link.rel='noopener noreferrer';detail.replaceChildren(link);
    }
    details.append(term,detail);
  }
  card.append(statusBadge(decision.outcome==='approved'?'confirmed':'rejected'),heading,details);return card;
}
async function readRequests() {
  if(!currentUser)return;
  const requestUser=currentUser.uid;
  const own=path=>canCancelAll?collection(db,path):query(collection(db,path),where(path==='requestDecisions'?'booking.ownerUid':'ownerUid','==',currentUser.uid));
  const [pending,editPending,decisions,links]=await Promise.all([getDocs(own('reservationRequests')),getDocs(own('reservationEditRequests')),getDocs(own('requestDecisions')),getDocs(own('requestLinks'))]);
  if(currentUser?.uid!==requestUser)return;
  requestLinks=links.docs.map(d=>({id:d.id,...d.data()}));
  const requests=[...pending.docs,...editPending.docs.map(d=>({id:d.id,edit:true,data:()=>({...d.data().booking,createdAt:d.data().createdAt,reservationId:d.data().reservationId,withdrawnAt:d.data().withdrawnAt})}))];
  requestCards=[];decisionCards=[];
  $('requests-heading').textContent=canCancelAll?bt('Kërkesat për miratim'):bt('Kërkesat e mia');
  const wrapper=$('reservation-requests');wrapper.replaceChildren();
  if(!requests.length)wrapper.textContent=bt('Nuk ka kërkesa në pritje.');
  for(const item of requests.sort((a,b)=>a.data().date.localeCompare(b.data().date))){
    const data=item.data(),card=document.createElement('div');card.className='request-card';card.dataset.requestId=item.id;card.append(statusBadge(data.withdrawnAt?'withdrawn':'pending'));
    const reference=document.createElement('p');reference.className='booking-reference';reference.textContent=requestReference(item.id);card.append(reference);
    const details=document.createElement('p');details.style.whiteSpace='pre-wrap';details.textContent=(item.edit?bt('Kërkesë për ndryshimin e rezervimit. Rezervimi ekzistues mbetet në fuqi.')+'\n':'')+requestDetails(data)+'\n'+bt(data.withdrawnAt?'E tërhequr':'Në pritje të miratimit');
    if(managementView){
      const title=document.createElement('h3');title.textContent=localizedText(data).title;
      const when=document.createElement('p');when.textContent=displayDate(data.date)+' · '+reservationTime(data.periodIds,periods)+' · '+displayRoom(rooms.find(room=>room.id===data.roomId)?.name||bt('Pa sallë'));
      const disclosure=document.createElement('details'),summary=document.createElement('summary');summary.textContent=bt('Hollësitë e aktivitetit');disclosure.append(summary,details);const requester=document.createElement('p');requester.textContent=bt('Kërkuesi: {v0}',{v0:data.creatorName||bt('Emri nuk është regjistruar')});card.append(title,when,requester,disclosure);
    }else card.append(details);
    const feedback=document.createElement('p');feedback.setAttribute('role','status');feedback.style.whiteSpace='pre-wrap';
    if(canCancelAll&&!data.withdrawnAt)for(const [outcome,label] of [['approved',bt('Miratoni')],['rejected',bt('Refuzoni')]]){
      const button=document.createElement('button');button.type='button';button.textContent=label;button.className=outcome==='rejected'?'danger':'';
      button.onclick=async()=>{
        const reason=await confirmRequestDecision({...data,requestId:item.id},outcome);if(reason===null)return;
        card.querySelectorAll('button').forEach(b=>b.disabled=true);
        try{
          await (item.edit?decideReservationEditRequest:decideReservationRequest)(db,item.id,outcome,reason,currentUser);
          await Promise.all([readRequests(),readMyBookings(),readAvailability({force:true})]);
          message(outcome==='approved'?bt('Kërkesa u miratua dhe rezervimi u publikua. Njoftimi me email është në pritje të dërgimit.'):bt('Kërkesa u refuzua dhe u fshi. Njoftimi me email është në pritje të dërgimit.'));
        }catch(e){feedback.textContent=errText(e);feedback.className='error';card.querySelectorAll('button').forEach(b=>b.disabled=false);}
      };card.append(button,document.createTextNode(' '));
    }
    if(data.ownerUid===currentUser.uid&&!data.withdrawnAt){
      const withdraw=document.createElement('button');withdraw.type='button';withdraw.className='secondary';withdraw.textContent=bt('Tërhiqni kërkesën');
      withdraw.onclick=async()=>{
        if(!await confirmWithdrawal(data))return;
        card.querySelectorAll('button').forEach(button=>button.disabled=true);
        try{await withdrawReservationRequest(db,item.id,Boolean(item.edit),currentUser);await Promise.all([readRequests(),readMyBookings(),readEmailDelivery()]);message(bt('Kërkesa u tërhoq. Rezervimet e konfirmuara mbeten të pandryshuara.'));}
        catch(error){feedback.textContent=errText(error);card.querySelectorAll('button').forEach(button=>button.disabled=false);}
      };card.append(withdraw);
    }
    const timeline=document.createElement('p');timeline.className='management-timeline';timeline.textContent=bt('Kërkesa u dërgua më')+': '+decisionTimestamp(data.createdAt)+(data.withdrawnAt?' · '+bt('E tërhequr')+': '+decisionTimestamp(data.withdrawnAt):'');card.append(timeline);
    const link=document.createElement('button');link.type='button';link.className='secondary';link.textContent=bt('Lidhni me një kërkesë tjetër');link.onclick=()=>chooseRelatedRequest(item.id);card.append(link);
    card.append(feedback);wrapper.append(card);
    requestCards.push({id:item.id,kind:item.edit?'edit':'request',data,card});
  }
  const history=$('request-decisions');history.replaceChildren();
  if(!decisions.docs.length)history.textContent=bt('Ende nuk ka vendime për kërkesat.');
  for(const item of decisions.docs.sort((a,b)=>(b.data().createdAt?.seconds||0)-(a.data().createdAt?.seconds||0))){
    const card=decisionCard(item.data());const ref=document.createElement('p');ref.className='booking-reference';ref.textContent=requestReference(item.id);card.prepend(ref);history.append(card);decisionCards.push({id:item.id,kind:'decision',data:item.data().booking,decision:item.data(),card});
  }
  renderManagement();
}
function todayDate() {
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Tirane',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
async function readMyBookings() {
  if (!currentUser) return;
  const bookingUser=currentUser.uid;
  const reservations = collection(db, 'reservations');
  const snap = await getDocs(canCancelAll ? reservations : query(reservations, where('ownerUid','==',currentUser.uid)));
  if(currentUser?.uid!==bookingUser)return;
  reservationCards=[];
  $('reservations-heading').textContent = canCancelAll ? bt('Të gjitha rezervimet') : bt('Rezervimet e mia');
  const today=todayDate();
  const byDate=(a,b)=>a.data().date.localeCompare(b.data().date)||a.data().periodIds[0].localeCompare(b.data().periodIds[0]);
  const upcoming=snap.docs.filter(item=>item.data().date>=today).sort(byDate);
  const past=snap.docs.filter(item=>item.data().date<today).sort((a,b)=>byDate(b,a));
  const sorted=[...upcoming,...past];
  const wrapper = $('my-reservations'),archive=$('past-reservations');
  wrapper.replaceChildren();archive.replaceChildren();
  $('past-reservations-summary').textContent=bt("Rezervimet e kaluara ({v0})",{v0:past.length});

  for (const item of sorted) {
    const data = item.data();
    const roomName = data.roomId?displayRoom(rooms.find(r=>r.id===data.roomId)?.name||data.roomId):data.location||bt('Pa sallë');
    const div = document.createElement('div');
    div.className = 'slot';div.dataset.reservationId=item.id;
    div.dataset.search=normalizeSearch([data.title,data.titleEn,data.descriptionEn,data.date,formatDate(data.date,'sq'),formatDate(data.date,'en'),roomName,rooms.find(r=>r.id===data.roomId)?.name,data.creatorName,data.eventType,bt(data.eventType),data.description,...(data.groupIds||[]).map(id=>catalog.groups[id]||id),reservationTime(data.periodIds,periods),...(data.groupIds||[]).map(id=>displayGroup(catalog.groups[id]||id)),...(data.teacherIds||[]).map(id=>catalog.teachers[id]||id)].filter(Boolean).join(' '));
    const description = document.createElement('span');
    description.append(safeText(`${displayDate(data.date)} · ${roomName} · ${localizedText(data).title} · ${reservationTime(data.periodIds, periods)}`));
    if (canCancelAll) description.append(safeText(bt(" · Rezervuar nga: {v0}",{v0:data.creatorName || (data.ownerUid === currentUser.uid ? currentUser.displayName : '') || bt('Emri nuk është i disponueshëm')})));
    if(managementView){description.replaceChildren();const title=document.createElement('h3');title.textContent=localizedText(data).title;
      const when=document.createElement('p');when.textContent=displayDate(data.date)+' · '+reservationTime(data.periodIds,periods)+' · '+roomName;description.append(title,when);
      if(canCancelAll){const owner=document.createElement('small');owner.textContent=bt('Rezervuar nga')+': '+(data.creatorName||bt('Emri nuk është i disponueshëm'));description.append(owner);}}
    const button = document.createElement('button');
    button.className = 'danger';
    button.textContent = bt('Anuloni');
    button.onclick = async () => {
      const confirmation = await confirmCancellation(data);
      if (!confirmation.confirmed) return;
      button.disabled = true;
      try {
        await cancelReservation(item.id, confirmation.reason);
        $('booking-receipt').hidden=true;
        await Promise.all([readMyBookings(), readAvailability({force:true})]);
        message(data.ownerUid === currentUser.uid ? bt('Rezervimi u anulua.') : bt('Rezervimi u anulua. Njoftimi me email është në pritje të dërgimit.'));
      } catch(e) { message(errText(e), true); button.disabled = false; }
    };
    const edit=document.createElement('button');
    edit.type='button';edit.className='secondary';edit.textContent=bt('Redaktoni');
    edit.onclick=()=>startEditing(item.id,data);
    const duplicate=document.createElement('button');duplicate.type='button';duplicate.className='secondary';duplicate.textContent=bt('Kopjoni rezervimin');duplicate.onclick=()=>duplicateBooking(data);
    const actions=document.createElement('div');actions.className='reservation-actions';actions.append(edit,duplicate,button);
    div.append(statusBadge('confirmed'),description,actions,bookingCalendar(item.id,data));
    (data.date<today?archive:wrapper).appendChild(div);
    reservationCards.push({id:item.id,kind:'reservation',data,card:div});
  }
  filterReservations();renderManagement();
}
let emailViewGeneration=0,emailCheckedAt=null,emailPage={},emailPublicEvents=[];
$('email-week').value=weekForDate(todayDate()).start;
$('email-week').onchange=()=>readEmailDelivery();
$('email-load-older').onclick=()=>readEmailDelivery({older:true});
function teacherDeliveryView(notice){return renderTeacherDelivery(notice,{notices:managementNotices,teachers:catalog?.teachers,translate:bt,statusLabel:deliveryLabel,formatTime:decisionTimestamp});}
function renderEmailAlerts(){
 const box=$('email-delivery-alerts'),list=$('email-alert-list');list.replaceChildren();
 const alerts=managementView&&currentUser&&canCancelAll&&managementEmailLoaded?teacherNotificationAlerts(managementNotices):[];
 box.hidden=!alerts.length;if(!alerts.length)return;
 $('email-alert-summary').textContent=bt('Njoftime për mësimdhënësit: {failed} të dështuara · {overdue} në pritje mbi 15 minuta.',{failed:alerts.filter(a=>a.type==='failed').length,overdue:alerts.filter(a=>a.type==='overdue').length});
 $('email-alert-checked').textContent=bt('Sipas kontrollit të fundit: {v0}. Rifreskoni statusin për përditësime.',{v0:decisionTimestamp(emailCheckedAt)});
 for(const {notice,type} of alerts.slice(0,5)){
  const item=document.createElement('li'),link=document.createElement('a');link.href='#'+noticeAnchor(notice);
  link.textContent=(localizedText(notice.booking||{}).title||bt('Rezervim'))+' · '+bt(type==='failed'?'Dështuar':'Në pritje mbi 15 minuta');
  link.onclick=()=>{$('email-delivery-section').open=true;requestAnimationFrame(()=>document.getElementById(noticeAnchor(notice))?.focus());};item.append(link);list.append(item);
 }
}
// Age warnings use already-loaded records and make no database requests.
setInterval(()=>{if(!document.hidden)renderEmailAlerts();},60000);
$('refresh-email-alerts').onclick=()=>readEmailDelivery();
async function readEmailDelivery({older=false}={}){
 const user=currentUser, elevated=canCancelAll, generation=++emailViewGeneration;
 if(!user)return;
 const feedback=$('email-delivery-feedback'),list=$('email-delivery-list');feedback.textContent=bt('Duke ngarkuar…');list.replaceChildren();
 try{
  const loaded=await loadEmailDeliveries(db,user,elevated,{page:older?emailPage:{},older,week:$('email-week').value||todayDate(),previous:{publicEvents:emailPublicEvents}});
  let {notices,publicEvents}=loaded;
  if(currentUser?.uid!==user.uid||generation!==emailViewGeneration)return;
  emailPage=loaded.page;emailPublicEvents=publicEvents;
  if(older)notices=[...new Map([...historyNotices,...notices].map(n=>[n.path,n])).values()];
  $('email-load-older').hidden=!Object.values(emailPage.more||{}).some(Boolean);
  $('email-load-older').textContent=bt('Njoftime më të vjetra');
  $('email-week').hidden=!elevated;$('email-week-label').hidden=!elevated;
  $('email-week-label').textContent=bt('Java e përmbledhjes publike');
  const visibleNotices=visibleEmailNotices(notices,{uid:user.uid,teacherIds:ownTeacherIds});
  historyNotices=notices;managementNotices=visibleNotices;managementEmailLoaded=true;emailCheckedAt=new Date();renderManagement();renderEmailAlerts();
  const retryButton=(card,paths)=>{
   const button=document.createElement('button');button.type='button';button.textContent=bt('Riprovoni dërgimin');
   button.onclick=async()=>{button.disabled=true;let count=0;
    try{for(const path of paths)if(await retryEmail(db,path,user))count++;
     await readEmailDelivery();feedback.textContent=bt("{v0} njoftime u vendosën në pritje. Dërgimi bëhet në ekzekutimin e radhës; mund të ketë vonesa.",{v0:count});
    }catch(e){feedback.textContent=bt("{v0} njoftime u vendosën në pritje. ",{v0:count})+errText(e);button.disabled=false;}
   };card.append(button);
  };
  for(const notice of visibleNotices.filter(n=>n.status!=='recorded').sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0))){
   const card=document.createElement('article');card.className='decision-card';card.id=noticeAnchor(notice);card.tabIndex=-1;
   const heading=document.createElement('h3');heading.textContent=`${bt(notice.kind)} · ${localizedText(notice.booking||{}).title||bt('Rezervim')}`;
   const text=document.createElement('p');text.style.whiteSpace='pre-wrap';text.textContent=[bt("Statusi: {v0}",{v0:bt(deliveryLabel(notice.status))}),bt("Data e aktivitetit: {v0}",{v0:displayDate(notice.booking?.date)}),bt("Kërkuesi: {v0}",{v0:notice.booking?.creatorName||'—'}),bt("Krijuar: {v0}",{v0:decisionTimestamp(notice.createdAt)}),notice.sentAt?bt("Dërguar: {v0}",{v0:decisionTimestamp(notice.sentAt)}):'',notice.lastAttemptAt?bt("Përpjekja e fundit: {v0}",{v0:decisionTimestamp(notice.lastAttemptAt)}):'',notice.status==='failed'?bt('Dërgimi kërkon ndërhyrjen e administratorit.'):''].filter(Boolean).join('\n');card.append(heading,text);
   if(isTeacherNotice(notice))card.append(teacherDeliveryView(notice));
   if(elevated&&notice.status==='failed')retryButton(card,[notice.path]);list.append(card);
  }
  for(const event of publicEvents.sort((a,b)=>b.booking.date.localeCompare(a.booking.date))){
   const card=document.createElement('article');card.className='decision-card';const heading=document.createElement('h3');heading.textContent=bt("Përmbledhje javore · {v0}",{v0:displayDate(event.week.start)});
   const counts={sent:0,failed:0,waiting:0,skipped:0};for(const d of event.deliveries){if(d.status==='sent')counts.sent++;else if(d.status==='failed')counts.failed++;else if(d.status==='skipped')counts.skipped++;else counts.waiting++;}
   counts.waiting+=Math.max(0,event.expected-event.deliveries.length);
   const ended=event.week.end<=todayDate();
   const text=document.createElement('p');text.textContent=bt("{v0} · Dërguar: {v1} · Dështuar: {v2} · {v3}: {v4} · Të anashkaluara: {v5}. ",{v0:displayDate(event.booking.date),v1:counts.sent,v2:counts.failed,v3:ended?bt('Pa dërguar'):bt('Në pritje'),v4:counts.waiting,v5:counts.skipped})+(!event.enabled?bt('Njoftimet publike janë të çaktivizuara. '):event.expected===0?bt('Lista e marrësve nuk është konfiguruar. '):'')+bt('Përmbledhje javore: çdo të hënë në 08:00, për javën e hënë–e diel. Statusi i dërgimit i përket emailit javor.');card.append(heading,text);
   if(!ended&&counts.failed)retryButton(card,event.deliveries.filter(d=>d.status==='failed').map(d=>d.path));list.append(card);
  }
  feedback.textContent=list.children.length?bt('Shfaqen njoftimet e ngarkuara dhe java e zgjedhur. Përdorni “Njoftime më të vjetra” për historikun.'):bt('Nuk ka njoftime për të shfaqur.');
 }catch(e){if(currentUser?.uid===user.uid&&generation===emailViewGeneration)feedback.textContent=errText(e);}
}
function confirmWithdrawal(data){
  const dialog=$('withdraw-dialog');$('withdraw-summary').textContent=localizedText(data).title+' · '+displayDate(data.date);
  dialog.returnValue='back';dialog.showModal();
  return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true}));
}
function requestRows(){return requestCards.map(r=>({id:r.id,booking:r.data,createdAt:r.data.createdAt,withdrawnAt:r.data.withdrawnAt,reservationId:r.data.reservationId}));}
function decisionRows(){return decisionCards.map(r=>({id:r.id,...r.decision}));}
function historyField(key,data){
 if(key==='date'||key==='replacementDate')return data[key]?displayDate(data[key]):'—';
 if(key==='isPublic')return bt(data.isPublic?'Po':'Jo');if(key==='studentEmails')return(data.studentEmails||[]).join('; ')||'—';
 if(key==='eventType')return bt(data.eventType||'—');
 if(key==='lessonType')return bt({lecture:'Ligjëratë',exercises:'Ushtrime'}[data.lessonType]||'—');if(key==='courseType')return bt({obligatory:'Obligative',elective:'Zgjedhore'}[data.courseType]||'—');if(key==='periodIds')return reservationTime(data.periodIds||[],periods);
 if(key==='roomId')return displayRoom(rooms.find(r=>r.id===data.roomId)?.name||bt('Pa sallë'));
 if(key==='teacherIds'||key==='groupIds')return(data[key]||[]).map(id=>(key==='teacherIds'?catalog.teachers:catalog.groups)?.[id]||id).join(', ')||'—';
 if(key==='mode')return bt(modeLabel(data.mode));return data[key]||'—';
}
function bookingHistory(row){
 const id=row.decision?.reservationId||row.data.reservationId||row.id,uid=currentUser.uid;
 return historyView(id,{booking:row.kind==='reservation'?row.data:undefined,notices:historyNotices,requests:requestRows(),decisions:decisionRows()},
 {t:bt,time:decisionTimestamp,field:historyField,reference:((['request','edit'].includes(row.kind)&&!row.data.reservationId)||(row.kind==='decision'&&row.decision.outcome!=='approved'&&!row.decision.reservationId))?requestReference(row.id):reservationReference(id),load:async()=>{if(!activityHistoryCache.has(id)){const {loadActivityHistory}=await import('./activity-history-store.js');activityHistoryCache.set(id,loadActivityHistory(db,id,currentUser,canCancelAll).catch(error=>{activityHistoryCache.delete(id);throw error;}));}const result=await activityHistoryCache.get(id);if(currentUser?.uid!==uid)throw Error('Account changed');return result;}});
}
function renderInbox(){
 if(!currentUser||!canCancelAll)return;$('approval-inbox-panel').hidden=false;
 for(const row of requestCards){row.card.querySelector(':scope > .booking-history')?.remove();row.card.append(bookingHistory(row));}
 renderApprovalInbox({list:$('approval-list'),feedback:$('approval-feedback'),requests:requestRows(),decisions:decisionRows(),links:requestLinks,cards:new Map(requestCards.map(r=>[r.id,r.card])),sort:$('approval-sort').value,search:$('approval-search').value,today:todayDate(),t:bt,time:decisionTimestamp,when:data=>displayDate(data.date)+' · '+reservationTime(data.periodIds,periods)+' · '+historyField('roomId',data),onUnlink:async id=>{try{await unlinkRequests(db,id);await readRequests();}catch(error){message(errText(error),true);}}});
}
async function chooseRelatedRequest(id){
 const rows=[...requestRows(),...decisionRows()].map(r=>({...r,booking:r.booking||r.data})),first=rows.find(r=>r.id===id);if(!first)return;
 const others=rows.filter(r=>r.id!==id&&r.booking.ownerUid===first.booking.ownerUid);
 if(!others.length){message(bt('Nuk ka kërkesa të tjera të të njëjtit kërkues.'),true);return;}
 $('request-link-first').textContent=requestReference(id)+' · '+first.booking.title;
 $('request-link-second').replaceChildren();for(const other of others){const option=document.createElement('option');option.value=other.id;option.textContent=requestReference(other.id)+' · '+other.booking.title+' · '+displayDate(other.booking.date)+' · '+reservationTime(other.booking.periodIds,periods);$('request-link-second').append(option);}
 const dialog=$('request-link-dialog');dialog.returnValue='back';dialog.showModal();
 dialog.addEventListener('close',async()=>{if(dialog.returnValue!=='confirm')return;try{await linkRequests(db,id,$('request-link-second').value,currentUser);await readRequests();}catch(error){message(errText(error),true);}},{once:true});
}
$('approval-sort').onchange=renderInbox;$('approval-search').oninput=renderInbox;$('approval-refresh').onclick=()=>refreshManagement();
function renderManagement(){
  if(!managementView||!currentUser)return;
  if(requestedSection==='requests'&&canCancelAll){$('management-panel').hidden=true;renderInbox();return;}
  $('approval-inbox-panel').hidden=true;
  $('management-panel').hidden=false;$('management-scope-field').hidden=!canCancelAll;
  const everyone=canCancelAll&&$('management-owner').value==='everyone';
  $('unified-heading').textContent=bt(everyone?'Të gjitha rezervimet':'Rezervimet e mia');
  $('management-scope').textContent=bt(everyone?'Shfaqen kërkesat dhe rezervimet e të gjithë përdoruesve.':'Shfaqen vetëm kërkesat, njoftimet dhe rezervimet tuaja.');
  const baseRows=[...reservationCards,...cancelledHistoryRows];
  const byId=new Map(baseRows.map(row=>[row.id,row]));
  for(const row of baseRows){row.card.querySelector('.management-extra')?.remove();row.extra=document.createElement('div');row.extra.className='management-extra';
    const timeline=document.createElement('p');timeline.className='management-timeline';timeline.textContent=bt(row.kind==='cancelled'?'Anuluar':'E konfirmuar')+' · '+decisionTimestamp(row.kind==='cancelled'?row.event.occurredAt:row.data.createdAt)+(row.data.updatedAt?' · '+bt('Ndryshuar')+': '+decisionTimestamp(row.data.updatedAt):'');row.extra.append(timeline);row.card.append(row.extra);row.pending=false;}
  const rows=[...baseRows];
  for(const row of requestCards){
    const original=row.kind==='edit'?byId.get(row.data.reservationId):null;
    if(original){const wrapper=document.createElement(row.data.withdrawnAt?'details':'div');wrapper.className=row.data.withdrawnAt?'management-history':'pending-change';
      if(row.data.withdrawnAt){const summary=document.createElement('summary');summary.textContent=bt('Kërkesë e tërhequr për ndryshim');wrapper.append(summary);}wrapper.append(row.card);original.extra.append(wrapper);if(!row.data.withdrawnAt)original.pending=true;}
    else rows.push(row);
  }
  for(const row of decisionCards){
    const original=byId.get(row.decision.reservationId||row.id);
    if(original){const history=document.createElement('details'),summary=document.createElement('summary');summary.textContent=bt('Vendimi për kërkesën');history.append(summary,row.card);original.extra.append(history);}
    else rows.push(row);
  }
  const filter=$('management-status').value,words=normalizeSearch($('management-search').value.trim()).split(/\s+/).filter(Boolean),today=todayDate();
  const matches=rows.filter(row=>{
    if(!everyone&&row.data.ownerUid!==currentUser.uid)return false;
    const pending=row.pending||(['request','edit'].includes(row.kind)&&!row.data.withdrawnAt);
    const active=row.kind==='reservation'||pending;
    const futureChange=requestCards.some(request=>request.data.reservationId===row.id&&!request.data.withdrawnAt&&request.data.date>=today);
    if(filter==='cancelled'&&row.kind!=='cancelled'||filter==='pending'&&!pending||filter==='upcoming'&&(!active||row.data.date<today&&!futureChange)||filter==='past'&&row.data.date>=today)return false;
    const related=[row.data,...requestCards.filter(request=>request.data.reservationId===row.id).map(request=>request.data),
      ...decisionCards.filter(decision=>(decision.decision.reservationId||decision.id)===row.id).map(decision=>decision.data)];
    const terms=[row.id,requestReference(row.id),reservationReference(row.id),...related.flatMap(data=>[data.title,data.titleEn,data.date,displayDate(data.date),data.creatorName,rooms.find(room=>room.id===data.roomId)?.name,
      ...(data.groupIds||[]).map(id=>catalog.groups[id]),...(data.teacherIds||[]).map(id=>catalog.teachers[id]),data.eventType])].join(' ');
    return words.every(word=>normalizeSearch(terms).includes(word));
  }).sort((a,b)=>filter==='past'?b.data.date.localeCompare(a.data.date):a.data.date.localeCompare(b.data.date));
  const results=$('management-results');results.replaceChildren();
  for(const row of matches){
    row.card.hidden=false;
    row.card.querySelector(':scope > .management-email')?.remove();row.card.querySelector(':scope > .booking-history')?.remove();row.card.querySelector(':scope > .booking-reference')?.remove();
    const ref=document.createElement('p');ref.className='booking-reference';ref.textContent=['reservation','cancelled'].includes(row.kind)?reservationReference(row.id):requestReference(row.id);row.card.prepend(ref);
    const notices=reservationNotices(managementNotices,row.id);
    const details=document.createElement('details');details.className='management-email';const summary=document.createElement('summary');summary.textContent=bt('Statusi i njoftimeve me email');details.append(summary);
    if(!notices.length){const note=document.createElement('p');note.textContent=bt(managementEmailLoaded?'Nuk ka njoftime të regjistruara për këtë rezervim.':'Statusi i njoftimeve ende nuk është ngarkuar.');details.append(note);}
    for(const notice of notices){if(isTeacherNotice(notice)){details.open=true;details.append(teacherDeliveryView(notice));}else{const note=document.createElement('p');note.textContent=bt(notice.kind)+': '+bt(deliveryLabel(notice.status));details.append(note);}}
    row.card.append(details,bookingHistory(row));results.append(row.card);
  }
  $('management-feedback').textContent=(matches.length?bt('{count} rezervime ose kërkesa',{count:matches.length}):bt('Nuk ka rezervime ose kërkesa që përputhen me filtrat.'))+(filter==='cancelled'&&cancelledHistoryTruncated?' '+bt('Shfaqen deri në 100 anulime të regjistruara.'): '');
}
async function refreshManagement(){
  activityHistoryCache.clear();cancelledHistoryScope=null;$('refresh-management').disabled=true;
  try{await Promise.all([readMyBookings(),readRequests(),readEmailDelivery()]);if($('management-status').value==='cancelled')await readCancelledHistory();}
  catch(error){message(errText(error),true);}
  finally{$('refresh-management').disabled=false;}
}
async function readCancelledHistory(){
 const user=currentUser,everyone=canCancelAll&&$('management-owner').value==='everyone',scope=user.uid+':'+everyone;
 if(cancelledHistoryScope===scope)return renderManagement();
 $('management-feedback').textContent=bt('Duke ngarkuar…');
 const {loadCancelledHistory}=await import('./activity-history-store.js');const result=await loadCancelledHistory(db,user,everyone);
 if(currentUser?.uid!==user.uid||everyone!==(canCancelAll&&$('management-owner').value==='everyone'))return;
 cancelledHistoryScope=scope;cancelledHistoryTruncated=result.truncated;
 cancelledHistoryRows=result.events.map(event=>{
  const data=event.booking||{title:event.title,date:event.activityDate,ownerUid:event.ownerUid,periodIds:[],teacherIds:[],groupIds:[],roomId:''};
  const card=document.createElement('div');card.className='request-card';card.dataset.cancelledId=event.entityId;
  const heading=document.createElement('h3');heading.textContent=localizedText(data).title;
  const info=document.createElement('p');info.textContent=[displayDate(data.date),data.periodIds?.length?reservationTime(data.periodIds,periods):'',data.roomId?historyField('roomId',data):''].filter(Boolean).join(' · ');
  card.append(statusBadge('cancelled'),heading,info);return {id:event.entityId,kind:'cancelled',data,card,event};
 });renderManagement();
}
for(const id of ['management-status','management-owner'])$(id).onchange=()=>{
 if($('management-status').value==='cancelled')readCancelledHistory().catch(error=>message(errText(error),true));
 else renderManagement();
};
$('management-search').oninput=renderManagement;$('refresh-management').onclick=refreshManagement;
function normalizeSearch(value){return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
let archiveBeforeSearch=null;
function filterReservations(){
 const words=normalizeSearch($('reservation-search').value.trim()).split(/\s+/).filter(Boolean);
 const counts=[];
 for(const [index,id] of ['my-reservations','past-reservations'].entries()){
  const wrapper=$(id);wrapper.querySelector('.reservation-empty')?.remove();
  const rows=[...wrapper.querySelectorAll('.slot')];
  for(const row of rows)row.hidden=!words.every(word=>row.dataset.search.includes(word));
  const count=rows.filter(row=>!row.hidden).length;counts.push(count);
  if(!count){const empty=document.createElement('p');empty.className='reservation-empty';empty.textContent=words.length?bt('Nuk ka rezervime që përputhen me kërkimin.'):index?bt('Nuk ka rezervime të kaluara.'):bt('Nuk ka rezervime për sot ose për ditët në vijim.');wrapper.append(empty);}
 }
 $('past-reservations-summary').textContent=bt("Rezervimet e kaluara ({v0})",{v0:counts[1]});
 $('reservation-search-results').textContent=words.length?bt("{v0} rezervime të ardhshme · {v1} rezervime të kaluara",{v0:counts[0],v1:counts[1]}) : '';
 const archive=$('past-reservations-section');
 if(words.length){if(archiveBeforeSearch===null)archiveBeforeSearch=archive.open;archive.open=true;}
 else if(archiveBeforeSearch!==null){archive.open=archiveBeforeSearch;archiveBeforeSearch=null;}
}
function bookingMessage(text, isError = false) {
  message(text, isError);
  const feedback = $('booking-message');
  feedback.textContent = bt(text);
  feedback.className = isError ? 'error' : 'ok';
  feedback.scrollIntoView({block:'nearest'});
}
function renderReceipt(){
 if(!lastReceipt)return;
 const {id,data,requestOnly}=lastReceipt,receipt=$('booking-receipt');receipt.replaceChildren(statusBadge(requestOnly?'pending':'confirmed'));const ref=document.createElement('p');ref.className='booking-reference';ref.textContent=requestOnly?requestReference(id):reservationReference(id);receipt.append(ref);
 const summary=document.createElement('p');summary.style.whiteSpace='pre-wrap';summary.textContent=requestDetails(data);receipt.append(summary);
 const next=document.createElement('p');next.textContent=bt(requestOnly&&lastReceipt.editRequest?'Kërkesa për ndryshim u dërgua për miratim. Rezervimi ekzistues mbetet në fuqi.':requestOnly&&requiresApproval?'Kërkesa shfaqet në orar vetëm pas miratimit nga një përdorues me autorizim.':requestOnly?'Kërkesa do të shqyrtohet nga një përdorues me autorizim. Salla ende nuk është rezervuar. Për vendimin do të njoftoheni me email; dërgimi mund të vonohet.':'Rezervimi shfaqet në orarin zyrtar. Mund ta redaktoni ose anuloni te “Rezervimet e mia”.');receipt.append(next);
 if(!requestOnly)receipt.append(bookingCalendar(id,data));receipt.hidden=false;
}
async function createReservation(event) {
  $('booking-receipt').hidden=true;
  event.preventDefault();
  $('booking-message').textContent = '';
  if (!currentUser || $('reservation-dialog').open) return;
  if(restrictedMakeupRoom({roomId:$('room').value,eventType:$('event-type').value},canCancelAll))return bookingMessage(bt(MAKEUP_ROOM_NOTICE),true);
  if($('booking-submit').disabled)return;
  const edit=editing;
  let studentEmails;
  try { studentEmails=parseStudentEmails($('student-emails').value); } catch(e) { return bookingMessage(e.message,true); }
  const date = $('date').value;
  const roomId = $('room').value;
  const replacement=isReplacement($('event-type').value);
  if(replacement){try{await ensureCourses();}catch(error){return bookingMessage(errText(error),true);}}
  const course=replacement?coursesForGroups(courses,selectedGroups()).find(course=>course.title===$('replacement-course').value):null;
  const title = replacement ? course?.title||'' : $('title').value.trim();
  const titleEn = replacement ? '' : $('title-en').value.trim();
  if(titleEn.length>120)return bookingMessage(bt('Titulli në anglisht mund të ketë deri në 120 karaktere.'),true);
  let periodIds;
  try { periodIds = selectedPeriodIds(); } catch(e) { return bookingMessage(errText(e),true); }
  if (!replacement && !title) return bookingMessage(bt('Shkruani titullin e aktivitetit.'), true);
  if(requiresPrivateVisibility($('event-type').value) && $('visibility').value==='public')return bookingMessage(bt(isExam($('event-type').value)?'Provimet nuk përfshihen në emailin javor.':'Zëvendësimi i mësimit dhe kolokiumi nuk përfshihen në emailin javor.'),true);
  if (isExam($('event-type').value) ? !examDate(date) : (date < settings.startDate || date > settings.endDate)) return bookingMessage(bt(isExam($('event-type').value)?'Provimet rezervohen nga 15 janari deri më 15 shkurt 2027.':'Data është jashtë semestrit të konfiguruar.'),true);
  if (!settings.bookingOpen) return bookingMessage(bt('Rezervimet janë pezulluar gjatë përditësimit të orarit.'),true);
  const onlineUrl = $('mode').value === 'online' ? $('online-url').value.trim() : '';
  if ($('mode').value === 'online' && (onlineUrl || !isExam($('event-type').value))) {
    try { if (!/^https?:$/.test(new URL(onlineUrl).protocol) || onlineUrl.length > 2000) throw Error(); }
    catch { return bookingMessage(bt('Vendosni një link të vlefshëm që fillon me https:// ose http://.'), true); }
  }
  const location=roomId==='' && $('mode').value==='physical' ? $('location').value.trim() : '';
  if(location.length>300)return bookingMessage(bt('Lokacioni mund të ketë deri në 300 karaktere.'),true);
  const description = $('visibility').value === 'public' ? $('description').value.trim() : '';
  const descriptionError = $('visibility').value === 'public' ? publicDescriptionError(title, description) : '';
  if (descriptionError) return bookingMessage(bt(descriptionError), true);
  const descriptionEn = $('visibility').value === 'public' ? $('description-en').value.trim() : '';
  const englishError = descriptionEn ? publicDescriptionError(titleEn||title,descriptionEn) : '';
  if(englishError){$('english-fields').open=true;$('description-en').focus();return bookingMessage(bt('Përshkrimi në anglisht')+': '+bt(englishError),true);}
  const checked = id => [...$(id).querySelectorAll('input:checked')].map(input => input.value);
  const data = {title, titleEn, date, roomId, periodIds, description, descriptionEn, location, studentEmails, groupIds:checked('groups'), teacherIds:checked('teachers'),
    eventType:$('event-type').value, isPublic:$('visibility').value === 'public', mode:$('mode').value, onlineUrl,
    creatorName:edit?.data.creatorName || currentUser.displayName || 'Mësimdhënës'};
  const examValidation=examError(data);if(examValidation)return bookingMessage(bt(examValidation),true);
  if(data.eventType==='Zëvendësim i mësimit') {
    const missing=[];
    if(!data.groupIds.length)missing.push(bt('Për zëvendësim të mësimit, zgjidhni të paktën një grup të studentëve.'));
    if(!data.teacherIds.length)missing.push(bt('Për zëvendësim të mësimit, zgjidhni të paktën një mësimdhënës.'));
    if(!course)missing.push(bt('Zgjidhni lëndën nga lista.'));
    const originalDate=$('replacement-date').value;
    if(!validReplacementDate(originalDate)||originalDate<settings.startDate||originalDate>settings.endDate)missing.push(bt('Zgjidhni datën e mësimit që zëvendësohet brenda semestrit.'));
    if(!Object.hasOwn(LESSON_TYPES,$('replacement-lesson-type').value))missing.push(bt('Zgjidhni llojin e mësimit: ligjëratë ose ushtrime.'));
    if(!Object.hasOwn(COURSE_TYPES,$('replacement-course-type').value))missing.push(bt('Zgjidhni statusin e lëndës: obligative ose zgjedhore.'));
    if(missing.length)return bookingMessage(missing.join('\n'),true);
  }
  if(replacement){data.courseSource=course.source;data.replacementDate=$('replacement-date').value;data.lessonType=$('replacement-lesson-type').value;data.courseType=$('replacement-course-type').value;}
  if(edit && Object.entries(data).every(([key,value])=>JSON.stringify(value)===JSON.stringify(edit.data[key] ?? (Array.isArray(value)?[]:typeof value==='boolean'?false:'')))) {
    return bookingMessage(bt('Nuk keni bërë ndryshime.'));
  }
  if(movingClass){const reason=$('class-move-reason').value.trim();if(!reason||reason.length>500)return bookingMessage(bt('Jepni arsyen e zhvendosjes (deri në 500 karaktere).'),true);data.classMove={classId:movingClass.classId,originalDate:movingClass.originalDate,original:classMoveOriginal(movingClass.lesson,movingClass.originalDate),reason};}
  const requestOnly=bookingNeedsApproval(data);
  const ownerUid=currentUser.uid;
  const reservationRef = doc(collection(db,'reservations'));
  const publicRef = doc(db,'publicBookings',reservationRef.id);
  const occupancyRef = doc(db,'eventDays',date);
  let confirmed=false,savedId=edit?.id||reservationRef.id,moveResult=null;
  try {
    $('booking-submit').dataset.saving='true';
    $('booking-submit').disabled = true;
    const checked=await readAvailability({force:true});
    if(!checked||data.date!==$('date').value)throw new BookingError('Përzgjedhja ndryshoi. Kontrolloni të dhënat dhe provoni përsëri.');
    if(!checked.day.bookingAllowed)throw new BookingError('Rezervimet janë të mbyllura për këtë datë.');
    const model=availabilityModel({...checked,editing:edit,moving:movingClass,booking:{...data,ownerUid:edit?.data.ownerUid||ownerUid}});
    const advisoryConflict=conflictMessage(occupancyBooking(data,checked.occupancy),Object.fromEntries([...model.busy].map(key=>[key,'busy'])),[]);
    if(advisoryConflict)throw new BookingError(advisoryConflict);
    if(!await confirmReservation({...data,studentEmails}))return;
    confirmed=true;
    if(currentUser?.uid!==ownerUid)throw new BookingError(bt('Llogaria ndryshoi. Provoni përsëri.'));
    if(movingClass){moveResult=await submitClassMove(db,data,currentUser);savedId=moveResult.id;}else if(edit&&requestOnly){
      savedId=await submitReservationEditRequest(db,edit.id,edit.revision,data,currentUser);
    }else if(edit) {
      await updateReservation(db,edit.id,edit.revision,data,currentUser);
    } else if(requestOnly) {
      savedId=await submitReservationRequest(db,data,currentUser,studentEmails);
    } else await runTransaction(db, async tx => {
      // Read all relevant documents first; writes must follow all transaction reads.
      // Reading settings also makes a concurrent administrative import fail/retry safely.
      const settingsRef = doc(db,'settings','control');
      const dayRef = doc(db,'calendarDays',date);
      const settingsSnap = await tx.get(settingsRef);
      const daySnap = await tx.get(dayRef);
      if (!settingsSnap.exists() || !settingsSnap.data().bookingOpen || settingsSnap.data().slotStorage !== 'resources-v2') throw new BookingError(bt('Rezervimet janë pezulluar.'));
      if (!daySnap.exists() || !daySnap.data().bookingAllowed) throw new BookingError(bt('Rezervimet janë të mbyllura për këtë datë.'));
      const day = daySnap.data();
      const weeklyRef = doc(db,'weeklyResources',String(day.weekday));
      const occupancy = await tx.get(occupancyRef);
      const weeklySnap = day.fetActive ? await tx.get(weeklyRef) : null;
      const conflict = occupancyConflict({...data,ownerUid},occupancy.data()||{},weeklySnap?.exists()?weeklySnap.data().busyKeys:[],day.releasedKeys||[]);
      if (conflict) throw new BookingError(conflict);
      const booking={...data,ownerUid,createdAt:serverTimestamp()};
      tx.set(reservationRef, booking);
      notifyTeachers(tx,db,reservationRef.id,booking,ownerUid,'created');
      recordActivity(tx,db,'created',reservationRef.id,booking,currentUser,{method:'direct'});
      const {studentEmails:privateEmails,ownerUid:privateOwner,...publicData}=booking;
      tx.set(publicRef, publicData);
      if(studentEmails.length)tx.set(doc(db,'studentNotifications',reservationRef.id),{booking,recipients:studentEmails,kind:'students',status:'pending',createdAt:serverTimestamp()});
      if(slotKeys(data).length)tx.set(occupancyRef,changeOccupancy(occupancy.data()||{},reservationRef.id,null,booking));
    });
    clearFormDraft();$('copy-notice').hidden=true;
    $('student-emails').value = '';
    $('title').value = '';
    $('replacement-course').value='';$('replacement-date').value='';
    $('replacement-lesson-type').value='';$('replacement-course-type').value='';
    $('title-en').value='';$('description-en').value='';$('english-fields').open=false;$('description-en').oninput();
    $('location').value = '';
    $('description').value = '';
    $('description').oninput();
    if(edit)stopEditing();
    bookingMessage(edit&&requestOnly?bt('Kërkesa për ndryshim u dërgua për miratim. Rezervimi ekzistues mbetet në fuqi.'):edit ? (edit.data.ownerUid===ownerUid?bt('Rezervimi u ndryshua me sukses.'):bt('Rezervimi u ndryshua. Njoftimi me email është në pritje të dërgimit.')) : requestOnly?bt('Kërkesa u dërgua për miratim. Salla ende nuk është rezervuar.'):bt('Rezervimi u krijua me sukses.'));
    if(moveResult){clearClassMove();history.replaceState(null,'',location.pathname+'?section=booking');bookingMessage(bt(moveResult.requestOnly?'Kërkesa për zhvendosje u dërgua. Mësimi origjinal mbetet në fuqi deri në miratim.':'Mësimi u zhvendos. Rezervimi zëvendësues u konfirmua.'));}
    lastReceipt={id:savedId,data:{...data,creatorName:currentUser.displayName||''},requestOnly:moveResult?.requestOnly??requestOnly,editRequest:Boolean(edit&&requestOnly)};
    renderReceipt();$('booking-receipt').focus();
    await Promise.all([readAvailability({force:true}),readMyBookings(),readRequests()]);
  } catch (e) {
    bookingMessage(errText(e),true);
    if(e.code==='aborted'||e instanceof BookingError&&e.message.includes('nuk është i lirë')){
      lastConflictMessage=errText(e);
      if(confirmed)try{await readAvailability({force:true});}catch{}
    }
  }
  finally { delete $('booking-submit').dataset.saving;updateRequestHint(); }
}
async function cancelReservation(id, reason = '') {
  const reservationRef = doc(db,'reservations',id);
  await runTransaction(db, async tx => {
    const existing = await tx.get(reservationRef);
    if (!existing.exists()) throw new BookingError(bt('Rezervimi nuk ekziston më.'));
    const booking = existing.data();
    const students=await tx.get(doc(db,'studentNotifications',id));
    if (!canCancelAll && booking.ownerUid !== currentUser.uid) throw new BookingError(bt('Ky rezervim nuk ju përket juve.'));
    const otherOwner = booking.ownerUid !== currentUser.uid;
    if (otherOwner && (!reason.trim() || reason.length > 2000)) throw new BookingError(bt('Shkruani arsyen e anulimit (deri në 2000 karaktere).'));
    const occupancyRef = doc(db,'eventDays',booking.date);
    const occupancy = await tx.get(occupancyRef);
    const teachingUsage=booking.eventType==='Mësim'?await tx.get(doc(db,'teachingUsage',booking.semesterId+'__'+booking.teachingActivityId)):null;
    if(teachingUsage)tx.set(doc(db,'teachingUsage',booking.semesterId+'__'+booking.teachingActivityId),changeTeachingUsage(teachingUsage.data(),id,booking,null));
    if(slotKeys(booking).length)tx.set(occupancyRef,changeOccupancy(occupancy.data()||{},id,booking,null));
    if (otherOwner) tx.set(doc(db,'cancellationNotifications',id), {booking,reason:reason.trim(),cancelledBy:currentUser.uid,cancellerName:currentUser.displayName||'Mësimdhënës',createdAt:serverTimestamp(),status:'pending'});
    notifyTeachers(tx,db,id,booking,currentUser.uid,'cancelled',reason.trim(),currentUser.displayName);
    const recipients=booking.studentEmails??students.data()?.recipients??[];
    if(recipients.length)tx.set(doc(db,'studentChangeNotifications',`${id}__cancel`),{reservationId:id,booking,recipients,kind:'students',eventAction:'cancelled',reason:reason.trim(),status:'pending',createdAt:serverTimestamp()});
    tx.delete(reservationRef);
    tx.delete(doc(db,'publicBookings',id));
    recordActivity(tx,db,'cancelled',id,booking,currentUser);
  });
}
function openLinkedSection(){
 if(managementView){const ref=new URLSearchParams(location.search).get('reference');if(referenceId(ref))$('management-search').value=ref;const target=new URLSearchParams(location.search).get('request');if(target)$('approval-search').value=target;$('management-status').value=requestedSection==='requests'?'pending':'upcoming';return;}

 const params=new URLSearchParams(location.search);
 const target=params.get('section')==='requests'?'requests-section':params.get('section')==='booking'||['date','room','start','end'].some(key=>params.has(key))?'booking-section':null;
 if(!target)return;
 for(const details of document.querySelectorAll('details'))details.open=false;
 $(target).open=true;
 $(target).scrollIntoView({block:'start'});
}
function applyBookingLink() {
  const params=new URLSearchParams(location.search);
  if(!['date','room','start','end'].some(key=>params.has(key)))return;
  const date=params.get('date'),room=rooms.find(r=>r.name===params.get('room'));
  const from=periods.findIndex(p=>p.start===params.get('start'));
  const through=periods.findIndex(p=>p.end===params.get('end'));
  const parsedDate=new Date(`${date}T12:00:00Z`);
  if(!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10)!==date || date<settings.startDate || date>settings.endDate || !room || from<0 || through<from){
    bookingMessage(bt('Përzgjedhja nga lidhja nuk është e vlefshme për orarin aktual. Përzgjidhni datën, sallën dhe orët para rezervimit.'),true);
    return;
  }
  $('date').value=date;$('room').value=room.id;
  $('from').value=periods[from].id;$('through').value=periods[through].id;
  $('selection-hint').textContent=bt('Data, salla dhe orët u përzgjodhën nga kërkimi i sallave të lira. Mund t’i ndryshoni para rezervimit.');
  try{selectedPeriodIds();}catch(e){bookingMessage(errText(e),true);}
}
async function loadApp() {
  const user=currentUser,generation=authenticationGeneration;
  const userSnap = await getDoc(doc(db,'users',user.uid));
  if(generation!==authenticationGeneration)return;
  if (!userSnap.exists() || !hasStaffAccess(userSnap.data())) {
    $('app').hidden = true;
    emailViewGeneration++;$('email-delivery-list').replaceChildren();$('email-delivery-feedback').textContent='';$('email-delivery-section').open=false;
    setStaffAccess('denied');
    return;
  }
  departmentProfile=userSnap.data();
  canCancelAll = userSnap.data().canCancelAll === true;
  ownTeacherIds=userSnap.data().teacherIds||[];
  document.querySelector('[data-approval-inbox]').hidden=!canCancelAll;
  if(requestedSection==='requests'){document.querySelector('header h1').textContent=bt(canCancelAll?'Kërkesat për miratim':'Kërkesat e mia');document.title=document.querySelector('header h1').textContent+' | '+bt('Universiteti i Prishtinës');}
  requiresApproval = userSnap.data().requiresApproval === true;
  if(userSnap.data().bookingName)currentUser={uid:user.uid,email:user.email,displayName:userSnap.data().bookingName};
  setStaffAccess('authorized');
  if(reportsView){
    $('booking-help').closest('section').hidden=true;
    if(!canCancelAll){message(bt('Raportet janë të disponueshme vetëm për përdoruesit me autorizim të lartë.'),true);return;}
    message('');
    const {createReportsDashboard}=await import('./reports-dashboard.js');
    if(generation!==authenticationGeneration)return;
    $('reports').hidden=false;
    reportsController=createReportsDashboard(db,user);
    await reportsController.load();
    return;
  }
  const settingsSnap=await getDoc(doc(db,'settings','control'));
  if (!settingsSnap.exists()) throw new BookingError(bt('Administratori duhet të importojë fillimisht orarin.'));
  settings = settingsSnap.data();
  if(generation!==authenticationGeneration)return;
  if(classesView){
    $('class-cancellations').hidden=false;
    const {createClassCancellationPage}=await import('./class-cancellation-page.js');
    if(generation!==authenticationGeneration)return;
    classesController=createClassCancellationPage(db,user,userSnap.data(),settings,bt,getLanguage);
    await classesController.load();return;
  }
  if(!settings.bookingOpen){
    $('app').hidden=true;
    message(bt('Rezervimet janë pezulluar përkohësisht gjatë kontrollit të shërbimit. Orari publik dhe rezervimet ekzistuese mbeten të dukshme në orar.'));
    return;
  }
  const [roomSnap,periodSnap,catalogSnap]=await Promise.all([
    getDocs(collection(db,'rooms')),getDocs(collection(db,'periods')),getDoc(doc(db,'resourceCatalog','current'))
  ]);
  if(generation!==authenticationGeneration)return;
  if (settings.slotStorage !== 'resources-v2') throw new BookingError(bt('Rezervimet po përditësohen. Provoni përsëri së shpejti.'));
  rooms = roomSnap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.name.localeCompare(b.name));
  periods = periodSnap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.id.localeCompare(b.id));
  if (!catalogSnap.exists()) throw new BookingError(bt('Orari i grupeve dhe i mësimdhënësve nuk është konfiguruar.'));
  catalog = catalogSnap.data();
  catalog={...catalog,groups:{...catalog.groups,...EXAM_GROUPS}};
  if(!managementView&&new URLSearchParams(location.search).get('eventType')!=='Provim')await ensureCourses();
  if(generation!==authenticationGeneration)return;
  fillOptions($('room'),[{id:'',name:bt('Pa sallë')},...rooms],r=>r.id,r=>r.name);
  if (rooms.length) $('room').value = rooms[0].id;
  fillOptions($('event-type'),EVENT_TYPES,t=>t,t=>t);
  for (const kind of ['groups','teachers']) {
    $(kind).replaceChildren();
    for (const [id,name] of Object.entries(catalog[kind]).sort((a,b)=>a[1].localeCompare(b[1],'sq'))) {
      const label = document.createElement('label'), input = document.createElement('input');
      input.type = 'checkbox'; input.value = id;
      label.dataset.sourceName=name;label.dataset.kind=kind;
      label.append(input, safeText(kind==='groups'?displayGroup(name):name)); $(kind).appendChild(label);
    }
    filterChoices(kind);
  }
  updateParticipantRequirements();
  $('replacement-date').min=settings.startDate;$('replacement-date').max=settings.endDate;
  fillOptions($('from'),periods,p=>p.id,p=>p.start);
  fillOptions($('through'),periods,p=>p.id,p=>p.end);
  const localToday = todayDate();
  $('date').value = localToday >= settings.startDate && localToday <= settings.endDate ? localToday : settings.startDate;
  $('date').min = settings.startDate;
  $('date').max = settings.endDate;
  if(new URLSearchParams(location.search).get('eventType')==='Provim')$('event-type').value='Provim';
  updateParticipantRequirements();
  $('app').hidden = false;
  if(managementView){
   $('management-scope').hidden=false;
   $('management-scope').textContent=canCancelAll?bt('Shfaqen kërkesat dhe rezervimet e të gjithë përdoruesve.'):bt('Shfaqen vetëm kërkesat, njoftimet dhe rezervimet tuaja.');
  }

  message(managementView?bt('Keni hyrë me sukses. Këtu mund të menaxhoni rezervimet dhe njoftimet tuaja.'):requiresApproval?bt('Çdo rezervim dhe ndryshim nga kjo llogari kërkon miratim.'):settings.bookingOpen ? bt('Keni hyrë me sukses. Mund të rezervoni një sallë.') : bt('Rezervimet janë pezulluar përkohësisht gjatë përditësimit të orarit.'));
  openLinkedSection();
  applyBookingLink();
  await applyMakeupLink(userSnap.data());
  await applyClassMoveLink(userSnap.data());
  if(generation!==authenticationGeneration)return;
  draftReady=true;draftDirty=false;showSavedDraft();
  await Promise.all([readAvailability({force:true}), readMyBookings(), readRequests(),managementView?readEmailDelivery():Promise.resolve()]);
}
const selectedGroups=()=>[...$('groups').querySelectorAll('input:checked')].map(input=>input.value);
function updateCourseOptions(){
  const selected=$('replacement-course').value;
  const available=coursesForGroups(courses,selectedGroups());
  const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=bt('Zgjidhni lëndën');
  $('replacement-course').replaceChildren(placeholder);
  for(const course of available){const option=document.createElement('option');option.value=course.title;option.textContent=course.title;$('replacement-course').append(option);}
  $('replacement-course').value=available.some(course=>course.title===selected)?selected:'';
  $('replacement-course-hint').textContent=bt(!courses.length?'Nuk ka lëndë në orarin e importuar. Kontaktoni administratorin.':!available.length?'Nuk ka lëndë për grupet e përzgjedhura.':selectedGroups().length?'Lëndët janë filtruar sipas grupeve të përzgjedhura.':'Zgjidhni grupin e studentëve për të filtruar lëndët.');
}
function updateParticipantRequirements() {
  const exam=isExam($('event-type').value);
  const required=isReplacement($('event-type').value);
  if(settings){
    $('date').min=exam?EXAM_SESSION.startDate:settings.startDate;
    $('date').max=exam?EXAM_SESSION.endDate:settings.endDate;
    if((exam||$('date').value)&&($('date').value<$('date').min||$('date').value>$('date').max))$('date').value=$('date').min;
    dateCalendar.render();
  }
  const submission=$('mode').querySelector('[value=submission]');submission.hidden=submission.disabled=!exam;
  if(!exam&&$('mode').value==='submission')$('mode').value='physical';
  for(const input of $('groups').querySelectorAll('input')){
    const incompatible=exam!==Object.hasOwn(EXAM_GROUPS,input.value);
    input.disabled=Boolean(movingClass)||incompatible;
    if(incompatible)input.checked=false;
  }
  filterChoices('groups');
  updateExamRoom();
  const privateOnly=requiresPrivateVisibility($('event-type').value);
  $('visibility').querySelector('[value="public"]').disabled=privateOnly;
  if(privateOnly)$('visibility').value='private';
  $('visibility-restriction').hidden=!privateOnly;
  $('visibility-restriction').querySelector('small').textContent=bt(exam?'Provimet nuk përfshihen në emailin javor.':'Zëvendësimi i mësimit dhe kolokiumi nuk përfshihen në emailin javor.');
  $('visibility').onchange();
  $('replacement-fields').hidden=!required;
  for(const id of ['replacement-course','replacement-date','replacement-lesson-type','replacement-course-type']){
    $(id).required=required;$(id).disabled=!required;
  }
  $('title-field').hidden=$('english-fields').hidden=required;
  $('title').required=!required;$('title').disabled=$('title-en').disabled=required;
  updateCourseOptions();
  $('groups-hint').textContent=bt(exam?'Për provim, zgjidhni një ose më shumë grupe. Çdo grup mund të ketë vetëm një provim në ditë.':required?'Për zëvendësim të mësimit, zgjidhni të paktën një grup të studentëve.':'Mund të zgjidhni një ose më shumë grupe. Pa përzgjedhje: pa grup të studentëve.');
  $('teachers-hint').textContent=bt(required?'Për zëvendësim të mësimit, zgjidhni të paktën një mësimdhënës.':'Mund të zgjidhni një ose më shumë mësimdhënës. Pa përzgjedhje: pa mësimdhënës.');
  updateRequestHint();
}
function filterChoices(kind) {
  const normalize = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('sq').trim();
  const search = normalize($(`${kind}-search`).value);
  const labels = [...$(kind).querySelectorAll('label')];
  for (const label of labels) label.hidden = kind==='groups'&&isExam($('event-type').value)!==Object.hasOwn(EXAM_GROUPS,label.querySelector('input').value) || !normalize(label.textContent).includes(search)&&!normalize(label.dataset.sourceName||'').includes(search);
  const matches = labels.filter(label=>!label.hidden).length;
  const selected = $(kind).querySelectorAll('input:checked').length;
  $(`${kind}-results`).textContent = bt("{v0} · {v1} të përzgjedhur",{v0:matches ? bt("{v0} rezultate",{v0:matches}) : bt('Nuk u gjet asnjë rezultat.'),v1:selected});
}
for (const kind of ['groups','teachers']) {
  $(`${kind}-search`).addEventListener('input',()=>filterChoices(kind));
  $(kind).addEventListener('change',()=>{filterChoices(kind);if(kind==='groups')updateCourseOptions();refreshSelectedAvailability();});
}
$('login').onclick = async () => { $('login').disabled=true;try { await signInWithPopup(auth, provider); } catch(e) {message(errText(e),true);} finally {$('login').disabled=staffAccessState==='checking';} };
$('logout').onclick = async () => { try { clearFormDraft();await signOut(auth); } catch(e) {message(errText(e),true);} };
$('switch-account').onclick=$('logout').onclick;
$('retry-access').onclick=async()=>{
  const generation=authenticationGeneration;
  setStaffAccess('checking');message('');
  try { await loadApp(); }
  catch(e){if(generation===authenticationGeneration){if(staffAccessState!=='authorized')setStaffAccess(e.code==='permission-denied'?'denied':'unavailable');message(errText(e),true);}}
};
$('date').onchange = () => readAvailability().catch(e => message(errText(e),true));
$('room').onchange = () => { updateLocationField();readAvailability().catch(e => message(errText(e),true)); };
$('booking-form').onsubmit = createReservation;
$('refresh-availability').onclick=()=>readAvailability({force:true}).catch(e=>message(errText(e),true));
for(const id of ['title','title-en','replacement-course'])$(id).addEventListener('input',renderBookingSummary);
$('event-type').onchange = async()=>{try{if(isReplacement($('event-type').value))await ensureCourses();updateParticipantRequirements();await readAvailability();}catch(error){message(errText(error),true);}};
$('stop-editing').onclick = ()=>{clearFormDraft();stopEditing();};
$('email-delivery-section').addEventListener('toggle',()=>{if($('email-delivery-section').open&&!managementEmailLoaded)readEmailDelivery();});
$('refresh-email-delivery').onclick=readEmailDelivery;
$('reservation-search').addEventListener('input',filterReservations);
$('refresh-requests').onclick=()=>readRequests().catch(e=>message(errText(e),true));
$('request-decision-form').onsubmit=event=>{
  event.preventDefault();
  if(event.submitter?.value!=='confirm')return $('request-decision-dialog').close('back');
  const reason=$('request-decision-reason').value.trim();
  if(!reason||reason.length>2000){$('request-decision-error').textContent=bt('Shkruani arsyen e vendimit (deri në 2000 karaktere).');return;}
  $('request-decision-dialog').close('confirm');
};
$('cancel-form').onsubmit = event => {
  event.preventDefault();
  if (event.submitter?.value !== 'cancel') { $('cancel-dialog').close('keep'); return; }
  const reason = $('cancel-reason').value.trim();
  if ($('cancel-reason').required && (!reason || reason.length > 2000)) {
    $('cancel-error').textContent = bt('Shkruani arsyen e anulimit (deri në 2000 karaktere).');
    $('cancel-reason').focus();
    return;
  }
  $('cancel-dialog').close('cancel');
};
$('visibility').onchange = () => {
  if(requiresPrivateVisibility($('event-type').value))$('visibility').value='private';
  $('description-en-field').hidden = $('email-notice').hidden = $('description-field').hidden = $('visibility').value !== 'public';
  $('description').required = $('visibility').value === 'public';
};
$('description').oninput = () => {
  const count = wordCount($('description').value);

  $('description-count').textContent = bt('{v0} / 100–500 fjalë',{v0:count});
  $('description-count').className = count < 100 || count > 500 ? 'error' : '';
};
$('description-en').oninput = () => {
 const count=wordCount($('description-en').value);
 $('description-en-count').textContent=count?bt('{v0} / 100–500 fjalë',{v0:count}):bt('Opsionale');
 $('description-en-count').className=count&&(count<100||count>500)?'error':'';
};
function updateLocationField(){ $('location-field').hidden=$('mode').value!=='physical'||$('room').value!==''; }
function updateExamRoom(){
  const exam=isExam($('event-type').value),physical=$('mode').value==='physical',none=$('room').querySelector('option[value=""]');
  $('room').disabled=exam&&!physical;
  if(none)none.disabled=Boolean(movingClass)||exam&&physical;
  if(exam&&!physical)$('room').value='';
  if(exam&&physical&&!$('room').value&&rooms.length)$('room').value=rooms[0].id;
  $('online-field').hidden=$('mode').value!=='online';
  updateLocationField();
}
$('mode').onchange = () => { updateExamRoom();updateRequestHint();refreshSelectedAvailability(); };
updateLocationField();
for (const id of ['from','through']) $(id).addEventListener('change', () => { if(movingClass&&id==='from'){const start=periods.findIndex(p=>p.id===$('from').value);$('through').value=periods[start+movingClass.lesson.periodIds.length-1]?.id||'';} $('selection-hint').textContent = '';refreshSelectedAvailability(); });
for(const id of ['requests-section','reservations-section'])$(id).hidden=true;
$('email-delivery-section').hidden=!managementView;
if(managementView){
 $('reservation-entry').hidden=true;
 $('management-heading').hidden=true;
 $('booking-help').closest('section').hidden=true;
 document.querySelector('header h1').textContent='Rezervimet e mia';
 document.title='Rezervimet e mia | Universiteti i Prishtinës';
 for(const link of document.querySelectorAll('.rail-links a'))link.removeAttribute('aria-current');
 document.querySelector('[data-my-reservations]').setAttribute('aria-current','page');
 if(requestedSection==='requests'){document.querySelector('header h1').textContent='Kërkesat për miratim';document.title='Kërkesat për miratim | Universiteti i Prishtinës';}
}
if(classesView){
 $('booking-help-panel').hidden=true;
 document.querySelector('header h1').textContent='Anulimi i mësimit';
 document.title='Anulimi i mësimit | Universiteti i Prishtinës';
 for(const link of document.querySelectorAll('.rail-links a'))link.removeAttribute('aria-current');
 document.querySelector('[data-class-cancellations]').setAttribute('aria-current','page');
}
if(reportsView){
 $('booking-help').closest('section').hidden=true;
 document.querySelector('header h1').textContent='Statistika dhe raporte';
 document.title='Statistika dhe raporte | Universiteti i Prishtinës';
 for(const link of document.querySelectorAll('.rail-links a'))link.removeAttribute('aria-current');
 $('reports-link').setAttribute('aria-current','page');
}
function refreshLanguage(){
 if(managementView){const heading=requestedSection==='requests'?(canCancelAll?'Kërkesat për miratim':'Kërkesat e mia'):'Rezervimet e mia';document.querySelector('header h1').textContent=bt(heading);document.title=bt(heading)+' | '+bt('Universiteti i Prishtinës');}
 auth.languageCode=getLanguage();provider.setCustomParameters({hl:getLanguage(),prompt:'select_account'});
 if(classesView){setStaffAccess(staffAccessState);$('reports-link').hidden=!canCancelAll;classesController?.render();return;}
 dateCalendar.render();
 setStaffAccess(staffAccessState);
 updateParticipantRequirements();
 for(const id of ['room','event-type'])for(const option of $(id).options)option.textContent=displayRoom(bt(option.dataset.sourceLabel||option.textContent));
 for(const kind of ['groups','teachers']){
  for(const label of $(kind).querySelectorAll('label'))if(label.dataset.sourceName)label.lastChild.textContent=kind==='groups'?displayGroup(label.dataset.sourceName):label.dataset.sourceName;
  filterChoices(kind);
 }
 for(const id of ['message','booking-message','selection-hint','cancel-question','cancel-error','request-decision-heading','request-decision-error','email-delivery-feedback','edit-notice','draft-status','copy-notice'])$(id).textContent=bt($(id).textContent);
 if(reportsView){reportsController?.render();return;}
 if(currentUser&&settings?.bookingOpen){
  $('booking-heading').textContent=bt(movingClass?'Zhvendosni mësimin':editing?'Redaktoni rezervimin':'Rezervoni një aktivitet');
  $('management-scope').textContent=bt(canCancelAll?'Shfaqen kërkesat dhe rezervimet e të gjithë përdoruesve.':'Shfaqen vetëm kërkesat, njoftimet dhe rezervimet tuaja.');
  updateRequestHint();
  Promise.all([readAvailability(),readMyBookings(),readRequests(),$('email-delivery-section').open?readEmailDelivery():Promise.resolve()]).catch(e=>message(errText(e),true));
 }
 $('description').oninput();$('description-en').oninput();
 showSavedDraft();renderManagement();renderEmailAlerts();
 if(!$('booking-receipt').hidden&&lastReceipt)renderReceipt();
 if($('cancel-dialog').open&&cancellationPreviewData)$('cancel-question').textContent=bt('Ta anuloni rezervimin "{v0}" më {v1}?',{v0:localizedText(cancellationPreviewData).title,v1:displayDate(cancellationPreviewData.date)});
 if($('reservation-dialog').open&&confirmationData)renderConfirmation(confirmationData);
 if($('request-decision-dialog').open&&decisionPreviewData)$('request-decision-summary').textContent=(decisionPreviewData.requestId?requestReference(decisionPreviewData.requestId)+'\n':'')+requestDetails(decisionPreviewData);
}
initLanguage(refreshLanguage);
onAuthStateChanged(auth,async user => {
  if(!user&&currentUser)clearFormDraft();
  reservationCards=[];requestCards=[];decisionCards=[];managementNotices=[];historyNotices=[];requestLinks=[];activityHistoryCache.clear();cancelledHistoryRows=[];cancelledHistoryScope=null;cancelledHistoryTruncated=false;managementEmailLoaded=false;emailCheckedAt=null;emailPage={};emailPublicEvents=[];$('email-load-older').hidden=true;$('approval-inbox-panel').hidden=true;$('approval-list').replaceChildren();$('email-delivery-alerts').hidden=true;$('email-alert-list').replaceChildren();
  $('management-results').replaceChildren();$('management-panel').hidden=true;$('management-owner').value='mine';
  draftReady=false;clearTimeout(draftTimer);draftDirty=false;
  $('saved-draft').hidden=true;$('draft-status').textContent='';$('copy-notice').hidden=true;
  authenticationGeneration++;courses=[];coursesReady=false;coursesPromise=null;
  availabilityGeneration++;availabilityState=null;availabilityErrorMessage='';lastConflictMessage='';
  reportsController?.dispose();reportsController=null;
  classesController?.dispose();classesController=null;$('class-cancellations').hidden=true;
  $('reports').hidden=true;$('reports-content').replaceChildren();$('reports-link').hidden=true;
  $('reports-feedback').textContent='';
  stopEditing();
  if($('withdraw-dialog').open)$('withdraw-dialog').close('back');
  if($('reservation-dialog').open)$('reservation-dialog').close('back');
  if($('request-decision-dialog').open)$('request-decision-dialog').close('back');
  if(currentUser?.uid!==user?.uid){
    for(const id of DRAFT_FIELDS)$(id).value='';$('visibility').value='private';$('mode').value='physical';$('notification-options').open=false;
    lastReceipt=null;confirmationData=null;decisionPreviewData=null;$('booking-receipt').hidden=true;}
  clearClassMove();currentUser = user;
  canCancelAll = false;departmentProfile=null;ownTeacherIds=[];
  requiresApproval = false;
  $('login').hidden = Boolean(user);
  $('logout').hidden = !user;
  $('identity').textContent = user?.email || '';
  $('app').hidden = true;
  message('');
  setStaffAccess(user?'checking':'signedout');
  emailViewGeneration++;$('email-delivery-list').replaceChildren();$('email-delivery-feedback').textContent='';$('email-delivery-section').open=false;
  const generation=authenticationGeneration;
  if (user) try { await loadApp(); } catch(e){if(generation===authenticationGeneration){if(staffAccessState!=='authorized')setStaffAccess(e.code==='permission-denied'?'denied':'unavailable');message(errText(e),true);}}
});
