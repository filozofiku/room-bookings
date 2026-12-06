import {test} from 'node:test';
import assert from 'node:assert/strict';
import {availabilityModel,bookingConflicts,bookingAlternatives} from '../src/booking-availability.js';
import {SPECIAL_ROOMS} from '../src/booking-resources.js';
const periods=Array.from({length:8},(_,i)=>({id:`p${i+1}`,start:`${8+Math.floor(i/4)}:${String(i%4*15).padStart(2,'0')}`,end:`${8+Math.floor((i+1)/4)}:${String((i+1)%4*15).padStart(2,'0')}`}));
const booking={date:'2026-12-07',roomId:'r1',groupIds:['g1'],teacherIds:['t1'],periodIds:['p1','p2'],eventType:'Panel'};
const rooms=[{id:'r1'},{id:'r2'},{id:SPECIAL_ROOMS[0]}];
const model=options=>availabilityModel({date:booking.date,day:{bookingAllowed:true,fetActive:true},...options});
test('reports the exact busy periods for every selected resource and respects released classes',()=>{
 const m=model({busyKeys:['r1__p1','g1__p2','t1__p2','unselected__p1'],locks:{r1__p2:'other'}});
 assert.deepEqual(bookingConflicts(booking,m),[{resourceId:'g1',periodIds:['p2']},{resourceId:'t1',periodIds:['p2']},{resourceId:'r1',periodIds:['p1','p2']}]);
 const released=model({day:{fetActive:true,releasedKeys:['r1__p1']},busyKeys:['r1__p1'],locks:{r1__p1:'other'}});
 assert.equal(bookingConflicts(booking,released).length,1,'release never frees a dated reservation');
 assert.equal(bookingConflicts(booking,model({day:{fetActive:false},busyKeys:['r1__p1']})).length,0);
});
test('edits ignore only their own dated reservation locks and still respect teaching',()=>{
 const editing={id:'self',data:{date:booking.date}};
 assert.equal(bookingConflicts(booking,model({editing,locks:{r1__p1:'self'}})).length,0);
 assert.equal(bookingConflicts(booking,model({date:'2026-12-08',editing,locks:{r1__p1:'self'}})).length,1);
 assert.equal(bookingConflicts(booking,model({editing,locks:{r1__p1:'self',t1__p1:'other'},busyKeys:['g1__p1']})).length,2);
});
test('room alternatives require the teachers and groups to be free too',()=>{
 assert.deepEqual(bookingAlternatives(booking,model({busyKeys:['r1__p1']}),periods,rooms).rooms,rooms.slice(1));
 assert.deepEqual(bookingAlternatives(booking,model({busyKeys:['r1__p1','t1__p1']}),periods,rooms).rooms,[]);
 assert.deepEqual(bookingAlternatives({...booking,roomId:''},model({}),periods,rooms).rooms,[]);
});
test('next times retain duration and all resources, are later, and stay within the current day',()=>{
 const alternatives=bookingAlternatives(booking,model({busyKeys:['r1__p1','t1__p2','g1__p3']}),periods,rooms);
 assert.deepEqual(alternatives.times,[['p4','p5'],['p5','p6'],['p6','p7']]);
 const last={...booking,periodIds:['p7','p8']};
 assert.deepEqual(bookingAlternatives(last,model({}),periods,rooms).times,[]);
 const gap=periods.map(p=>({...p}));gap[2].start='08:35';
 assert(!bookingAlternatives(booking,model({}),gap,rooms).times.some(ids=>ids.includes('p2')&&ids.includes('p3')));
});
test('alternatives respect closed days and restricted make-up rooms',()=>{
 const makeup={...booking,eventType:'Zëvendësim i mësimit'};
 assert.deepEqual(bookingAlternatives(makeup,model({}),periods,rooms).rooms,[rooms[1]]);
 assert.deepEqual(bookingAlternatives(makeup,model({}),periods,rooms,true).rooms,rooms.slice(1));
 assert.deepEqual(bookingAlternatives(booking,model({day:{bookingAllowed:false}}),periods,rooms),{rooms:[],times:[]});
});
