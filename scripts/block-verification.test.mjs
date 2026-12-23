import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {freezeBlock,importReferences,blockReport,parkedTest,hash,referenceColumns} from '../lib/block-verification.mjs';
const example=JSON.parse(fs.readFileSync(new URL('../data/block-example.json',import.meta.url)));
const f=example.frozen,raw=fs.readFileSync(new URL('../data/reference.csv',import.meta.url),'utf8'),c=f.checkpoints[0];
function meter(check=c,update={}){
 return {checkpoint_id:check.id,timestamp:check.pass_times_utc[0],latitude:check.latitude,longitude:check.longitude,lux:2,meter_id:'reference',calibration_ref:'certificate',height_m:1.5,orientation:'upward_horizontal',...update};
}
const csv=rows=>[referenceColumns,...rows.map(r=>referenceColumns.map(k=>r[k]))].map(r=>r.join(',')).join('\n');
test('frozen fixture fingerprints match actual source and reproduce every grid cell and checkpoint',()=>{
 assert.equal(hash(raw),f.campaign.csv_sha256);assert.equal(hash(JSON.stringify(f)),example.digest);
 const d={...f.campaign,source_type:'field_sensor',utc_offset:8},p={...f,...f.filters,...f.acquisition,...f.matching,checkpoints:f.checkpoints};
 assert.deepEqual(freezeBlock(d,raw,p,f.frozen_at),example);
 assert.deepEqual(f.checkpoints.map(c=>c.prediction.support_class??'unsupported'),['street','frontage','perimeter','street','unsupported']);
 assert.throws(()=>freezeBlock(d,raw,{...p,date:'1999-01-01'}),/support/);
 assert.throws(()=>freezeBlock(d,raw,{...p,checkpoints:[c,c]}),/unique/);
});
test('zero lux, duplicate retry, conflict detection, independent ID, blank and nonzoned values',()=>{
 const row=meter(c,{lux:0}),records=importReferences(f,csv([row]));
 assert.equal(records[0].reading.lux,0);assert.deepEqual(importReferences(f,csv([row]),records),records);
 assert.throws(()=>importReferences(f,csv([meter()]),records),/conflicting/);
 for(const bad of [{meter_id:f.campaign.device_id},{lux:''},{lux:-1},{timestamp:'2026-08-15T21:00:00'},{calibration_ref:''},{checkpoint_id:'unknown'}]){
  assert.throws(()=>importReferences(f,csv([row,meter(c,bad)]),records));
 }
 assert.equal(records.length,1);
});
test('mismatched references remain auditable without contributing to matched scores',()=>{
 const records=importReferences(f,csv([meter(c,{timestamp:'2031-02-01T02:00:00Z',latitude:c.latitude+.01,orientation:'tilted',height_m:3})]));
 assert.equal(records[0].reasons.length,4);const r=blockReport(f,records);
 assert.equal(r.overall.count,0);assert.equal(r.overall.mae_lx,null);assert.equal(r.excluded,1);assert.equal(r.visits[0].reason,'Repeat reference measurement');
});
test('one median per checkpoint, classes and ranked discrepancy ahead of a coverage gap',()=>{
 const p=f.checkpoints[2],records=importReferences(f,csv([meter(),meter(c,{meter_id:'second',lux:4}),meter(p,{lux:0})]));
 const r=blockReport(f,records);assert.equal(r.overall.count,2);assert.equal(r.points[0].reference_lx,3);assert.equal(r.classes.frontage.count,0);
 assert.equal(r.visits[0].id,p.id);assert.equal(r.visits[0].reason,'Repeat large discrepancy');
 assert.ok(r.visits.find(x=>x.id==='E').reason==='Extend the drive');
 assert.equal(r.overall.mae_lx,(Math.abs(c.prediction.value-3)+p.prediction.value)/2);
});
const time=i=>new Date(Date.UTC(2026,7,15,13,0,i*2)).toISOString();
const values=[1,1,1,1,15,1,1,1,1,9,9,9,9,1,1,1,12,1,1,1,1];
const track=(moving=false)=>'timestamp,latitude,longitude,lux\n'+values.map((v,i)=>[time(i),22+(moving?i*.00007:0),114,v].join(',')).join('\n');
const windows=list=>'start,end,state\n'+list.map(([a,b,s])=>[time(a),time(b),s].join(',')).join('\n');
test('parked screen scores labeled windows, catches false alarms and sustained misses, and marks inadequate coverage',()=>{
 const log=windows([[0,2,'off'],[3,5,'on'],[5,9,'off'],[9,13,'on'],[13,18,'off'],[29,30,'on']]);
 const result=parkedTest(track(),log);assert.deepEqual(result.counts,{detected:1,missed:1,false_alarm:1,clear:1,unscored:2});
 assert.throws(()=>parkedTest(track(true),log),/moves/);
 assert.throws(()=>parkedTest(track(),windows([[3,7,'on'],[6,9,'off']])),/overlap/);
 assert.throws(()=>parkedTest(track(),windows([[60,65,'on'],[65,70,'off']])),/overlap/);
});
