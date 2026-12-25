const ROOT='https://firestore.googleapis.com/v1/projects/filozofiku/databases/(default)/documents/';
export function scheduleRevision(){
 const response=UrlFetchApp.fetch(ROOT+'publicSchedule/current',{muteHttpExceptions:true});
 if(response.getResponseCode()!==200)throw Error('The public schedule version is unavailable. Please retry.');
 const value=JSON.parse(response.getContentText()).fields?.updatedAt?.timestampValue;
 if(!value||!Number.isFinite(Date.parse(value)))throw Error('Invalid public schedule version.');
 return value;
}
// CacheService is fast but may evict early. Keep one public snapshot per slot in
// Script Properties too, so eviction does not trigger a full database scan.
export function versionedSource(slot,version,load,{fresh=false,revision=version}={}){
 const prefix='public-source-v2:'+slot;let cache,properties;
 try{cache=CacheService.getScriptCache();}catch{}
 try{properties=PropertiesService.getScriptProperties();}catch{}
 const read=store=>{
  try{
   const get=key=>store===cache?store.get(key):store.getProperty(key);
   const meta=JSON.parse(get(prefix)||'null');if(meta?.version!==version)return null;
   let text='';for(let i=0;i<meta.parts;i++){const part=get(prefix+':'+meta.generation+':'+i);if(part==null)return null;text+=part;}
   return {value:JSON.parse(text)};
  }catch{return null;}
 };
 const put=(value,store)=>{
  if(!store)return;
  const text=JSON.stringify(value),points=Array.from(text);
  // Two durable slots together remain well below the 500 KB property-store cap.
  const bytes=points.reduce((n,c)=>n+(c.codePointAt(0)<128?1:c.codePointAt(0)<2048?2:c.length===2?4:3),0);
  if(bytes>180000)return;
  const generation=String(Date.now())+Math.random().toString(36).slice(2),parts=Math.ceil(points.length/1500),updates={};
  let old;try{old=JSON.parse((store===cache?store.get(prefix):store.getProperty(prefix))||'null');}catch{}
  for(let i=0;i<parts;i++)updates[prefix+':'+generation+':'+i]=points.slice(i*1500,(i+1)*1500).join('');
  try{
   if(store===cache){store.putAll(updates,21600);store.put(prefix,JSON.stringify({version,generation,parts}),21600);}
   else{store.setProperties(updates);store.setProperty(prefix,JSON.stringify({version,generation,parts}));}
   if(old?.generation!==generation)for(let i=0;i<(old?.parts||0);i++){const key=prefix+':'+old.generation+':'+i;if(store===cache)store.remove?.(key);else store.deleteProperty(key);}
  }catch{} // Cache failure never turns a valid source into an empty schedule.
 };
 const hit=()=>{const cached=read(cache);if(cached)return cached;const stored=read(properties);if(stored)put(stored.value,cache);return stored;};
 if(!fresh){const saved=hit();if(saved)return saved.value;}
 let lock;try{lock=LockService.getScriptLock();}catch{}
 if(lock&&!lock.tryLock(5000))throw Error('Calendar data is being refreshed. Please retry.');
 try{
  if(!fresh){const saved=hit();if(saved)return saved.value;}
  const value=load();if(scheduleRevision()!==revision)throw Error('The schedule changed during refresh. Please retry.');
  put(value,cache);put(value,properties);return value;
 }finally{lock?.releaseLock();}
}
