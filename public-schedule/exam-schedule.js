import {EXAM_SESSION,EXAM_GROUPS,examRows,modeLabel} from './exams.js';
import {bookingRows,bookingText} from './booking-model.js';
import {formatDate} from './dates.js';

// The session feed exists only while its tab is open; no polling or hidden reads.
export function createExamSchedule({root,t,language,config,connect=connectExamSchedule}) {
  let active=false,stop=null,generation=0,rows=[],status='loading';
  const $=name=>root.querySelector(`[data-exam-${name}]`);
  const node=(tag,text)=>{const value=document.createElement(tag);value.textContent=text;return value;};
  const group=$('group'),mode=$('mode'),search=$('search'),results=$('results'),feedback=$('status');
  for(const [id,name] of Object.entries(EXAM_GROUPS).sort((a,b)=>a[1].localeCompare(b[1],'sq'))){const option=node('option',name);option.value=id;group.append(option);}
  $('book').href='https://filozofiku.github.io/room-bookings/?section=booking&eventType=Provim';
  function render(){
    results.replaceChildren();feedback.className=status==='error'?'error':'hint';
    if(status!=='ready'){feedback.textContent=t(status==='error'?'Orari i provimeve nuk u ngarkua. Provoni përsëri.':'Duke ngarkuar provimet…');return;}
    const filtered=examRows(rows,{group:group.value,mode:mode.value,search:search.value});
    feedback.textContent=t(filtered.length===1?'{count} provim':'{count} provime',{count:filtered.length});
    if(!filtered.length){results.append(node('p',t('Nuk ka provime që përputhen me përzgjedhjen.')));return;}
    let date='',list;
    for(const exam of filtered){
      if(exam.date!==date){date=exam.date;const section=node('section','');section.className='exam-date-section';section.append(node('h3',formatDate(date,language())));list=node('div','');list.className='exam-day';section.append(list);results.append(section);}
      const card=node('article','');card.className='exam-card';
      card.append(node('p',exam.slots[0].start+'–'+exam.slots.at(-1).end),node('h4',bookingText(exam,language()).title));
      const details=node('dl','');
      for(const [label,value] of [['Mënyra e zhvillimit',t(modeLabel(exam.mode))],['Salla',exam.room||t('Pa sallë')],['Grupet e studentëve',exam.groups.join(', ')],['Mësimdhënësit',exam.teachers.join(', ')]]){
        if(value)details.append(node('dt',t(label)),node('dd',value));
      }
      card.append(details);
      if(exam.onlineUrl&&/^https?:\/\//i.test(exam.onlineUrl)){const link=node('a',t('Linku i ngjarjes online'));link.href=exam.onlineUrl;link.target='_blank';link.rel='noopener noreferrer';card.append(link);}
      list.append(card);
    }
  }
  for(const input of [group,mode,search])input.addEventListener('input',render);
  async function open(){
    if(active){render();return;}
    active=true;status='loading';rows=[];render();const current=++generation;
    try{const unsubscribe=await connect(config,result=>{if(!active||generation!==current)return;status=result.status;rows=result.rows||[];render();});
      if(!active||generation!==current)unsubscribe();else stop=unsubscribe;
    }catch{if(active&&generation===current){status='error';render();}}
  }
  function close(){active=false;++generation;stop?.();stop=null;rows=[];results.replaceChildren();}
  $('retry').onclick=()=>{close();void open();};
  return {open,close,render};
}

export async function connectExamSchedule(config,report){
  const [{initializeApp,getApps,getApp},api]=await Promise.all([
    import('https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js')
  ]);
  const db=api.getFirestore(getApps().length?getApp():initializeApp(config));
  const [catalog,rooms,periods]=await Promise.all([api.getDoc(api.doc(db,'resourceCatalog','current')),api.getDocs(api.collection(db,'rooms')),api.getDocs(api.collection(db,'periods'))]);
  const docs=snap=>snap.docs.map(doc=>({id:doc.id,...doc.data()}));
  return api.onSnapshot(api.query(api.collection(db,'publicBookings'),api.where('date','>=',EXAM_SESSION.startDate),api.where('date','<=',EXAM_SESSION.endDate)),{includeMetadataChanges:true},snapshot=>{
    if(snapshot.metadata.fromCache){report({status:'loading'});return;}
    try{report({status:'ready',rows:bookingRows(docs(snapshot),docs(rooms),docs(periods),catalog.data()||{})});}
    catch{report({status:'error'});}
  },()=>report({status:'error'}));
}
