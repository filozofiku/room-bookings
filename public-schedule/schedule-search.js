import {EXAM_GROUPS} from './exams.js';
import {allRegularActivities} from './personal-agenda.js';
export const normalizeSearch=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
export function buildScheduleSearch(data,label=value=>value){
 const resources=['subgroups','teachers','rooms'].flatMap(kind=>(data[kind]||[]).map(entity=>({kind,name:entity.n,title:kind==='teachers'?entity.n:label(entity.l),aliases:[entity.n,entity.l,label(entity.l),...(kind==='rooms'?[entity.n.replace(/^(Salla|Room)\s+/i,'')]:[])],target:{kind,name:entity.n}})));
 const courses=allRegularActivities(data).filter(e=>e.t&&e.t!=='Sallë e bllokuar / e padisponueshme').map(event=>({kind:'course',title:label(event.t),aliases:[event.t,label(event.t),event.p,event.g,event.r],event,target:event.savedSources[0]}));
 const exams=Object.entries(EXAM_GROUPS).map(([groupId,name])=>({kind:'exams',name,title:name,aliases:[name],target:{kind:'exams',name,groupId}}));
 return [...resources,...courses,...exams].map(row=>({...row,search:normalizeSearch(row.aliases.join(' '))}));
}
export function searchSchedules(index,query,{bookings=[],limit=24,kind=''}={}){
 const needle=normalizeSearch(query),words=needle.split(' ').filter(Boolean);if(!words.length&&!kind)return {total:0,rows:[]};
 const dynamic=bookings.map(event=>({kind:'activity',title:event.t,aliases:[event.canonicalTitle,event.t,event.titleEn,event.p,event.g,event.r],event,target:{kind:'reservations',name:'te-gjitha'}})).map(row=>({...row,search:normalizeSearch(row.aliases.join(' '))}));
 const result=[...index,...dynamic].filter(row=>(kind==='exams'?row.kind==='exams':row.kind!=='exams'&&(!kind||row.kind===kind))&&words.every(word=>row.search.includes(word))).map(row=>({...row,rank:row.aliases.some(v=>normalizeSearch(v)===needle)?0:normalizeSearch(row.title).startsWith(needle)?1:words.every(w=>normalizeSearch(row.title).includes(w))?2:3})).sort((a,b)=>a.rank-b.rank||(['course','activity'].includes(a.kind)?1:0)-(['course','activity'].includes(b.kind)?1:0)||a.title.localeCompare(b.title)||String(a.event?.d||'').localeCompare(String(b.event?.d||'')));
 return {total:result.length,rows:result.slice(0,limit)};
}
