import {EXAM_GROUPS} from './exams.js';
import {validSavedSelection,MAX_SAVED_SCHEDULES} from './schedule-preferences.js';

export const isStudentEmail=email=>typeof email==='string'&&/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@student\.uni-pr\.edu$/i.test(email);
export const subscriptionKey=item=>JSON.stringify(item);
export const examSubscription=groupId=>({kind:'exams',name:EXAM_GROUPS[groupId],groupId});
export const validExamSubscription=item=>item?.kind==='exams'&&Object.hasOwn(EXAM_GROUPS,item.groupId)&&item.name===EXAM_GROUPS[item.groupId];
export function identifySubscribedClass(item,classes){
 if(item.kind!=='activities'||item.booking)return item;
 const lesson=item.lesson,clean=s=>String(s||'').normalize('NFC').replace(/\s+/g,' ').trim();
 const matches=classes.filter(e=>e.d===lesson.d&&e.start===lesson.start&&e.end===lesson.end&&clean(e.title)===clean(lesson.t)&&clean(e.tag)===clean(lesson.a)&&clean(e.room)===clean(lesson.r)&&(!lesson.p||clean(lesson.p).split(' · ').includes(clean(e.teacher))));
 if(!matches.length)throw Error('class-catalog-out-of-date');
 return {...item,classIds:[...new Set(matches.map(e=>e.id))]};
}
export function subscriptionSelections(subscription){
 return Object.entries(subscription?.selections||{}).slice(0,MAX_SAVED_SCHEDULES).flatMap(([key,since])=>{
  try{const item=JSON.parse(key);return (validSavedSelection(item)||validExamSubscription(item))?[{key,item,since}]:[];}catch{return [];}
 });
}
