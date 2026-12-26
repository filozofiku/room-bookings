export const LESSON_TYPES = {lecture:'Ligjëratë',exercises:'Ushtrime'};
export const COURSE_TYPES = {obligatory:'Obligative',elective:'Zgjedhore'};

// Older make-up reservations have no classification; never infer one for them.
export function replacementDetails(booking) {
  if (!['Zëvendësim i mësimit','Mësim'].includes(booking.eventType || booking.a)) return [];
  return [
    ['Lloji i mësimit',LESSON_TYPES[booking.lessonType]],
    ['Statusi i lëndës',COURSE_TYPES[booking.courseType]]
  ].filter(([,value])=>value);
}
