import {decodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
import {isStudentEmail} from '../public-schedule/student-subscription-model.js';
import config from '../public-schedule/firebase-config.js';

// Google returns creator.email on the events this service manages. This avoids
// adding identity scopes or interrupting existing calendar authorizations.
export function rememberSubscriberIdentity(props,events){
 const emails=[...new Set(events.map(event=>typeof event.creator?.email==='string'?event.creator.email.trim().toLowerCase():'').filter(Boolean))];
 if(emails.length===1)props.setProperty('personalSubscriberType',isStudentEmail(emails[0])?'student':'other');
 else if(emails.length>1)props.setProperty('personalSubscriberType','unknown');
}

export function reportPersonalConnection({props,automatic,now=Date.now}){
 const token=props.getProperty('personalCalendarProfile'),previous=props.getProperty('personalReportingId');
 if(!token&&!previous)return;
 const active=Boolean(token&&decodeCalendarProfile(token).selections.length&&props.getProperty('personalCalendarId')&&automatic);
 const identity=props.getProperty('personalSubscriberType')||'unknown',state=JSON.stringify({active,identity});
 if(props.getProperty('personalReportingState')===state&&now()-Number(props.getProperty('personalReportedAt')||0)<86400000)return;
 const settings=PropertiesService.getScriptProperties(),refresh=settings.getProperty('SUBSCRIPTION_REPORTING_REFRESH_TOKEN');
 if(!refresh)return; // Reporting is optional and must never block calendar updates.
 const id=previous||Utilities.getUuid();if(!previous)props.setProperty('personalReportingId',id);
 const response=UrlFetchApp.fetch('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(config.apiKey),{method:'post',contentType:'application/x-www-form-urlencoded',payload:'grant_type=refresh_token&refresh_token='+encodeURIComponent(refresh),muteHttpExceptions:true});
 let auth;try{auth=JSON.parse(response.getContentText());}catch{throw Error('Calendar reporting authentication unavailable.');}
 if(response.getResponseCode()!==200||auth.user_id!=='calendar-reporting-worker'||!auth.id_token)throw Error('Calendar reporting authentication failed.');
 // No student email, Google calendar ID, or schedule choices leave User Properties.
 const fields={active:{booleanValue:active},identity:{stringValue:identity},source:{stringValue:'google-calendar'}};
 const result=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+config.projectId+'/databases/(default)/documents:commit',{method:'post',headers:{Authorization:'Bearer '+auth.id_token},contentType:'application/json',payload:JSON.stringify({writes:[{update:{name:'projects/'+config.projectId+'/databases/(default)/documents/calendarSubscriberReports/'+id,fields},updateTransforms:[{fieldPath:'updatedAt',setToServerValue:'REQUEST_TIME'}]}]}),muteHttpExceptions:true});
 if(result.getResponseCode()!==200)throw Error('Calendar reporting write failed.');
 props.setProperty('personalReportingState',state);props.setProperty('personalReportedAt',String(now()));props.deleteProperty('personalReportingError');
}
