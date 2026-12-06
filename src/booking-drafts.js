const prefix='faculty-booking-draft-v1:';
const lifetime=7*24*60*60*1000;
export function readDraft(uid,storage,now=Date.now()){
 if(!uid)return null;
 try{storage ??= globalThis.localStorage;const draft=JSON.parse(storage.getItem(prefix+uid));
  if(draft?.version!==1||!draft.values||!Number.isFinite(draft.savedAt)||now-draft.savedAt>lifetime){storage.removeItem(prefix+uid);return null;}
  return draft;
 }catch{return null;}
}
export function writeDraft(uid,draft,storage,now=Date.now()){
 if(!uid)return false;
 try{storage ??= globalThis.localStorage;storage.setItem(prefix+uid,JSON.stringify({...draft,version:1,savedAt:now}));return true;}catch{return false;}
}
export function clearDraft(uid,storage){try{storage ??= globalThis.localStorage;storage.removeItem(prefix+uid);}catch{}}
// Recipients are deliberately entered again for a new copy or recovered draft.
export const DRAFT_FIELDS=['date','room','from','through','event-type','mode','location','online-url','title','title-en','description','description-en','visibility','replacement-course','replacement-date','replacement-lesson-type','replacement-course-type'];
