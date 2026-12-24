export const EXAM_SESSION = Object.freeze({id:'january-2027',title:'Afati Janar 2027',startDate:'2027-01-15',endDate:'2027-02-15'});
// Stable exam cohorts intentionally combine the teaching timetable's subgroups.
export const EXAM_GROUPS = Object.freeze(Object.fromEntries([
  'Antropologji dhe Trashëgimi Kulturore-1BA',
  'Antropologji dhe Trashëgimi Kulturore-2BA',
  'Antropologji dhe Trashëgimi Kulturore-3BA',
  'Trashëgimi Kulturore-1MA',
  'Filozofi-1BA','Filozofi-2BA','Filozofi-3BA',
  'Filozofi Politike-1MA','Filozofi Politike-2MA',
  'Histori-1BA','Histori-2BA','Histori-3BA',
  'Koha e Re-1MA','Koha e Re-2MA','Arkivistikë-1MA',
  'Psikologji-1BA','Psikologji-2BA','Psikologji-3BA',
  'Psikologji Klinike dhe Komuniteti-1MA','Psikologji Klinike dhe Komuniteti-2MA',
  'Psikologji Shkollore dhe Këshillim-1MA','Psikologji Shkollore dhe Këshillim-2MA',
  'Punë Sociale-1BA','Punë Sociale-2BA','Punë Sociale-3BA',
  'Shkenca Politike-1BA','Shkenca Politike-2BA','Administrim Publik-3BA',
  'Marrëdhënie Ndërkombëtare-3BA',
  'Marrëdhënie Ndërkombëtare dhe Diplomaci-1MA','Marrëdhënie Ndërkombëtare dhe Diplomaci-2MA',
  'Sociologji-1BA','Sociologji-2BA','Sociologji-3BA','Sociologji-1MA','Sociologji-2MA'
].map((name,index)=>[`eg_${String(index+1).padStart(2,'0')}`,name])));
export const isExam = value => (typeof value==='string'?value:value?.eventType)==='Provim';
export const examDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date||'') && date>=EXAM_SESSION.startDate && date<=EXAM_SESSION.endDate;
export const examDayKeys = booking => isExam(booking)?(booking.groupIds||[]).map(id=>`${id}__exam_day`):[];
export const modeLabel = mode => ({physical:'Fizikisht',online:'Online',submission:'Dorëzim i detyrës'})[mode]||'';
export function examError(booking) {
  if(!isExam(booking))return '';
  if(!examDate(booking.date))return 'Provimet rezervohen nga 15 janari deri më 15 shkurt 2027.';
  if(!booking.groupIds?.length || booking.groupIds.some(id=>!Object.hasOwn(EXAM_GROUPS,id)))return 'Për provim, zgjidhni të paktën një grup nga lista e provimeve.';
  if(!['physical','online','submission'].includes(booking.mode))return 'Zgjidhni mënyrën e zhvillimit të provimit.';
  if(booking.mode==='physical'?!booking.roomId:Boolean(booking.roomId))return 'Provimi fizik kërkon një sallë. Provimet online dhe dorëzimet e detyrës zhvillohen pa sallë.';
  return '';
}
export function examRows(rows,{group='',mode='',search=''}={}) {
  const normalize=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const words=normalize(search).trim().split(/\s+/).filter(Boolean);
  return rows.filter(row=>isExam(row)&&examDate(row.date)&&(!group||row.groupIds?.includes(group))&&(!mode||row.mode===mode)&&words.every(word=>normalize([row.title,row.titleEn,row.room,...row.groups||[],...row.teachers||[]].join(' ')).includes(word)))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.slots[0].start.localeCompare(b.slots[0].start)||a.title.localeCompare(b.title,'sq'));
}
