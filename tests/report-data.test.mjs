import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reportBounds} from '../src/report-data.js';
test('server report bounds include the entire local day across daylight saving changes',()=>{
 const winter=reportBounds('2027-01-15','2027-01-15');assert.equal(winter.from.toISOString(),'2027-01-14T23:00:00.000Z');assert.equal(winter.until.toISOString(),'2027-01-15T23:00:00.000Z');
 assert.equal((reportBounds('2027-03-28','2027-03-28').until-reportBounds('2027-03-28','2027-03-28').from)/3600000,23);
 assert.equal((reportBounds('2027-10-31','2027-10-31').until-reportBounds('2027-10-31','2027-10-31').from)/3600000,25);
 assert.throws(()=>reportBounds('2027-02-29','2027-03-01'));assert.throws(()=>reportBounds('2027-03-01','2027-02-01'));
});
