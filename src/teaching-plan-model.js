import {changeTeachingUsage} from './teaching-model.js';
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
export const planningCohorts=(cohorts={})=>Object.fromEntries(Object.entries(cohorts).filter(([id])=>planningCohortAllowed(id)));
export const electivePlanningActivities=(activities,cohortId)=>activities.filter(a=>a.courseType==='elective'&&a.cohortId===cohortId&&planningCohortAllowed(a.cohortId));
