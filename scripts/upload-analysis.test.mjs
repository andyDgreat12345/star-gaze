import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openStreetContext} from '../lib/street-context.mjs';

test('tagged entrances, sidewalks and plazas use true geometries and access rules',()=>{
 const dir=mkdtempSync(join(tmpdir(),'star-gaze-osm-')),path=join(dir,'test.sqlite');
 const db=new DatabaseSync(path);db.exec('create table metadata(json);create table feature(id integer primary key,osm,tags,coords);create virtual table bounds using rtree(id,w,e,s,n)');
 db.prepare('insert into metadata values (?)').run(JSON.stringify({bbox:[0,0,2,2]}));
 function put(id,tags,c){
  db.prepare('insert into feature values(?,?,?,?)').run(id,'way/'+id,JSON.stringify(tags),JSON.stringify(c));
  db.prepare('insert into bounds values(?,?,?,?,?)').run(id,Math.min(...c.map(p=>p[0])),Math.max(...c.map(p=>p[0])),Math.min(...c.map(p=>p[1])),Math.max(...c.map(p=>p[1])));
 }
 put(1,{entrance:'main'},[[1,1]]);put(2,{entrance:'main',access:'private'},[[1.001,1]]);put(3,{highway:'footway',footway:'sidewalk'},[[.99,1.01],[1.01,1.01]]);
 put(4,{highway:'pedestrian',area:'yes'},[[1,1.02],[1.0002,1.02],[1.0002,1.021],[1,1.02]]);
 put(5,{highway:'pedestrian',area:'yes'},[[1,1.03],[1.001,1.03]]);put(6,{highway:'residential'},[[1,1.04],[1.001,1.04]]);db.close();
 const idx=openStreetContext(path);
 try{
  const sites=[1,1.01001,1.02,1.03,1.04].map(latitude=>({latitude,longitude:1,value:2}));
  const res=idx.match(sites);assert.deepEqual(res.candidates.map(c=>c.kind),['Entrance','Road edge','Pedestrian plaza','Pedestrian walkway','Residential street']);
  assert.ok(res.candidates[1].gap_m<2);assert.equal(res.distinct_features,5);
  assert.equal(idx.match([{latitude:1,longitude:1.001,value:1000}]).candidates.length,0);
  assert.equal(idx.match([{latitude:-3,longitude:1,value:4}]).covered_sites,0);
  assert.deepEqual(idx.match(sites,{latitude:1,longitude:1,radius:50}).candidates.map(c=>c.kind),['Entrance']);
 }finally{idx.close();rmSync(dir,{recursive:true,force:true});}
});
