import {EXAM_GROUPS,isExam} from './exams.js';
const TYPES=['teacher','group','room','class','booking','exam'];
const PREFIX={teacher:'t_',group:'g_',room:'r_'};
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export const MAX_CALENDAR_SELECTIONS=150;
export function calendarProfile(value){
 if(value?.version!==1||!Array.isArray(value.selections)||value.selections.length>MAX_CALENDAR_SELECTIONS)throw Error('Invalid personal calendar.');
 const unique=new Map();
 for(const item of value.selections){
  if(!item||!TYPES.includes(item.kind)||typeof item.id!=='string'||!/^[A-Za-z0-9_-]{1,150}$/.test(item.id)||PREFIX[item.kind]&&!new RegExp('^'+PREFIX[item.kind]+'[a-f0-9]{12}$').test(item.id)||item.kind==='class'&&!item.id.startsWith('class-')||item.kind==='exam'&&!Object.hasOwn(EXAM_GROUPS,item.id))throw Error('Invalid calendar selection.');
  unique.set(item.kind+':'+item.id,{kind:item.kind,id:item.id});
 }
 return {version:1,selections:[...unique.values()].sort((a,b)=>(a.kind+':'+a.id).localeCompare(b.kind+':'+b.id))};
}
// A compact, portable URL stores public resource IDs only: no email, login,
// OAuth token, or browser storage is exposed to calendar providers.
export function encodeCalendarProfile(value){
 const profile=calendarProfile(value),bytes=[1,profile.selections.length];
 for(const item of profile.selections){
  bytes.push(TYPES.indexOf(item.kind)+1);
  if(PREFIX[item.kind])for(let i=2;i<14;i+=2)bytes.push(parseInt(item.id.slice(i,i+2),16));
  else{bytes.push(item.id.length);for(const char of item.id)bytes.push(char.charCodeAt(0));}
 }
 let output='';for(let i=0;i<bytes.length;i+=3){const n=(bytes[i]<<16)|((bytes[i+1]||0)<<8)|(bytes[i+2]||0);output+=alphabet[(n>>>18)&63]+alphabet[(n>>>12)&63]+(i+1<bytes.length?alphabet[(n>>>6)&63]:'')+(i+2<bytes.length?alphabet[n&63]:'');}
 if(output.length>8192)throw Error('The selected calendar is too large for a subscription link.');
 return output;
}
export function decodeCalendarProfile(token){
 if(typeof token!=='string'||token.length>8192||!token.length||!/^[A-Za-z0-9_-]+$/.test(token)||token.length%4===1)throw Error('Invalid personal calendar link.');
 const bytes=[];let buffer=0,bits=0;
 for(const char of token){buffer=(buffer<<6)|alphabet.indexOf(char);bits+=6;if(bits>=8){bits-=8;bytes.push((buffer>>>bits)&255);}}
 if(bytes[0]!==1||bytes.length<2||bytes[1]>MAX_CALENDAR_SELECTIONS)throw Error('Invalid personal calendar link.');
 let offset=2;const selections=[];
 for(let n=0;n<bytes[1];n++){
  const kind=TYPES[bytes[offset++]-1];if(!kind)throw Error('Invalid personal calendar link.');let id;
  if(PREFIX[kind]){if(offset+6>bytes.length)throw Error('Incomplete personal calendar link.');id=PREFIX[kind]+bytes.slice(offset,offset+6).map(b=>b.toString(16).padStart(2,'0')).join('');offset+=6;}
  else{const length=bytes[offset++];if(!length||offset+length>bytes.length)throw Error('Incomplete personal calendar link.');id=String.fromCharCode(...bytes.slice(offset,offset+length));offset+=length;}
  selections.push({kind,id});
 }
 if(offset!==bytes.length)throw Error('Invalid personal calendar link.');
 const profile=calendarProfile({version:1,selections});if(encodeCalendarProfile(profile)!==token)throw Error('Invalid personal calendar encoding.');return profile;
}
export function matchesCalendarProfile(profile,item,{regular=false}={}){
 return profile.selections.some(selected=>selected.kind==='exam'?(!regular&&isExam(item)&&(item.groupIds||[]).includes(selected.id)):selected.kind==='class'?(regular?item.id===selected.id:item.classMove?.classId===selected.id):selected.kind==='booking'?(!regular&&item.id===selected.id):
  selected.kind==='room'?(item.roomId===selected.id||!regular&&item.classMove?.original?.roomId===selected.id):
  selected.kind==='teacher'?(item.teacherIds||[]).includes(selected.id):(item.groupIds||[]).includes(selected.id));
}
