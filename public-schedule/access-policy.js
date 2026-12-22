// Reading a timetable does not grant staff booking or approval privileges.
export const isUniversityEmail=email=>typeof email==='string'&&/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:student\.)?uni-pr\.edu$/i.test(email);
export const isScheduleAccount=user=>Boolean(user&&(user.emailVerified===true&&isUniversityEmail(user.email)||user.profile?.active===true&&['teacher','admin'].includes(user.profile.role)));
