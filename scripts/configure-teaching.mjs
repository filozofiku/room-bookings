// Preview by default. Prepare department cohorts and imported activity identities.
import admin from 'firebase-admin';import {readFileSync,writeFileSync} from 'node:fs';import {isDeepStrictEqual} from 'node:util';
import {teachingCohorts,DEPARTMENTS,weeklyTeachingClaims,teachingPackedKeys} from '../src/teaching-model.js';
const credential=JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8'));if(credential.project_id!=='filozofiku')throw Error('Unexpected project');admin.initializeApp({credential:admin.credential.cert(credential)});const db=admin.firestore(),apply=process.argv.includes('--apply');
function plan(control,catalog,classes,days,existing,usage,weekly){
 const semesterId=control.startDate+'_'+control.endDate,cohorts=teachingCohorts(catalog),regularClassesVersion=control.regularClassesVersion||'',writes=[];
 const config={enabled:true,semesterId,startDate:control.startDate,endDate:control.endDate,regularClassesVersion,departments:DEPARTMENTS,cohorts};
 const index=weeklyTeachingClaims(classes);
 for(let day=0;day<7;day++){const expected=(weekly.get(String(day))?.busyKeys||[]).filter(key=>Object.hasOwn(catalog.groups,key.split('__')[0]));const actual=teachingPackedKeys(index[day].claims);if(!isDeepStrictEqual([...new Set(expected)].sort(),actual.sort()))throw Error('Regular-class student occupancy is incomplete for weekday '+day+'. Import the authoritative timetable first.');}
 const cohortByGroup=new Map(Object.entries(cohorts).flatMap(([id,c])=>c.groupIds.map(group=>[group,id])));
 for(const [classId,lesson] of classes){
  if(!String(lesson.tag||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes('zgjedh'))continue;
  const ids=[...new Set(lesson.groupIds.map(id=>cohortByGroup.get(id)).filter(Boolean))];
  for(const cohortId of ids){
   const cohort=cohorts[cohortId],id=classId+'_'+cohortId,old=existing.get(id),tag=String(lesson.tag||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
   const definition={title:lesson.subject,cohortId,cohortName:cohort.name,departmentId:cohort.departmentId,semesterId,teacherIds:lesson.teacherIds,groupIds:cohort.groupIds,lessonType:tag.includes('ushtrim')?'exercises':'lecture',courseType:tag.includes('zgjedh')?'elective':'obligatory',legacyClassId:classId};
   if(old&&Object.entries(definition).some(([key,value])=>!isDeepStrictEqual(old[key],value))&&(Object.keys(usage.get(id)?.slots||{}).length||old.allowedPeerIds?.length))throw Error('An imported activity changed while in use: '+id+'. Reconcile its sessions and elective permissions first.');
   const desired={...old,...definition,allowedPeerIds:old?.allowedPeerIds||[],allowedWeeklyPeerIds:old?.allowedWeeklyPeerIds||[],createdBy:old?.createdBy||'timetable-import',createdAt:old?.createdAt||admin.firestore.Timestamp.now()};
   if(!isDeepStrictEqual(old,desired))writes.push({path:'teachingActivities/'+id,data:desired});
   const weeklySlots=days.filter(([date,day])=>date>=control.startDate&&date<=control.endDate&&day.fetActive&&String(day.weekday)===String(lesson.weekday)&&!day.cancelledClasses?.[classId]).flatMap(([date])=>lesson.periodIds.map(p=>date+'__'+p)).sort();
   const current=usage.get(id),next={...current,slots:current?.slots||{},weeklySlots};if(!isDeepStrictEqual(current,next))writes.push({path:'teachingUsage/'+semesterId+'__'+id,data:next});
  }
 }
 index.forEach((value,day)=>writes.push({path:'weeklyTeachingGroups/'+day,data:value}));writes.push({path:'teachingConfig/current',data:config});return {semesterId,config,writes};
}
const snapshots=async(reader,term)=>{
 const readQuery=query=>reader?reader.get(query):query.get();
 const [classes,days,activities,usage,weekly]=await Promise.all([readQuery(db.collection('regularClasses')),readQuery(db.collection('calendarDays').where(admin.firestore.FieldPath.documentId(),'>=',term.startDate).where(admin.firestore.FieldPath.documentId(),'<=',term.endDate)),readQuery(db.collection('teachingActivities').where('semesterId','==',term.startDate+'_'+term.endDate)),readQuery(db.collection('teachingUsage').where(admin.firestore.FieldPath.documentId(),'>=',term.startDate+'_'+term.endDate+'__').where(admin.firestore.FieldPath.documentId(),'<=',term.startDate+'_'+term.endDate+'__\uf8ff')),readQuery(db.collection('weeklyResources'))]);
 const rows=s=>s.docs.map(d=>[d.id,d.data()]);return {weekly:new Map(rows(weekly)),classes:new Map(rows(classes)),days:rows(days),existing:new Map(rows(activities)),usage:new Map(rows(usage).filter(([key])=>key.startsWith(term.startDate+'_'+term.endDate+'__')).map(([key,value])=>[key.split('__')[1],value]))};
};
try{
 const control=(await db.doc('settings/control').get()).data();if(control.slotStorage!=='resources-v2'||control.csvImportPending||control.resourcesMigrationPending)throw Error('Database is not ready.');
 if(!apply){const [catalog,data]=await Promise.all([db.doc('resourceCatalog/current').get(),snapshots(null,control)]);const p=plan(control,catalog.data(),data.classes,data.days,data.existing,data.usage,data.weekly);console.log(JSON.stringify({apply:false,semesterId:p.semesterId,cohorts:Object.keys(p.config.cohorts).length,importedActivities:p.writes.filter(w=>w.path.startsWith('teachingActivities/')).length,writes:p.writes.length}));}
 else{
  const result=await db.runTransaction(async tx=>{
   const [settings,catalog]=await Promise.all([tx.get(db.doc('settings/control')),tx.get(db.doc('resourceCatalog/current'))]);const current=settings.data();if(current.csvImportPending||current.resourcesMigrationPending)throw Error('A timetable import is in progress.');
   const data=await snapshots(tx,current),p=plan(current,catalog.data(),data.classes,data.days,data.existing,data.usage,data.weekly);
   // Seed imported electives and their usage together with activation. Other
   // teaching activities are added through the department editor as needed.
   if(p.writes.length>450)throw Error('Preparation exceeds one transaction. Reduce the imported catalog before activation.');
   const refs=p.writes.map(w=>db.doc(w.path)),previous=await tx.getAll(...refs),backup='/tmp/fet-before-teaching-'+Date.now()+'.json';
   writeFileSync(backup,JSON.stringify(previous.map(s=>({path:s.ref.path,data:s.exists?s.data():null}))),{mode:0o600});let changes=0;
   p.writes.forEach((write,i)=>{if(!isDeepStrictEqual(previous[i].data(),write.data)){tx.set(refs[i],write.data);changes++;}});
   return {apply:true,semesterId:p.semesterId,cohorts:Object.keys(p.config.cohorts).length,changes,backup};
  });console.log(JSON.stringify(result));
 }
}finally{await admin.app().delete();}
