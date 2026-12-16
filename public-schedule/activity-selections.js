const clean=value=>String(value||'').normalize('NFC').replace(/\s+/g,' ').trim();
export const selectionId=item=>JSON.stringify([item.kind,item.name]);
const identity=(event,times)=>JSON.stringify(['class',event.d,times[event.s],times[event.e],clean(event.t),clean(event.a),clean(event.r),...(!clean(event.r)?[clean(event.p),clean(event.g)]:[])]);
const catalogs=new WeakMap();
function classCatalog(data){
 if(!catalogs.has(data)){
  const index=new Map();
  for(const kind of ['subgroups','teachers','rooms'])for(const entity of data[kind]||[])for(const event of entity.e){
   const key=identity(event,data.times),source={kind,name:entity.n};
   if(index.has(key))index.get(key).savedSources.push(source);else index.set(key,{...event,savedSources:[source]});
  }
  catalogs.set(data,index);
 }
 return catalogs.get(data);
}
export function activitySelection(event,times,data){
 const sources=[...(event.savedSources||[]),...(!event.booking&&data?classCatalog(data).get(identity(event,times))?.savedSources||[]:[])];
 const source=['subgroups','teachers','rooms'].map(kind=>sources.find(s=>s.kind===kind)).find(Boolean)||{kind:'reservations',name:'te-gjitha'};
 return {kind:'activities',name:event.booking?JSON.stringify(['booking',event.id]):identity(event,times),title:clean(event.t),booking:Boolean(event.booking),
  ...(event.booking?{id:event.id,date:event.date}:{}),source,
  lesson:{d:event.d,start:times[event.s],end:times[event.e],t:clean(event.t),a:clean(event.a),r:clean(event.r),p:clean(event.p),g:clean(event.g)}};
}
export function resolveSelectedClass(item,data){
 const exact=classCatalog(data).get(item.name);
 if(exact)return exact;
 // Follow a room/time edit only when its source schedule identifies one class.
 const source=data[item.source.kind]?.find(e=>e.n===item.source.name);
 const candidates=(source?.e||[]).filter(e=>clean(e.t)===item.lesson.t&&clean(e.a)===item.lesson.a);
 const sameSlot=candidates.filter(e=>e.d===item.lesson.d&&data.times[e.s]===item.lesson.start&&data.times[e.e]===item.lesson.end);
 const match=sameSlot.length===1?sameSlot[0]:candidates.length===1?candidates[0]:null;
 return match?{...match,savedSources:[item.source]}:null;
}
export function sameSelection(first,second,data){
 if(selectionId(first)===selectionId(second))return true;
 if(first.kind!=='activities'||second.kind!=='activities'||first.booking||second.booking)return false;
 const before=resolveSelectedClass(first,data),after=resolveSelectedClass(second,data);
 return Boolean(before&&after&&identity(before,data.times)===identity(after,data.times));
}
