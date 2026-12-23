import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {gzipSync,inflateSync} from 'node:zlib';
import {openSkyglow,skyColor} from '../lib/skyglow.mjs';

test('regional precedence, missing cells, band isolation and RGBA tiles agree with the selected grid',async()=>{
 const base=await mkdtemp(path.join(tmpdir(),'stargaze-raster-'));
 try {
  const dir=path.join(base,'skyglow'),vnl=path.join(base,'vnl');
  await mkdir(dir);await mkdir(vnl);
  const world={west:-180,north:80,east:180,south:-40,width:6,height:2,step:60,nodata:-9999};
  const region={west:0,east:2,north:2,south:0,width:2,height:2,step:1,nodata:-9999};
  const pack=values=>gzipSync(Buffer.from(new Float32Array(values).buffer));
  await writeFile(path.join(dir,'grids.json'),JSON.stringify({world,shenzhen:region}));
  await writeFile(path.join(dir,'world.f32.gz'),pack(Array(12).fill(12)));
  await writeFile(path.join(dir,'shenzhen.f32.gz'),pack([0,3,11,-9999]));
  await writeFile(path.join(vnl,'grid.json'),JSON.stringify(region));
  await writeFile(path.join(vnl,'world-grid.json'),JSON.stringify(world));
  for(let year=2012;year<=2025;year++)await writeFile(path.join(vnl,'world-'+year+'.f32.gz'),pack(Array(12).fill(year-2010)));
  for(let year=2012;year<=2025;year++)await writeFile(path.join(vnl,year+'.f32.gz'),pack([year-2012,4,5,-9999]));
  const api=await openSkyglow(dir);
  assert.equal(api.sample(1.5,.5).millilux,0);
  assert.equal(api.sample(1.5,.5).modeled_total_zenith_mag_arcsec2,22);
  assert.ok(api.sample(.5,.5).modeled_total_zenith_mag_arcsec2<22);
  assert.equal(api.sample(.5,.5).millilux,11);
  assert.equal(api.sample(.5,1.5),null);
  assert.deepEqual(api.sample(1.5,1.5).cell_center,[1.5,1.5]);
  assert.equal(api.sample(30,20).lux,.012);
  assert.equal(api.sample(85,20),null);
  assert.equal(api.radiances(30,20)[2012],2);
  assert.equal(api.radianceGrid(30,20),'world');
  assert.equal(api.radiances(87,20),null);
  assert.equal(api.radiances(1.5,.5)[2012],0);
  assert.equal(api.radiances(1.5,.5)[2025],13);
  assert.equal(api.radiances(.5,1.5)[2025],null);
  const image=api.tile(0,0,0);
  assert.equal(image.toString('hex',0,8),'89504e470d0a1a0a');
  const size=image.readUInt32BE(33),pixels=inflateSync(image.subarray(41,41+size));
  assert.equal(pixels[4],0); // Web Mercator north edge is outside the input latitude range.
  assert.deepEqual([...pixels.subarray(115*1025+1+180*4,115*1025+5+180*4)],[...skyColor(12),255]);
  assert.notDeepEqual(api.tile(0,0,0,2025),image);
 }finally{await rm(base,{recursive:true,force:true});}
});
