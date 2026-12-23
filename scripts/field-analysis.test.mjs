import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeRow} from '../lib/science.mjs';
import {mergeObservations} from '../lib/observation-merge.mjs';
import {makeInsights} from '../lib/insights.mjs';

const bounds=[22.573,114.024,22.576,114.028];
const row=(dataset,day,minute,lux)=>({
 id:dataset+'-'+day+'-'+minute, dataset_ids:[dataset], device_id:'field-unit',
 timestamp:`2026-08-${day}T13:0${minute}:00Z`,latitude:22.574,longitude:114.025,
 lux,mapped:true,usable:true,flags:[],spectrum:[]
});
const repeat=[0,1,2].flatMap(m=>[row('first',14,m,4),row('second',15,m,8)]);
test('three separate acquisition minutes on each date detect a same-device 4 lx shift',()=>{
 const result=makeInsights(repeat,{bounds,filters:{utcOffset:8,hourStart:20,hourEnd:24}});
 assert.equal(result.changes.status,'screened');
 assert.equal(result.changes.candidates[0].delta,4);
 assert.equal(result.changes.candidates[0].percent,100);
});
test('a single campaign retains its own quality counts while public ground coverage guides fieldwork',()=>{
 const result=makeInsights(repeat,{bounds,filters:{dataset:'first'}});
 assert.equal(result.measurability.total,3);
 assert.equal(result.changes.status,'insufficient_data');
 assert.equal(result.next.evaluated,6);
 assert.equal(result.environment.lux.median,4);
});
test('saturation removes both new and previously stored readings from the usable set',()=>{
 const source=normalizeRow({timestamp:'2026-08-15T13:00:00Z',latitude:'22.574',longitude:'114.025',lux:'10',status:'POSSIBLE_SATURATION'});
 assert.equal(source.mapped,true);assert.equal(source.usable,false);
 const old={...row('first',15,0,10),flags:['device_status_POSSIBLE_SATURATION']};
 const [restored]=mergeObservations([old]);assert.equal(restored.usable,false);
 assert.equal(makeInsights([restored],{bounds}).environment.lux.count,0);
});
