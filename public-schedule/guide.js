import {getLanguage,initLanguage,t} from './i18n.js';
import {createStudentAccess} from './student-access.js';
const access=createStudentAccess({root:document.getElementById('studentAccess'),session:document.getElementById('studentSession'),t,onChange:()=>{if(access.authorized())openAnchor();}});

// Instructions are in the HTML; the shared university entrance gates the guide.
// Search, language and printing need no timetable or booking feed.
const nodes=[...document.querySelectorAll('[data-guide-en]')];
const original=new Map(nodes.map(node=>[node,node.textContent]));
const topics=[...document.querySelectorAll('.guide-topic')];
const groups=[...document.querySelectorAll('.guide-section')];
const search=document.getElementById('guide-search'),status=document.getElementById('guide-search-status');
const clean=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const index=new Map(topics.map(topic=>[topic,clean([topic.textContent,...topic.querySelectorAll('[data-guide-en]')].map(v=>typeof v==='string'?v:v.dataset.guideEn).join(' '))]));
let beforeSearch=null,beforePrint=null;
function filter(){
 const words=clean(search.value).trim().split(/\s+/).filter(Boolean);
 if(words.length&&!beforeSearch)beforeSearch=new Map(topics.map(topic=>[topic,topic.open]));
 for(const topic of topics){const visible=words.every(word=>index.get(topic).includes(word));topic.hidden=!visible;if(words.length&&visible)topic.open=true;else if(!words.length&&beforeSearch)topic.open=beforeSearch.get(topic);}
 if(!words.length)beforeSearch=null;
 for(const group of groups)group.hidden=![...group.querySelectorAll('.guide-topic')].some(topic=>!topic.hidden);
 const count=topics.filter(topic=>!topic.hidden).length;
 status.textContent=getLanguage()==='en'?(count?count+' guides.':'No matching guide. Try another word.'):(count?count+' udhëzime.':'Nuk u gjet udhëzim. Provoni një fjalë tjetër.');
}
function refresh(){
 const english=getLanguage()==='en';
 for(const node of nodes)node.textContent=english?node.dataset.guideEn:original.get(node);
 document.title=(english?'App guide':'Udhëzuesi i platformës')+' | '+t('Universiteti i Prishtinës');
 document.querySelector('meta[name=description]').content=english?'Step-by-step guidance for students and academic staff using the faculty timetable and room bookings.':'Udhëzime hap pas hapi për studentët dhe stafin akademik mbi orarin dhe rezervimin e sallave.';
 search.placeholder=english?'E.g. booking, cancellation, calendar':'P.sh. rezervim, anulim, kalendar';
 for(const link of document.querySelectorAll('.rail-links a')){link.title=link.textContent.trim();link.setAttribute('aria-label',link.textContent.trim());}
 access.render();filter();
}
function openAnchor(){
 let id;try{id=decodeURIComponent(location.hash.slice(1));}catch{return;}
 const target=document.getElementById(id);if(!target||!access.authorized())return;
 search.value='';filter();const topic=target.closest('.guide-topic');if(topic)topic.open=true;
 (topic?.querySelector('summary')||target.querySelector('h2')||target).focus({preventScroll:true});target.scrollIntoView({block:'start'});
}
search.addEventListener('input',filter);
search.addEventListener('keydown',event=>{if(event.key==='Escape'){search.value='';filter();}});
document.getElementById('guide-expand').onclick=()=>{for(const topic of topics)if(!topic.hidden)topic.open=true;};
document.getElementById('guide-collapse').onclick=()=>{for(const topic of topics)topic.open=false;};
document.getElementById('guide-print').onclick=()=>window.print();
window.addEventListener('hashchange',openAnchor);
window.addEventListener('beforeprint',()=>{if(beforePrint)return;beforePrint={topics:topics.map(topic=>({topic,open:topic.open,hidden:topic.hidden})),groups:groups.map(group=>({group,hidden:group.hidden}))};for(const topic of topics){topic.hidden=false;topic.open=true;}for(const group of groups)group.hidden=false;});
window.addEventListener('afterprint',()=>{if(!beforePrint)return;for(const state of beforePrint.topics){state.topic.open=state.open;state.topic.hidden=state.hidden;}for(const state of beforePrint.groups)state.group.hidden=state.hidden;beforePrint=null;});
initLanguage(refresh);refresh();openAnchor();
