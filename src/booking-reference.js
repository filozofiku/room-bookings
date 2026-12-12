const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,150}$/.test(id);
export const requestReference=id=>valid(id)?'K-'+id:'';
export const reservationReference=id=>valid(id)?'R-'+id:'';
export function referenceId(value){return typeof value==='string'&&/^[KR]-[A-Za-z0-9_-]{1,150}$/.test(value)?value.slice(2):null;}
export function requestLink(id){return 'https://filozofiku.github.io/room-bookings/?section=requests&request='+encodeURIComponent(id);}
