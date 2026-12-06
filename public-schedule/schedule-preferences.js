const KEY='faculty-saved-schedules-v1';
const kinds=new Set(['subgroups','teachers','rooms']);
export function readSavedSchedules(storage){
 try{storage ??= globalThis.localStorage;const data=JSON.parse(storage.getItem(KEY));return Array.isArray(data)?data.filter(x=>x&&kinds.has(x.kind)&&typeof x.name==='string'&&x.name.length<=300).slice(0,30):[];}catch{return [];}
}
export function saveSchedules(items,storage){
 try{storage ??= globalThis.localStorage;storage.setItem(KEY,JSON.stringify(items.slice(0,30)));return true;}catch{return false;}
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
  if(item.kind==='rooms')return false;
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
