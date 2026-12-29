import {changeTeachingUsage,cohortName} from './teaching-model.js';
export const PLANNING_WEEKDAYS=Object.freeze({'1':'E hënë','2':'E martë','3':'E mërkurë','4':'E enjte','5':'E premte'});
export const ACADEMIC_HOURS=Object.freeze([1,2,3,4]);
export const minutes=value=>{const [h,m]=String(value).split(':').map(Number);return h*60+m;};
export function durationPeriods(periods){
 const result={};
 for(let start=0;start<periods.length;start++)for(const hours of ACADEMIC_HOURS){
  const end=minutes(periods[start].start)+hours*45,selected=[];let previous=minutes(periods[start].start);
  for(let i=start;i<periods.length;i++){const p=periods[i];if(minutes(p.start)!==previous||minutes(p.end)>end||minutes(p.end)<=previous)break;selected.push(p.id);previous=minutes(p.end);if(previous===end){result[periods[start].id+'__'+hours]=selected;break;}}
 }
 return result;
}
export const planningRoomAllowed=(config,roomId,weekday)=>config.roomIds?.includes(roomId)&&!(weekday==='1'&&config.mondayBlockedRoomIds?.includes(roomId));
export function planPeriodIds(config,start,academicHours){const ids=config.durationPeriods?.[start+'__'+academicHours];if(!ACADEMIC_HOURS.includes(Number(academicHours))||!ids)throw Error('Zgjidhni një fillim dhe kohëzgjatje të vlefshme.');return ids;}
export const changePlanningUsage=(usage,id,before,after)=>changeTeachingUsage(usage,id,before?{...before,date:before.weekday}:null,after?{...after,date:after.weekday}:null);

// These second-year master's cohorts are outside the next-semester plan.
export const EXCLUDED_PLANNING_COHORT_IDS=Object.freeze(['eg_09','eg_14','eg_20','eg_22','eg_31','eg_36']);
export const planningCohortAllowed=id=>!EXCLUDED_PLANNING_COHORT_IDS.includes(id);
export const SPLIT_PLANNING_COHORT_IDS=Object.freeze(['eg_16','eg_17','eg_26','eg_27','eg_28','eg_32']);
export function planningSubgroupNumber(raw,parentName){
 const label=String(raw).normalize('NFC').replace(/\s+Automatic(?: Group)?(?: Automatic)? Subgroup$/iu,'').trim();
 if(cohortName(label)!==parentName)return null;
 const explicit=label.match(/-Grupi ([12])$/u),legacy=label.match(/-\d+\.([12])(?:BA|MA)$/u);return Number(explicit?.[1]||legacy?.[1])||null;
}
export function planningCohorts(cohorts={},catalog){
 const result=Object.fromEntries(Object.entries(cohorts).filter(([id])=>planningCohortAllowed(id)));
 if(!catalog)return result;
 for(const parentId of SPLIT_PLANNING_COHORT_IDS){
  const parent=result[parentId];if(!parent)continue;
  const groups={1:[],2:[]};for(const id of parent.groupIds){const number=planningSubgroupNumber(catalog.groupNames?.[id]||catalog.groups?.[id],parent.name);if(!number)throw Error('Student subgroup membership is incomplete for '+parent.name);groups[number].push(id);}
  if(!groups[1].length||!groups[2].length)throw Error('Both student subgroups are required for '+parent.name);
  for(const number of [1,2])result[parentId+'_g'+number]={name:parent.name+'-Grupi '+number,departmentId:parent.departmentId,groupIds:groups[number].sort(),parentCohortId:parentId,subgroup:number};
 }
 return result;
}
export const electivePlanningActivities=(activities,cohortId)=>activities.filter(a=>a.courseType==='elective'&&a.cohortId===cohortId&&planningCohortAllowed(a.cohortId));
