import {readFile,writeFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {neighborhood} from '../app/atlas/street-model.js'
import centers from '../app/atlas/centers.json' with {type:'json'}
import tiles from '../app/atlas/tiles.json' with {type:'json'}
import {which,populationFrame,reg,sub} from '../app/atlas/data.js'
import {auditField} from '../app/engine/field-audit.mjs'
import assert from 'node:assert/strict'
const survey=auditField(await readFile(new URL('../app/reference.csv',import.meta.url),'utf8'),{deviceId:'reference',utcOffset:8})
const get=k=>tiles[k]?gunzipSync(Buffer.from(tiles[k],'base64')):null
const checks=[],failed=[]
for(const [name,rows] of [['regional',reg],['subdistricts',sub],['survey',null]]){
 const locations=rows?centers[name].slice(1):survey.sites.filter((x,i)=>process.argv.includes('--all')||i%24===0).map(s=>[s.longitude,s.latitude])
 for(let i=0;i<locations.length;i++){
  const start=locations[i],label=rows?rows.features[i].properties.en:'Survey '+i
  try{
   const m=await neighborhood(start,get,survey.sites)
   const {p,road,xy}=m.at(m.path.start)
   const inArea=rows?which(...xy,rows)===i+1:!!which(...xy)
   const stats={name,label,road:road.name,source:road.g,gap:Math.round(m.path.gap),length:Math.round(m.path.length),roofs:m.buildings.length,lights:m.lamps.length,trees:m.trees.length,neighbors:m.samples.length,inArea}
   assert.ok(m.buildings.length>0&&m.roads.length>0)
   assert(m.path.start>=0&&m.path.start<=m.path.length&&m.path.gap<=220)
   assert(Math.abs(m.path.gap-Math.hypot(...p))<.1)
   let obstructions=0
   for(let d=0;d<=m.path.length;d+=.6){
    const {p,xy}=m.at(d)
    assert(p.every(Number.isFinite))
    assert.equal(m.cellAt(xy)?.v,populationFrame.get(...xy)?.value)
    if(m.inside(p))obstructions++
   }
   stats.obstructions=obstructions
   assert(inArea)
   assert.equal(obstructions,0)
   checks.push(stats)
   if(!inArea||!m.buildings.length||obstructions||name==='regional')console.log(label,JSON.stringify(stats))
  }catch(e){failed.push([label,e.message]);console.log('FAIL',label,e.message,e.stack?.split('\n')[1])}
 }
}
const result={passed:!failed.length,checks,failed}
await writeFile(new URL('streets-report.json',import.meta.url),JSON.stringify(result,null,2))
console.log('Street paths',checks.length,'failures',failed.length)
assert(result.passed)
