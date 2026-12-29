// Prepare an empty, weekday-based next-semester workspace. Preview by default.
import admin from 'firebase-admin';import {readFileSync,writeFileSync} from 'node:fs';import {isDeepStrictEqual} from 'node:util';
import {teachingCohorts,DEPARTMENTS} from '../src/teaching-model.js';
import {durationPeriods,planningCohorts} from '../src/teaching-plan-model.js';
const key=JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS,'utf8'));if(key.project_id!=='filozofiku')throw Error('Unexpected project');admin.initializeApp({credential:admin.credential.cert(key)});const db=admin.firestore(),apply=process.argv.includes('--apply');
const roomNumber=name=>String(name).trim().match(/(?:^|\s)(\d+)$/u)?.[1];
function configuration(control,catalog,periods,previous){
 const excluded=Object.entries(catalog.rooms).filter(([,name])=>roomNumber(name)==='102').map(([id])=>id),monday=Object.entries(catalog.rooms).filter(([,name])=>roomNumber(name)==='02').map(([id])=>id);
 if(excluded.length!==1||monday.length!==1)throw Error('Cannot uniquely identify Salla 102 and Salla 02.');
 const semesterId=previous?.mode==='planning'?previous.semesterId:'next-semester-'+String(Number(control.endDate.slice(0,4))+1);
 return {enabled:true,mode:'planning',semesterId,label:'Semestri i ardhshëm',departments:DEPARTMENTS,cohorts:planningCohorts(teachingCohorts(catalog),catalog),roomIds:Object.keys(catalog.rooms).filter(id=>!excluded.includes(id)).sort(),excludedRoomIds:excluded,mondayBlockedRoomIds:monday,durationPeriods:durationPeriods(periods)};
}
try{
 const result=await db.runTransaction(async tx=>{
  const [current,control,catalog,periods]=await Promise.all([tx.get(db.doc('teachingConfig/current')),tx.get(db.doc('settings/control')),tx.get(db.doc('resourceCatalog/current')),tx.get(db.collection('periods'))]);
  const config=configuration(control.data(),catalog.data(),periods.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.start.localeCompare(b.start)),current.data());
  const changed=!isDeepStrictEqual(current.data(),config);let backup;
  if(apply&&changed){backup='/tmp/fet-before-weekday-planning-'+Date.now()+'.json';writeFileSync(backup,JSON.stringify({path:'teachingConfig/current',data:current.data()||null}),{mode:0o600});tx.set(db.doc('teachingConfig/current'),config);}
  return {apply,semesterId:config.semesterId,cohorts:Object.keys(config.cohorts).length,activitiesImported:0,rooms:config.roomIds.length,durationRanges:Object.keys(config.durationPeriods).length,changed,backup};
 });console.log(JSON.stringify(result));
}finally{await admin.app().delete();}
