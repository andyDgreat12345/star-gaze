import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {normalizeRow,parseCSV} from '../lib/science.mjs';
import {screenField,fieldSites,fieldIndex,validateField,fieldGrid} from '../lib/field-gradient.mjs';
import {compareCounts,countHeader} from '../lib/activity.mjs';
const catalogs=[{id:'A',source_type:'field_sensor'},{id:'B',source_type:'public_reference'}];
function sample(lux,i){return {lux,latitude:22.59,longitude:114+i*.00021,timestamp:new Date(Date.UTC(2026,7,15,13,0,i*2)).toISOString(),mapped:true,usable:true,dataset_ids:['A'],device_id:'one'};}
const run=values=>values.map(sample);
const statuses=rows=>screenField(rows,catalogs).map(r=>r.ambient_status);
test('screen preserves originals and sustained transitions and flags one or two bracketed peaks',()=>{
 for(const peak of [[24],[24,19],[24,19,24]]){
  const rows=run([1,1,...peak,1,1]);
  assert.equal(statuses(rows).filter(s=>s==='possible_transient').length,peak.length<=2?peak.length:0);
  assert.equal(rows[2].lux,24);assert.equal(rows[2].ambient_status,undefined);
 }
 for(const change of [{device_id:'two'},{dataset_ids:['B']},{timestamp:'2026-08-16T12:00:00Z'},{usable:false},{latitude:23}]){
  const rows=run([1,1,24,1,1]);Object.assign(rows[2],change);assert.ok(!statuses(rows).includes('possible_transient'));
 }
});
test('local value is supported, continuous, repeat-density robust, and masked away from the route',()=>{
 const rows=screenField(run([1,2,3,4,5,6]),catalogs);
 const sites=fieldSites(rows),model=fieldIndex(sites);
 assert.deepEqual(fieldSites([...rows,...rows]).map(s=>s.value),sites.map(s=>s.value));
 const a=model.estimate(rows[2]);assert.ok(a.supported&&a.value>2&&a.value<4);
 assert.ok(Math.abs(model.estimate({...rows[2],latitude:rows[2].latitude+.000001}).value-a.value)<.02);
 assert.equal(model.estimate({latitude:23,longitude:115}).supported,false);
 assert.equal(fieldIndex(sites.slice(0,2)).estimate(rows[0]).supported,false);
 assert.ok(fieldGrid(sites).every(f=>f.properties.support_cells>=3&&f.properties.nearest_m<=60));
});
test('supplied field CSV preserves all source rows and yields reproducible screened estimates',()=>{
 const raw=parseCSV(fs.readFileSync(new URL('../data/reference.csv',import.meta.url),'utf8'));
 const rows=screenField(raw.map(x=>({...normalizeRow(x),device_id:'one',dataset_ids:['A']})),catalogs);
 assert.equal(rows.length,567);assert.equal(rows.filter(r=>r.mapped).length,508);
 assert.equal(rows.filter(r=>r.ambient_status==='possible_transient').length,22);
 assert.equal(rows.filter(r=>r.ambient_status==='eligible').length,460);
 const sites=fieldSites(rows),check=validateField(sites);assert.equal(check.sites,309);assert.equal(check.tested,251);
 assert.ok(Math.abs(check.mae_lux-5.9041)<.001);assert.equal(fieldGrid(sites).length,2487);
});
test('independent counts match in space and time, reject invalid input and require ten varying sites',()=>{
 const rows=screenField(run(Array.from({length:12},(_,i)=>i+1)),catalogs);
 const counts=rows.map((r,i)=>[r.timestamp,r.latitude,r.longitude,20+i,5].join(','));
 const runCsv=list=>compareCounts([countHeader,...list].join('\n'),rows);
 assert.equal(runCsv(counts).rho,1);
 assert.equal(runCsv(counts.slice(0,4)).rho,null);
 assert.equal(runCsv([...counts,counts[0]]).duplicates,1);
 assert.equal(runCsv(counts.map(c=>c.replace('2026','2025'))).matched,0);
 assert.equal(runCsv(counts.map(c=>c.replace(/,\d+,5$/,',10,5'))).rho,null);
 assert.throws(()=>runCsv([counts[0].replace('Z','')]),/row 2/);
});
test('a survey around a block supports an outdoor estimate and a one-sided drive leaves the far side blank',()=>{
 const around=Array.from({length:12},(_,i)=>{const a=2*Math.PI*i/12;return {latitude:22+145*Math.sin(a)/111195,longitude:114+145*Math.cos(a)/(111195*Math.cos(22*Math.PI/180)),value:5,samples:1};});
 const p={latitude:22,longitude:114};
 assert.equal(fieldIndex(around).estimate(p).supported,false);
 const area=fieldIndex(around,true).estimate(p);assert.equal(area.support_class,'perimeter');assert.ok(Math.abs(area.value-5)<1e-9);
 assert.equal(fieldIndex(around.slice(0,6),true).estimate(p).supported,false);
 assert.equal(fieldIndex(around,true).estimate({latitude:22.01,longitude:114}).supported,false);
});
