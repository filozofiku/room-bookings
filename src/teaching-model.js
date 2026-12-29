import {EXAM_GROUPS} from '../public-schedule/exams.js';
export const TEACHING_TYPE='Mësim';
export const DEPARTMENTS=Object.freeze({antropologji:'Antropologji dhe Trashëgimi Kulturore',filozofi:'Filozofi',histori:'Histori',psikologji:'Psikologji',pune_sociale:'Punë Sociale',shkenca_politike:'Shkenca Politike',sociologji:'Sociologji'});
export const isTeaching=booking=>booking?.eventType===TEACHING_TYPE;
export const departmentFor=name=>/^Antropologji|^Trashëgimi Kulturore/u.test(name)?'antropologji':/^Filozofi/u.test(name)?'filozofi':/^(Histori|Koha e Re|Arkivistikë)/u.test(name)?'histori':/^Psikologji/u.test(name)?'psikologji':/^Punë Sociale/u.test(name)?'pune_sociale':/^(Shkenca Politike|Administrim Publik|Marrëdhënie Ndërkombëtare)/u.test(name)?'shkenca_politike':/^Sociologji/u.test(name)?'sociologji':'';
export const cohortName=name=>String(name).normalize('NFC').replace(/\s+Automatic(?: Group)?(?: Automatic)? Subgroup$/iu,'').replace(/-(?:Grupi|Zgjedhore)\s+\d+$/iu,'').replace(/(-\d+)\.\d+(BA|MA)$/u,'$1$2').trim();
export function teachingCohorts(catalog){
 const result={};
 for(const [cohortId,name] of Object.entries(EXAM_GROUPS)){
  const groupIds=Object.entries(catalog.groupNames||catalog.groups||{}).filter(([,raw])=>cohortName(raw)===name).map(([id])=>id).sort();
  if(groupIds.length)result[cohortId]={name,departmentId:departmentFor(name),groupIds};
 }
 return result;
}
export const canScheduleDepartment=(profile,id)=>profile?.active===true&&['teacher','admin'].includes(profile.role)&&(profile.canCancelAll===true||['chair','secretary'].includes(profile.departmentRole)&&profile.teachingDepartmentIds?.includes(id));
export const teachingGroupKeys=booking=>(booking.groupIds||[]).flatMap(id=>booking.periodIds.map(period=>`${id}__${period}`)).sort();
export const teachingClaim=booking=>teachingGroupKeys(booking).map(key=>`#${booking.teachingActivityId}~${key}`).join('|');
export const claimKeys=value=>String(value||'').split('|').filter(Boolean).map(key=>key.slice(key.indexOf('~')+1));
export const claimIndex=claims=>[...new Set(Object.values(claims).flatMap(value=>value.split('|')))].sort().join('|');
export function teachingPackedKeys(index={},ignored=[]){
 const skip=new Set(ignored);return [...new Set(Object.entries(index).filter(([id])=>!skip.has(id)).flatMap(([,value])=>claimKeys(value)))];
}
export function weeklyTeachingClaims(classes){
 const days=Array.from({length:7},()=>({claims:{}}));
 for(const [id,lesson] of classes){const day=days[Number(lesson.weekday)];if(!day)throw Error('Ditë e pavlefshme e mësimit.');const keys=teachingGroupKeys(lesson);if(keys.length)day.claims[id]=keys.map(key=>`#${id}~${key}`).join('|');}
 return days;
}
export function teachingFetKeys(booking,weeklyKeys,weeklyGroups,calendar,activity){
 if(!isTeaching(booking))return weeklyKeys;
 if(!weeklyGroups?.claims)throw Error('Orari mësimor nuk është konfiguruar. Kontaktoni administratorin.');
 const ownGroups=new Set(booking.groupIds),ignore=[...(activity?.allowedWeeklyPeerIds||[]),...Object.keys(calendar?.cancelledClasses||{})];
 return [...weeklyKeys.filter(key=>!ownGroups.has(key.split('__')[0])),...teachingPackedKeys(weeklyGroups.claims,ignore)];
}
export function changeTeachingUsage(usage={},id,before,after){
 const slots={...usage.slots};
 if(before)for(const period of before.periodIds){const key=before.date+'__'+period;if(slots[key]!==id)throw Error('Të dhënat e rezervimit nuk përputhen. Rifreskoni faqen.');delete slots[key];}
 if(after)for(const period of after.periodIds){const key=after.date+'__'+period;if(slots[key])throw Error('Ky aktivitet ka tashmë një seancë në këtë interval.');slots[key]=id;}
 return {...usage,weeklySlots:usage.weeklySlots||[],slots,changedReservationId:id};
}
export function usageOverlaps(first={},second={}){
 const left=new Set([...Object.keys(first.slots||{}),...first.weeklySlots||[]]);return [...Object.keys(second.slots||{}),...second.weeklySlots||[]].some(key=>left.has(key));
}
export function validateElectivePair(first,second){
 if(!first||!second||first.id===second.id)throw Error('Zgjidhni dy aktivitete të ndryshme.');
 if(first.courseType!=='elective'||second.courseType!=='elective')throw Error('Vetëm lëndët zgjedhore mund të autorizohen për mbivendosje.');
 if(first.semesterId!==second.semesterId||first.cohortId!==second.cohortId)throw Error('Aktivitetet duhet t’i përkasin të njëjtit grup dhe semestër.');
}

export function teachingActivityNames(input={}){
 const names=[input.title,input.titleEn];if(names.some(value=>typeof value!=='string'||!value.trim()||value.trim().length>120))throw Error('Shkruani emrin e lëndës shqip dhe anglisht (deri në 120 karaktere secili).');
 return {title:input.title.trim(),titleEn:input.titleEn.trim()};
}
