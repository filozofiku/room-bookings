import {collection,getDocs,query,where,limit} from 'firebase/firestore';
export async function loadActivityHistory(db,id,user,elevated){
 const filters=[where('entityId','==',id),...(!elevated?[where('ownerUid','==',user.uid)]:[]),limit(100)];
 const result=await getDocs(query(collection(db,'activityEvents'),...filters));
 return {events:result.docs.map(d=>({id:d.id,...d.data()})),truncated:result.docs.length===100};
}

// Cancelled reservations no longer have a live document. Load their immutable
// records only when the user selects this history view, with no live listener.
export async function loadCancelledHistory(db,user,elevated){
 const result=await getDocs(query(collection(db,'activityEvents'),where('kind','==','cancelled'),...(!elevated?[where('ownerUid','==',user.uid)]:[]),limit(100)));
 return {events:result.docs.map(d=>({id:d.id,...d.data()})),truncated:result.docs.length===100};
}
