// Author-provided translations fall back independently to the Albanian text.
export function bookingText(booking, language = 'sq') {
  return {
    title: language === 'en' && booking.titleEn?.trim() ? booking.titleEn : booking.title ?? booking.t ?? '',
    description: language === 'en' && booking.descriptionEn?.trim() ? booking.descriptionEn : booking.description || ''
  };
}
export {localDate} from './dates.js';
import {formatDateTime} from './dates.js';
import {EXAM_GROUPS,isExam} from './exams.js';
export {replacementDetails} from './replacement-details.js';
export function bookingRows(bookings, rooms, periods, catalog = {}) {
  return bookings.map(booking => {
    const room = rooms.find(r => r.id === booking.roomId);
    const slots = booking.periodIds?.map(id => periods.find(p => p.id === id));
    if ((booking.roomId && !room) || !slots?.length || slots.some(p => !p || !/^\d{2}:\d{2}$/.test(p.start) || !/^\d{2}:\d{2}$/.test(p.end))) {
      throw new Error('Rezervimet nuk përputhen me sallat ose orët.');
    }
    const groupCatalog=isExam(booking)?EXAM_GROUPS:catalog.groups;
    return {...booking, room: room?.name || '', groups:booking.eventType==='Mësim'?[booking.cohortName]:(booking.groupIds || []).map(id=>groupCatalog?.[id] || id), groupNames:(booking.groupIds || []).map(id=>isExam(booking)?EXAM_GROUPS[id]||id:catalog.groupNames?.[id] || catalog.groups?.[id] || id), teachers:(booking.teacherIds || []).map(id=>catalog.teachers?.[id] || id), slots: slots.sort((a,b) => a.start.localeCompare(b.start))};
  }).sort((a,b) => a.slots[0].start.localeCompare(b.slots[0].start) || a.room.localeCompare(b.room));
}
export function overlaps(booking, roomName, start, end) {
  return booking.room === roomName && booking.slots.some(p => p.start < end && p.end > start);
}
export function dayIndex(days, weekday) {
  const names = [['e diel','sunday'],['e hene','monday'],['e marte','tuesday'],['e merkure','wednesday'],['e enjte','thursday'],['e premte','friday'],['e shtune','saturday']];
  return days.findIndex(day => names[Number(weekday)]?.includes(day.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()));
}

export function weekDates(date) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return Array.from({length:7}, (_,i) => {
    const next = new Date(day);
    next.setUTCDate(day.getUTCDate()+i);
    return next.toISOString().slice(0,10);
  });
}
export function reservationEvents(rows, room, dates, days, times, kind = 'rooms') {
  return rows.filter(b => (['reservations','other'].includes(kind) ? true : kind === 'rooms' ? b.room === room : kind === 'teachers' ? b.teachers?.includes(room) : b.groupNames?.includes(room) || b.groups?.includes(room)) && dates.includes(b.date)).flatMap(b => {
    const runs = [];
    for (const slot of b.slots) {
      const last = runs.at(-1);
      if (last && last.end === slot.start) last.end = slot.end;
      else runs.push({...slot});
    }
    return runs.map(run => {
      const s = times.indexOf(run.start), e = times.indexOf(run.end);
      if (s < 0 || e <= s) throw Error('Orët e rezervimit nuk përputhen me orarin zyrtar.');
      return {id:b.id,d:dayIndex(days,new Date(`${b.date}T12:00:00Z`).getUTCDay()),s,e,
        t:b.title,r:b.room || 'Pa sallë',a:b.eventType || 'Rezervim',g:b.groups?.join(', ') || 'Pa grup të studentëve',p:b.teachers?.join(', ') || 'Pa mësimdhënës',booking:true,groupIds:b.groupIds||[],isPublic:b.isPublic===true,date:b.date,mode:b.mode,onlineUrl:b.onlineUrl,description:b.description,
        titleEn:b.titleEn,descriptionEn:b.descriptionEn,
        lessonType:b.lessonType,courseType:b.courseType,classMove:b.classMove,
        creatorName:b.creatorName || 'Emri nuk është i disponueshëm',createdAt:b.createdAt};
    });
  });
}
export function bookingTimestamp(value, locale = 'sq-AL') {
  return formatDateTime(value,locale,'Koha nuk është e disponueshme');
}

// Reuse non-overlapping lanes and keep card widths consistent throughout a day.
export function eventLanes(events) {
  const result = new Map();
  const ends = [];
  for (const event of [...events].sort((a,b)=>a.s-b.s || b.e-a.e)) {
    let lane=ends.findIndex(end=>end<=event.s);
    if(lane<0)lane=ends.length;
    ends[lane]=event.e;
    result.set(event,{lane,count:0});
  }
  for (const layout of result.values()) layout.count=ends.length;
  return result;
}

export const EVENT_CATEGORY_LABELS = {
  lecture:'Ligjërata obligative',
  exercise:'Ushtrime obligative',
  elective:'Lëndë zgjedhore',
  'public-reservation':'Rezervime në emailin javor',
  'private-reservation':'Rezervime pa email javor'
};
export function eventCategory(event) {
  if(event.booking&&(event.eventType||event.a)==='Mësim')return event.courseType==='elective'?'elective':event.lessonType==='exercises'?'exercise':'lecture';
  if(event.booking)return event.isPublic===true?'public-reservation':'private-reservation';
  const tags=(event.a||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  if(tags.includes('zgjedh'))return 'elective';
  return tags.includes('ushtrim')?'exercise':'lecture';
}
