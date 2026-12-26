import {occupancyLocks,omitOccupancy,occupancyBooking} from './booking-occupancy.js';
import {resourceIds, restrictedMakeupRoom} from './booking-resources.js';
import {MAX_PERIODS} from './booking-ui.js';
import {examDayKeys} from '../public-schedule/exams.js';

// The advisory check uses the same locks and released-class keys as saving.
// Only the reservation being edited is excluded, and only on its original date.
export function availabilityModel({date, day, locks = {}, busyKeys = [], editing, moving, occupancy, booking}) {
  const released = new Set([...(day?.releasedKeys||[]),...(moving&&moving.originalDate===date?moving.lesson.keys:[])]);
  const busy = new Set(day?.fetActive ? busyKeys.filter(key => !released.has(key)) : []);
  for (const [key, owner] of Object.entries(locks)) {
    if (!editing || editing.data.date !== date || owner !== editing.id) busy.add(key);
  }
  const current=editing?.data.date===date?omitOccupancy(occupancy||{bookings:locks},editing.id):occupancy;
  const exclusiveBusy=new Set(busy);
  for(const key of Object.keys(occupancyLocks({...current,bookings:{}},booking)))busy.add(key);
  return {day,busy,exclusiveBusy,occupancy:current};
}

export function bookingConflicts(booking, model) {
  const busy=new Set([...model.exclusiveBusy||model.busy,...Object.keys(occupancyLocks({...model.occupancy,bookings:{}},booking))]);
  return resourceIds(occupancyBooking(booking,model.occupancy)).flatMap(resourceId => {
    const periodIds = booking.periodIds.filter(id => busy.has(`${resourceId}__${id}`));
    const daily=examDayKeys(booking).includes(`${resourceId}__exam_day`)&&busy.has(`${resourceId}__exam_day`);
    return periodIds.length||daily ? [{resourceId, periodIds, ...(daily?{daily:true}:{})}] : [];
  });
}

const minutes = value => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };

export function bookingAlternatives(booking, model, periods, rooms, elevated = false) {
  const result = {rooms: [], times: []};
  if (!model.day?.bookingAllowed || !booking.periodIds.length || booking.periodIds.length > MAX_PERIODS) return result;
  const free = candidate => !restrictedMakeupRoom(candidate, elevated) && !bookingConflicts(candidate, model).length;
  if (booking.roomId) result.rooms = rooms.filter(room => room.id !== booking.roomId && free({...booking, roomId: room.id})).slice(0, 3);
  const start = periods.findIndex(p => p.id === booking.periodIds[0]);
  const end = periods.findIndex(p => p.id === booking.periodIds.at(-1));
  if (start < 0 || end < start) return result;
  const duration = minutes(periods[end].end) - minutes(periods[start].start);
  // Keep the requested duration and resources; never silently move to another day.
  for (let i = start + 1; i < periods.length && result.times.length < 3; i++) {
    for (let j = i; j < Math.min(periods.length, i + MAX_PERIODS); j++) {
      if (j > i && periods[j - 1].end !== periods[j].start) break;
      const length = minutes(periods[j].end) - minutes(periods[i].start);
      if (length > duration) break;
      const periodIds = periods.slice(i, j + 1).map(p => p.id);
      if (length === duration && free({...booking, periodIds})) result.times.push(periodIds);
    }
  }
  return result;
}
