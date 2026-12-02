import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {indiaDate,parseIndia,weekStart,makeOccurrences,postStatus,demoData,sortPosts} from '../src/model.js';

const now = new Date('2026-12-02T09:00:00Z');
const input = {title:' Mobility ', caption:' Caption ', format:'Reel', channels:['instagram','facebook'], schedule:true, when:'2026-12-03T10:00'};
const build = (fields={},date=now) => {
  let count=0;
  return makeOccurrences({...input,...fields},date,()=>String(++count));
};

test('converts and validates IST dates including UTC midnight and invalid calendar days',()=>{
  assert.equal(parseIndia(input.when).toISOString(),'2026-12-03T04:30:00.000Z');
  assert.equal(indiaDate(new Date('2026-12-02T19:30:00Z')),'2026-12-03T01:00');
  assert.throws(()=>parseIndia('2026-02-30T10:00'),/valid date/);
  assert.equal(new Date(weekStart(now)).toISOString(),'2026-11-29T18:30:00.000Z');
});
test('creates a series with distinct IDs, shared asset and fixed IST time',()=>{
  const result=build({repeatDays:7,count:3,media_id:'asset'});
  assert.deepEqual(result.map(p=>p.scheduled_at), ['2026-12-03T04:30:00.000Z','2026-12-10T04:30:00.000Z','2026-12-17T04:30:00.000Z']);
  assert.equal(new Set(result.map(p=>p.id)).size,3);
  assert.equal(new Set(result.map(p=>p.series_id)).size,1);
  assert.ok(result.every(p=>p.title==='Mobility'&&p.media_id==='asset'));
});
test('rejects invalid schedules and supports a draft without a destination',()=>{
  assert.throws(()=>build({channels:[]}),/at least one/);
  assert.throws(()=>build({channels:['unknown']}),/supported/);
  assert.throws(()=>build({repeatDays:1,count:31}),/30 occurrences/);
  assert.throws(()=>build({when:'2026-12-01T10:00'}),/future/);
  const [draft]=build({schedule:false,channels:[]});
  assert.equal(postStatus(draft),'Draft');
});
test('edits a historical occurrence and calculates partial and final status',()=>{
  const [post]=build();
  const historical = new Date('2027-01-01T00:00:00Z');
  const [partial]=build({edit:{...post,results:{instagram:'Published'}}},historical);
  assert.equal(partial.id,post.id);
  assert.equal(postStatus(partial),'Scheduled');
  assert.equal(postStatus({...partial,results:{...partial.results,facebook:'Failed'}}),'Failed');
  assert.equal(postStatus({...partial,results:{...partial.results,facebook:'Published'}}),'Published');
  assert.throws(()=>build({edit:partial,when:'2026-12-04T10:00'},historical),/future/);
});
test('sample assets and calendar include all queue states',()=>{
  const {posts,media}=demoData(now);
  assert.equal(posts.length,7);
  assert.equal(media.length,4);
  assert.deepEqual(new Set(sortPosts(posts).map(postStatus)),new Set(['Draft','Scheduled','Published','Failed']));
  assert.ok(posts.every(post=>media.some(item=>item.id===post.media_id)));
});
