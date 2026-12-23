// Check an editable scene's district.json against the actual reference CSV and
// the native WorldPop grid cells. No network or running server is required.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {normalizeRow,parseCSV} from '../lib/science.mjs';
import {screenField,fieldSites} from '../lib/field-gradient.mjs';
if(!process.argv[2])throw Error('Provide the scene district.json as the first argument.');
const {samples,pop,buildings}=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const [south,west,north,east]=pop.bounds;
assert.equal(pop.values.length,pop.rows);
assert(pop.values.every(row=>row.length===pop.cols));
const rows=parseCSV(fs.readFileSync(new URL('../data/reference.csv',import.meta.url),'utf8'));
const screened=screenField(rows.map(r=>({...normalizeRow(r),device_id:'meter',dataset_ids:['survey']})),[{id:'survey',source_type:'field_sensor'}]);
const sites=fieldSites(screened);
const used=new Set(),cells=new Map();
let total=0,distance=0;
const close=(a,b,t)=>assert(Math.abs(a-b)<=t,`${a} and ${b} differ by more than ${t}`);
for(const [i,point] of samples.entries()){
 const origin=sites.find(s=>s.key===point.key);
 assert(origin,'Unmatched key '+point.key);
 assert(!used.has(point.key),'Duplicated key '+point.key);used.add(point.key);
 assert.equal(origin.samples,point.n);total+=point.n;
 close(origin.latitude,point.lat,0.00000051);
 close(origin.longitude,point.lon,0.00000051);
 close(origin.value,point.lux,0.000051);
 const row=Math.floor((north-point.lat)*pop.rows/(north-south));
 const col=Math.floor((point.lon-west)*pop.cols/(east-west));
 assert.equal(row,point.row);assert.equal(col,point.col);
 const estimate=pop.values[row][col];
 assert(estimate===null || (Number.isFinite(estimate)&&estimate>=0));
 cells.set(row+','+col,estimate);
 if(i>0)distance+=Math.hypot(point.x-samples[i-1].x,point.z-samples[i-1].z);
 close(distance,point.d,0.12);
}
assert(buildings.every(b=>b.p.length>=3&&Number.isFinite(b.h)&&b.h>b.base));
console.log(JSON.stringify({passed:true,sourceRows:rows.length,eligible:screened.filter(r=>r.ambient_status==='eligible').length,sites:sites.length,selectedReadings:total,selectedSites:used.size,routeMeters:+distance.toFixed(2),nativePopulationCells:cells.size,missingPopulation:[...cells.values()].filter(x=>x==null).length,buildings:buildings.length},null,2));
