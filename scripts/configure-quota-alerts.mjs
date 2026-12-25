import {readFileSync} from 'node:fs';
import {applicationDefault} from 'firebase-admin/app';
const project='filozofiku',recipient=process.env.QUOTA_ALERT_EMAIL||'jon.konjufca@uni-pr.edu';
const token=process.env.GOOGLE_OAUTH_ACCESS_TOKEN||(await applicationDefault().getAccessToken()).access_token;
async function api(path,method='GET',body){
 const response=await fetch(`https://monitoring.googleapis.com/v3/projects/${project}/${path}`,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw Error(response.status+': '+data.error?.message);return data;
}
const source=readFileSync(new URL('../monitoring/firestore-daily-reads.mql',import.meta.url),'utf8').trim();
const validation=await api('timeSeries:query','POST',{query:source+'\n| within 5m'});
if(!validation.timeSeriesData?.length)throw Error('Daily read metric returned no data; not enabling alerts');
if(!process.argv.includes('--apply')){console.log(JSON.stringify({project,recipient,thresholds:[35000,45000],sample:validation.timeSeriesData[0].pointData[0]}));process.exit(0);}
const channels=(await api('notificationChannels')).notificationChannels||[];
let channel=channels.find(c=>c.type==='email'&&c.labels.email_address===recipient);
if(!channel)channel=await api('notificationChannels','POST',{type:'email',displayName:'Firestore daily read alerts',labels:{email_address:recipient},enabled:true});
else if(!channel.enabled)channel=await api(channel.name.split('/').slice(2).join('/')+'?updateMask=enabled','PATCH',{name:channel.name,enabled:true});
const policies=(await api('alertPolicies')).alertPolicies||[];
for(const threshold of [35000,45000]){
 const displayName=`Firestore daily reads — ${threshold.toLocaleString('en-US')}`;
 const payload={displayName,enabled:true,combiner:'OR',notificationChannels:[channel.name],documentation:{mimeType:'text/markdown',content:`Firestore read quota in project **${project}** has reached **${threshold.toLocaleString('en-US')} reads** in the current Pacific calendar day. The Spark allowance is 50,000 reads/day. Check unexpected traffic, calendar refreshes, administrative reports, and imports. Quotas reset around midnight America/Los_Angeles (including daylight saving time). Monitoring ingestion can delay notifications. The native MQL alert engine has a 24-hour lookback cap: during the final hour of the 25-hour autumn DST day, the first hour is outside the window and usage can be understated. All other days follow the Pacific calendar day. This alert does not stop reads or change billing.`},conditions:[{displayName:`Current Pacific day reads >= ${threshold}`,conditionMonitoringQueryLanguage:{query:source+`\n| condition val() >= ${threshold}`,duration:'0s',trigger:{count:1}}}],alertStrategy:{autoClose:'1800s'}};
 const existing=policies.find(p=>p.displayName===displayName);
 const result=existing?await api(existing.name.split('/').slice(2).join('/')+'?updateMask=displayName,enabled,combiner,notificationChannels,documentation,conditions,alertStrategy','PATCH',{...payload,name:existing.name}):await api('alertPolicies','POST',payload);
 console.log(JSON.stringify({name:result.name,displayName:result.displayName,enabled:result.enabled,channel:channel.name,verificationStatus:channel.verificationStatus}));
}
