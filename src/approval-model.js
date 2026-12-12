import {timestampMillis} from './teacher-delivery-status.js';
export function approvalGroups(requests,decisions,links,{sort='activity',search='',now=Date.now(),today=''}={}){
 const byId=new Map(decisions.map(d=>[d.id,{...d,state:d.outcome}]));
 for(const r of requests)byId.set(r.id,{...r,state:r.withdrawnAt?'withdrawn':'pending'});
 const parents=new Map([...byId.keys()].map(id=>[id,id]));
 const find=id=>{while(parents.get(id)!==id)id=parents.get(id);return id;};
 for(const edge of links)if(byId.has(edge.firstId)&&byId.has(edge.secondId))parents.set(find(edge.firstId),find(edge.secondId));
 const groups=new Map();for(const [id,row] of byId){const key=find(id);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
 const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const words=normalize(search).split(/\s+/).filter(Boolean);
 return [...groups.values()].filter(rows=>rows.some(r=>r.state==='pending')).filter(rows=>words.every(word=>rows.some(r=>normalize([r.id,'K-'+r.id,r.booking.title,r.booking.creatorName,r.booking.date].join(' ')).includes(word)))).map(rows=>{
  const pending=rows.filter(r=>r.state==='pending');
  const date=pending.map(r=>r.booking.date).sort()[0];
  const oldest=Math.min(...pending.map(r=>timestampMillis(r.createdAt)).filter(Number.isFinite));
  return {rows:rows.sort((a,b)=>a.booking.date.localeCompare(b.booking.date)||(a.booking.periodIds?.[0]||'').localeCompare(b.booking.periodIds?.[0]||'')),date,oldest,urgent:date<=today||Date.parse(date+'T12:00:00Z')-Date.parse(today+'T12:00:00Z')<=2*86400000,waitingHours:Number.isFinite(oldest)?Math.max(0,Math.floor((now-oldest)/3600000)):null,links:links.filter(e=>rows.some(r=>r.id===e.firstId)&&rows.some(r=>r.id===e.secondId))};
 }).sort((a,b)=>sort==='waiting'?a.oldest-b.oldest:a.date.localeCompare(b.date)||a.oldest-b.oldest);
}
