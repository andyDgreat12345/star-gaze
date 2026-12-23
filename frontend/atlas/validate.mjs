// Run with Node 24 against the prepared, redistributable Shenzhen package.
import {readFile,writeFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {nightly,dayFrames,inspectFrame,annualFrame,which,sub,reg,meta,populationFrame,populationMeta} from '../app/atlas/data.js'
import {cityPriorities} from '../app/atlas/priorities.js'
import {auditField} from '../app/engine/field-audit.mjs'
import route from '../app/district.json' with {type:'json'}
import centers from '../app/atlas/centers.json' with {type:'json'}
import tiles from '../app/atlas/tiles.json' with {type:'json'}
const findings=[]
const verify=(v,why)=>{assert.ok(v,why);findings.push(why)}
const sum=(a,key)=>a.reduce((s,r)=>s+r[key],0)
const survey=auditField(await readFile(new URL('../app/reference.csv',import.meta.url),'utf8'),{deviceId:'reference',utcOffset:8})
const nights=nightly.map(n=>inspectFrame(n))
verify([nightly,dayFrames].every(a=>a.length>=1&&a.every((item,i)=>!i||a[i-1].date>item.date)),'No duplicate or incorrectly sorted scene dates')
const sources=meta['satellite-sources'].assets
verify([...nightly,...dayFrames].every(v=>sources.filter(f=>f.date===v.date&&f.layer===v.layer&&/^[a-f0-9]{64}$/.test(f.sha256)).length===2),'Both source tiles are recorded for every saved date and layer')
verify(nights.every(f=>f.regs[0].count>=.95*f.regs[0].available&&f.regs[0].bright>0&&f.regs[0].share<100),'Each saved VIIRS pass has at least 95% valid city coverage')
verify(reg.features.length===10&&sub.features.length===74&&sub.features.every(f=>reg.features.some(r=>r.id===f.properties.parent)),'10 regions and 74 subdistricts linked to their parents')
verify(reg.features.every(f=>which(...centers.regional[f.id])===f.id)&&sub.features.every(f=>which(...centers.subdistricts[f.id],sub)===f.id&&which(...centers.subdistricts[f.id])===f.properties.parent),'84 building targets are inside both the target area and its parent')
for(const f of [...nights,annualFrame()]){
 const fine=f.subs.slice(1)
 for(const name of ['count','available','bright'])assert.equal(f.regs[0][name],sum(f.regs.slice(1),name))
 assert.ok(fine.every(i=>i.count>0&&i.count<=i.available&&i.bright<=i.count))
 assert.ok(sum(fine,'available')<=f.regs[0].available&&sum(fine,'available')>=.99*f.regs[0].available)
}
findings.push('City count, valid coverage and bright pixels reconcile to the ten regional totals for all dates and the annual grid')
const population=populationMeta.stats.regional[0]
verify(['valid','total','residents'].every(k=>Math.abs(sum(populationMeta.stats.regional.slice(1),k)-population[k])<=1),'Regional population totals agree with the citywide clip within rounding')
verify(survey.sites.length===309&&survey.sites.every(s=>which(s.longitude,s.latitude)),'All 309 survey cells fall inside Shenzhen')
const matched=route.samples.map(p=>Math.abs(populationFrame.get(p.lon,p.lat)?.value-route.pop.values[p.row][p.col]))
verify(route.samples.length===49&&matched.every(v=>v<=.051),'Every route stop agrees with its citywide WorldPop grid value to the stored precision')
const perZoom={}
for(const [id,v] of Object.entries(tiles)){
 assert.match(id,/^(8|10|12|14)\/\d+\/\d+$/)
 const z=id.split('/')[0]
 assert.ok(gunzipSync(Buffer.from(v,'base64')).length)
 perZoom[z]=(perZoom[z]||0)+1
}
verify(Object.keys(tiles).length===meta.vectors.counts.tiles&&Object.keys(perZoom).length===4,'Every offline road and building tile decompresses at its declared zoom')
const plan=cityPriorities(survey.sites)
verify(plan.evaluated===74&&new Set(plan.rows.map(r=>r.district)).size===10,'All 74 areas assessed, with one short-listed per district')
const first=plan.rows[0]
const [longitude,latitude]=centers.subdistricts[first.id]
const simulated=cityPriorities([...survey.sites,{longitude,latitude}])
const after=simulated.rows.find(r=>r.id===first.id)
verify(after==null||after.visited_pixels>first.visited_pixels&&after.score<first.score,'A visit to an uncovered area reduces its priority or changes the district selection')
const again=cityPriorities([...survey.sites,{longitude,latitude},{longitude,latitude}])
verify(again.rows.every((r,i)=>r.score===simulated.rows[i].score),'Two visits in the same satellite cell never double count area coverage')
const report={passed:true,findings,observations:survey.quality.eligible,modelExamples:survey.validation.review.examples.length,population,
 maximumPopulationDifference:+Math.max(...matched).toFixed(4),perZoom,night:nights[0].date,day:dayFrames[0].date,
 satellite:nights[0].regs[0],unassignedSubdistrictPixels:nights[0].regs[0].available-sum(nights[0].subs.slice(1),'available'),
 shortlist:plan.rows.map(({name,region,rank,score})=>({name,region,rank,score}))}
await writeFile(new URL('validation.json',import.meta.url),JSON.stringify(report,null,2))
console.log(findings.length,'Shenzhen data checks passed.',report.night,report.satellite.count,report.perZoom)
