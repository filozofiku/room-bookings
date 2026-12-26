import {EXAM_GROUPS} from './exams.js';
import {resolveSelectedClass} from './activity-selections.js';
const KEY='faculty-saved-schedules-v1';
const kinds=new Set(['subgroups','teachers','rooms']);
export const MAX_SAVED_SCHEDULES=150;
const text=value=>typeof value==='string'&&value.length<=2500;
export function validSavedSelection(item){
 if(!item||!text(item.name))return false;
 if(item.kind==='exams')return Object.hasOwn(EXAM_GROUPS,item.groupId)&&item.name===EXAM_GROUPS[item.groupId];
 if(kinds.has(item.kind))return item.name.length<=300;
 return item.kind==='activities'&&text(item.title)&&typeof item.booking==='boolean'&&item.source&&[...kinds,'reservations'].includes(item.source.kind)&&text(item.source.name)&&
  item.lesson&&Number.isInteger(item.lesson.d)&&item.lesson.d>=0&&item.lesson.d<=6&&['start','end'].every(k=>/^\d{2}:\d{2}$/.test(item.lesson[k]))&&['t','a','r','p','g'].every(k=>text(item.lesson[k]))&&(!item.booking||text(item.id)&&/^\d{4}-\d{2}-\d{2}$/.test(item.date));
}
export function readSavedSchedules(storage){
 try{storage ??= globalThis.localStorage;const data=JSON.parse(storage.getItem(KEY));return Array.isArray(data)?data.filter(validSavedSelection).slice(0,MAX_SAVED_SCHEDULES):[];}catch{return [];}
}
export function saveSchedules(items,storage){
 try{storage ??= globalThis.localStorage;storage.setItem(KEY,JSON.stringify(items.filter(validSavedSelection).slice(0,MAX_SAVED_SCHEDULES)));return true;}catch{return false;}
}
export function preferredView(mobile,storage){
 try{storage ??= globalThis.localStorage;const view=storage.getItem('faculty-schedule-view');if(['week','list'].includes(view))return view;}catch{}
 return mobile?'list':'week';
}
export function rememberView(view,storage){try{storage ??= globalThis.localStorage;storage.setItem('faculty-schedule-view',view);}catch{}}
// Match full canonical names, including FET's automatic subgroup suffixes.
const clean=value=>String(value||'').replace(/\s+Automatic(?: Group)?(?: Automatic)? Subgroup$/i,'').trim();
export function isSavedActivity(event,saved,entities){
 return saved.some(item=>{
  if(item.kind==='activities'){
   if(item.booking)return event.booking&&item.id===event.id;
   if(event.booking||!entities)return false;
   const lesson=resolveSelectedClass(item,entities);
   return Boolean(lesson&&lesson.d===event.d&&lesson.s===event.s&&lesson.e===event.e&&lesson.t===event.t&&clean(lesson.r)===clean(event.r));
  }
  if(item.kind==='exams')return event.booking&&event.a==='Provim'&&event.groupIds?.includes(item.groupId);
  if(item.kind==='rooms')return clean(event.r)===clean(item.name);
  // The subgroup's own timetable includes shared whole-year classes even when
  // the room export lists only the parent student set.
  if(!event.booking&&entities){
   const schedule=entities[item.kind]?.find(entity=>entity.n===item.name);
   return Boolean(schedule?.e.some(lesson=>lesson.d===event.d&&lesson.s===event.s&&lesson.e===event.e&&lesson.t===event.t&&clean(lesson.r)===clean(event.r)));
  }
  return item.kind==='teachers'?String(event.p||'').split(/ · |\+/).some(name=>clean(name)===clean(item.name)):
    String(event.g||'').split(/, | · |\+/).some(name=>clean(name)===clean(item.name));
 });
}
