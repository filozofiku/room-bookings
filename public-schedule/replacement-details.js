export const LESSON_TYPES = {lecture:'Ligjëratë',exercises:'Ushtrime'};
export const COURSE_TYPES = {obligatory:'Obligative',elective:'Zgjedhore'};

// Older make-up reservations have no classification; never infer one for them.
export function replacementDetails(booking) {
  if ((booking.eventType || booking.a) !== 'Zëvendësim i mësimit') return [];
  return [
    ['Lloji i mësimit',LESSON_TYPES[booking.lessonType]],
    ['Statusi i lëndës',COURSE_TYPES[booking.courseType]]
  ].filter(([,value])=>value);
}
