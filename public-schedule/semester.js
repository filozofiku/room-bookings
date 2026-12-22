// Dated reservations remain independent of regular weekly teaching.
export const SEMESTER_START='2026-09-15';
export const SEMESTER_END='2026-12-31';
export function teachingActive(date,day){
 return typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>=SEMESTER_START&&date<=SEMESTER_END&&date!=='2026-12-25'&&day?.fetActive!==false;
}
