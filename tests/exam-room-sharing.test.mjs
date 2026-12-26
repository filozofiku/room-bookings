import {test} from 'node:test';
import assert from 'node:assert/strict';
import {changeOccupancy,sharedDay,occupancyConflict,examSessionKey} from '../src/booking-occupancy.js';
import {availabilityModel,bookingConflicts} from '../src/booking-availability.js';
const exam={date:'2027-01-15',ownerUid:'a',roomId:'r1',teacherIds:['t1'],groupIds:['eg_01'],periodIds:['p1','p2'],eventType:'Provim',mode:'physical'};
test('shared physical exams require the same owner and room, and still protect daily groups',()=>{
 const one=changeOccupancy(sharedDay(),'one',null,exam),two={...exam,groupIds:['eg_02'],periodIds:['p2','p3']};
 assert.equal(occupancyConflict(two,one),'');assert.match(occupancyConflict({...two,ownerUid:'b'},one),/Salla/);
 assert.match(occupancyConflict({...two,roomId:'r2'},one),/Mësimdhënësi/);
 assert.match(occupancyConflict({...two,groupIds:['eg_01'],periodIds:['p4']},one),/tashmë një provim/);
 const state=changeOccupancy(one,'two',null,two);assert.equal(Object.keys(state.examRooms[examSessionKey(exam)].bookings).length,2);
 const model=availabilityModel({date:exam.date,day:{bookingAllowed:true,fetActive:false},locks:one.bookings,occupancy:one,booking:two});
 assert.deepEqual(bookingConflicts(two,model),[]);assert.equal(bookingConflicts({...two,ownerUid:'b'},model).length,2);
});
test('cancellation and edits retain every remaining shared room and teacher period',()=>{
 const second={...exam,groupIds:['eg_02'],periodIds:['p2','p3']};let day=changeOccupancy(changeOccupancy(sharedDay(),'one',null,exam),'two',null,second);
 day=changeOccupancy(day,'one',exam,null);assert.equal(day.examBusy[examSessionKey(exam)],'r1__p2|r1__p3|t1__p2|t1__p3');
 assert.equal(occupancyConflict({...exam,ownerUid:'b',groupIds:['eg_03'],periodIds:['p1']},day),'','another user may book non-overlapping periods in the same room');
 assert.match(occupancyConflict({...exam,ownerUid:'b',groupIds:['eg_03']},day),/Salla/);
 const later={...second,periodIds:['p4']};day=changeOccupancy(day,'two',second,later);
 assert.equal(occupancyConflict({...exam,ownerUid:'b',groupIds:['eg_03']},day),'');day=changeOccupancy(day,'two',later,null);assert.deepEqual(day.examRooms,{});assert.deepEqual(day.examBusy,{});
});
test('different owners can use the same room at different times, while ordinary and online activities remain exclusive',()=>{
 let day=changeOccupancy(sharedDay(),'a',null,exam);const other={...exam,ownerUid:'b',groupIds:['eg_02'],periodIds:['p3']};day=changeOccupancy(day,'b',null,other);assert.equal(Object.keys(day.examRooms).length,2);
 for(const booking of [{...exam,eventType:'Panel',groupIds:[]},{...exam,mode:'online',roomId:'',groupIds:['eg_03']}])assert.notEqual(occupancyConflict(booking,day),'');
 day=changeOccupancy(day,'a',exam,null);assert.match(occupancyConflict({...exam,ownerUid:'c',groupIds:['eg_03'],periodIds:['p3']},day),/Salla/);
});
test('timetable reconciliation preserves shared exam occupancy and rejects foreign overlaps',async()=>{
 const {reconcileReservations}=await import('../scripts/csv-resource-schedule.mjs');
 const calendar=new Map([[exam.date,{fetActive:false}]]),weekly=Array.from({length:7},()=>({busyKeys:[]})),existing=new Map([[exam.date,sharedDay()]]);
 const second={...exam,groupIds:['eg_02']};const rows=[{id:'one',data:exam},{id:'two',data:second}];
 const result=reconcileReservations(rows,calendar,weekly,existing);assert.equal(Object.keys(result.days.get(exam.date).examRooms[examSessionKey(exam)].bookings).length,2);
 assert.throws(()=>reconcileReservations([rows[0],{id:'foreign',data:{...second,ownerUid:'b'}}],calendar,weekly,existing),/Reservations overlap/);
});
test('valid claim and index ordering does not prevent cancellation or alter another session',()=>{
 const other={...exam,ownerUid:'b',teacherIds:['t2'],groupIds:['eg_02'],periodIds:['p3','p4']};let day=changeOccupancy(changeOccupancy(sharedDay(),'one',null,exam),'other',null,other);
 const own=examSessionKey(exam),foreign=examSessionKey(other);day.examRooms[own].bookings.one=day.examRooms[own].bookings.one.split('|').reverse().join('|');day.examBusy[foreign]=day.examBusy[foreign].split('|').reverse().join('|');const preserved=day.examBusy[foreign];
 day=changeOccupancy(day,'one',exam,null);assert.equal(day.examBusy[foreign],preserved);assert.equal(day.examRooms[own],undefined);
});

test('assignment submissions retain teachers without occupying their time; groups remain protected',()=>{
 const submission={...exam,roomId:'',mode:'submission',groupIds:['eg_02'],periodIds:['p3']};
 let day=changeOccupancy(changeOccupancy(sharedDay(),'physical',null,exam),'submission',null,submission);
 const overlapping={...submission,periodIds:['p1']};
 day=changeOccupancy(day,'submission',submission,overlapping);
 assert.equal(day.bookings.t1__p1,undefined);
 assert.equal(day.examBusy[examSessionKey(exam)],'r1__p1|r1__p2|t1__p1|t1__p2');
 assert.equal(occupancyConflict(overlapping,{...day,bookings:{}}),'');
 const model=availabilityModel({date:exam.date,day:{bookingAllowed:true,fetActive:true},locks:day.bookings,occupancy:day,booking:overlapping,editing:{id:'submission',data:overlapping},busyKeys:['t1__p1']});
 assert.deepEqual(bookingConflicts(overlapping,model),[]);
 assert.match(occupancyConflict({...overlapping,periodIds:['p4']},day),/tashmë një provim/);
 assert.match(occupancyConflict({...overlapping,mode:'online',groupIds:['eg_03']},day),/Mësimdhënësi/);
 assert.match(occupancyConflict({...exam,ownerUid:'b',teacherIds:['t2'],groupIds:['eg_03']},day),/Salla/);
 const remaining=changeOccupancy(day,'submission',overlapping,null);
 assert.deepEqual(remaining.examBusy,day.examBusy);assert.deepEqual(remaining.examRooms,day.examRooms);
 assert.deepEqual(submission.teacherIds,['t1']);
 // Existing v1 days must be read and reconstructed with their original locks.
 const legacy={...sharedDay(),examRoomStorage:'sessions-v1'};
 const old=changeOccupancy(legacy,'submission',null,submission);
 assert.equal(old.bookings.t1__p3,'submission');assert.match(occupancyConflict({...overlapping,groupIds:['eg_03'],periodIds:['p3']},old),/Mësimdhënësi/);
});
