import {calendarProfile,encodeCalendarProfile,decodeCalendarProfile} from '../public-schedule/personal-calendar-model.js';
import {personalEvents,readPersonalSources} from '../calendar-service/personal.js';
import {googleEvent,selectionKey} from './core.js';
import {calendarInstant} from '../src/calendar-export.js';
import {rememberSubscriberIdentity} from './reporting.js';

export const PERSONAL_PROFILE='personalCalendarProfile';
const CALENDAR='personalCalendarId',NAME='Fakulteti Filozofik · Orari im';
const errorState=(props,error)=>{props.setProperty('personalError',error.message||'Calendar synchronization failed.');props.setProperty('personalErrorStatus',String(error.status||''));};
function recurrence(values=[]){
 return [...new Set(values.flatMap(line=>{
  if(line.startsWith('EXDATE;TZID=Europe/Tirane:'))return line.slice(26).split(',').map(value=>'EXDATE:'+calendarInstant(value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6,8),value.slice(9,11)+':'+value.slice(11,13)));
  if(line.startsWith('EXDATE:'))return line.slice(7).split(',').map(value=>'EXDATE:'+value);
  return [line.startsWith('RRULE:')?'RRULE:'+line.slice(6).split(';').sort().join(';'):line];
 }))].sort();
}
export function sameCalendarEvent(existing,desired){
 const date=value=>Number(new Date(value)),expected=value=>Number(new Date(calendarInstant(value.dateTime.slice(0,10),value.dateTime.slice(11,16)).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z')));
 return existing.status!=='cancelled'&&existing.summary===desired.summary&&(existing.description||'')===(desired.description||'')&&(existing.location||'')===(desired.location||'')&&
  date(existing.start?.dateTime)===expected(desired.start)&&date(existing.end?.dateTime)===expected(desired.end)&&
  JSON.stringify(recurrence(existing.recurrence))===JSON.stringify(recurrence(desired.recurrence))&&
  Object.entries(desired.extendedProperties.private).every(([key,value])=>existing.extendedProperties?.private?.[key]===value);
}
function managedEvents(id,api){
 const all=[];let pageToken='';
 do{
  const result=api('/calendars/'+encodeURIComponent(id)+'/events?maxResults=2500&singleEvents=false&showDeleted=false&privateExtendedProperty=facultyPersonal%3Dv1'+(pageToken?'&pageToken='+encodeURIComponent(pageToken):''));
  if(!Array.isArray(result?.items))throw Error('Google did not confirm the calendar contents.');
  all.push(...result.items.filter(event=>event.extendedProperties?.private?.facultyPersonal==='v1'));if(all.length>2200)throw Error('This calendar has too many managed activities.');pageToken=result.nextPageToken||'';
 }while(pageToken);
 return all;
}
export function personalStatus({props,api}){
 const token=props.getProperty(PERSONAL_PROFILE),id=props.getProperty(CALENDAR),result={configured:!!token,calendar:id?{id,name:NAME,url:'https://calendar.google.com/calendar/embed?src='+encodeURIComponent(id)+'&ctz=Europe%2FTirane'}:null,lastSync:props.getProperty('personalLastSync'),lastError:props.getProperty('personalError'),visibilityWarning:props.getProperty('personalVisibilityWarning'),errorStatus:Number(props.getProperty('personalErrorStatus')||0),pending:props.getProperty('personalPending')==='true',count:Number(props.getProperty('personalCount')||0)};
 if(token)result.selections=decodeCalendarProfile(token).selections;
 if(id)try{const data=api('/calendars/'+encodeURIComponent(id));result.calendar.name=data.summary||NAME;}catch(error){result.lastError=error.message;result.errorStatus=error.status;}
 return result;
}
export function synchronizePersonal({props,api,digest,interactive=false,clock=Date.now,deadline=Infinity,maxWrites=80,sourceReader=readPersonalSources}){
 const token=props.getProperty(PERSONAL_PROFILE);if(!token)return personalStatus({props,api});
 try{
  const profile=decodeCalendarProfile(token),events=personalEvents(profile,profile.selections.length?sourceReader({fresh:interactive}):null);
  let id=props.getProperty(CALENDAR);
  if(!id&&!profile.selections.length){props.deleteProperty(PERSONAL_PROFILE);return personalStatus({props,api});}
  if(id&&!api('/calendars/'+encodeURIComponent(id),'GET',undefined,[404,410])){id=null;props.deleteProperty(CALENDAR);}
  if(!id){id=api('/calendars','POST',{summary:NAME,timeZone:'Europe/Tirane',description:'Your selected faculty schedules and activities. Checked automatically every five minutes; source and device refresh delays may apply.'}).id;if(!id)throw Error('Google did not confirm the calendar.');props.setProperty(CALENDAR,id);}
  if(interactive)try{api('/users/me/calendarList/'+encodeURIComponent(id),'PATCH',{selected:true,hidden:false});props.deleteProperty('personalVisibilityWarning');}catch(error){props.setProperty('personalVisibilityWarning',error.message);}
  const existing=new Map(managedEvents(id,api).map(event=>[event.id,event])),desired=new Set(),start=clock();let writes=0,pending=false,failures=0;
  const cursor=Number(props.getProperty('personalCursor')||0)%Math.max(1,events.length);
  for(const event of events)desired.add(digest(selectionKey(event)));
  const identityEvents=[...existing.values()].filter(event=>desired.has(event.id));
  for(let n=0;n<events.length;n++){
   const event=events[(cursor+n)%events.length],eventId=digest(selectionKey(event)),body=googleEvent(event);body.extendedProperties.private.facultyPersonal='v1';body.extendedProperties.private.facultySelection=selectionKey(event);
   if(sameCalendarEvent(existing.get(eventId)||{},body))continue;
   if(writes>=maxWrites||clock()-start>180000||clock()>=deadline){props.setProperty('personalCursor',String((cursor+n)%events.length));pending=true;break;}
   try{
    const path='/calendars/'+encodeURIComponent(id)+'/events';let result;
    if(existing.has(eventId))result=api(path+'/'+eventId+'?sendUpdates=none','PATCH',body);
    else try{result=api(path+'?sendUpdates=none','POST',{id:eventId,...body});}catch(error){if(error.status!==409)throw error;result=api(path+'/'+eventId+'?sendUpdates=none','PATCH',body);}
    if(result?.id!==eventId||result.status==='cancelled')throw Error('Google did not confirm the activity.');identityEvents.push(result);writes++;
   }catch(error){if(error.status===401)throw error;failures++;writes++;errorState(props,error);}
  }
  // Never remove events after a partial/failed read or while new/changed events
  // still need confirmation. Other events in the calendar are left untouched.
  if(!pending&&!failures)for(const event of existing.values())if(!desired.has(event.id)){
   if(writes>=maxWrites||clock()-start>180000||clock()>=deadline){pending=true;break;}
   api('/calendars/'+encodeURIComponent(id)+'/events/'+event.id+'?sendUpdates=none','DELETE',undefined,[404,410]);writes++;
  }
  rememberSubscriberIdentity(props,identityEvents);
  props.setProperty('personalCount',String(events.length));props.setProperty('personalPending',String(pending));props.setProperty('personalLastSync',new Date().toISOString());
  if(!failures){props.deleteProperty('personalError');props.deleteProperty('personalErrorStatus');}
  if(!events.length&&!pending&&!failures&&!profile.selections.length)props.deleteProperty(PERSONAL_PROFILE);
  return personalStatus({props,api});
 }catch(error){errorState(props,error);throw error;}
}
export function setPersonalProfile(value,{props}){const profile=calendarProfile(value);props.setProperty(PERSONAL_PROFILE,encodeCalendarProfile(profile));props.setProperty('personalPending','true');return profile;}
