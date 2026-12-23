import {chromium} from 'playwright-core'
import {readFile,writeFile} from 'node:fs/promises'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import path from 'node:path'
import {buildChecked,nightly,reg,sub,inspectFrame,which,dayFrames,clearScene,populationMeta,populationFrame} from '../app/atlas/data.js'
import {cityPriorities} from '../app/atlas/priorities.js'
import {auditField} from '../app/engine/field-audit.mjs'
import centers from '../app/atlas/centers.json' with {type:'json'}
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const local=process.argv.includes('file'),small=process.argv.includes('phone')
const port=+process.env.QA_PORT||5198
const url=local?pathToFileURL(path.resolve(process.env.QA_HTML||'../app/dist/Star Gaze.html')).href:'http://127.0.0.1:'+port+'/city'
const width=small?390:1440,height=small?844:900
const name='atlas-'+(local?'file':'site')+'-'+width
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
const p=await browser.newPage({viewport:{width,height},isMobile:small,hasTouch:small,reducedMotion:'reduce'})
// Test the packaged snapshot at its own observation check time. refresh.mjs
// exercises live acquisition separately, without a fixed clock.
if(local)await p.context().setOffline(true)
else await p.clock.setFixedTime(new Date(buildChecked+120000))
const findings=[],errors=[],requests=[]
const check=(condition,note)=>{assert(condition,note);findings.push(note);console.log('PASS',note)}
const list=(selector)=>p.locator(selector)
const text=async selector=>(await list(selector).textContent()).trim()
const an=async key=>list('#atlasPage').getAttribute('data-'+key)
const click=async selector=>list(selector)[small?'tap':'click']()
const expand=async()=>{if(!await list('#atlasDetails').isVisible())await click('#atlasFold')}
const snap=async (stage,t=720)=>{await p.waitForTimeout(t);await p.screenshot({path:name+'-'+stage+'.png'})}
const download=async sel=>{
 const [d]=await Promise.all([p.waitForEvent('download'),click(sel)])
 return readFile(await d.path(),'utf8')
}
const mode=async v=>{await expand();await p.selectOption('#atlasLayer',v);await p.waitForSelector('#atlasPage[data-mode='+v+']',{state:'attached'})}
const audit=auditField(await readFile('../app/reference.csv','utf8'),{deviceId:'example',utcOffset:8})
const plan=cityPriorities(audit.sites)
const f=inspectFrame(nightly[0])
p.on('pageerror',e=>errors.push(e.message.slice(0,225)))
p.on('console',e=>{if(e.type()==='error'&&!e.text().includes('Failed to load resource'))errors.push(e.text().slice(0,225))})
p.on('request',r=>{if(/^https:/.test(r.url()))requests.push(r.url())})
p.setDefaultTimeout(10000)
try{
 await p.goto(url)
 await p.waitForSelector('#atlasPage[data-ready=yes]')
 await p.waitForSelector('#atlasLoading',{state:'hidden'})
 await snap('shenzhen')
 check(await an('stage')==='wide'&&await an('mode')==='night'&&await an('date')===nightly[0].date,'Whole city opens on latest packaged VIIRS scene')
 check(!await an('flat')&&await list('#atlasMap canvas').count()===1&&+await an('pitch')===0&&+await an('zoom')<10,'Hardware city renderer starts at city extent without tilt')
 check((await text('#atlasNumber'))===f.regs[0].share.toFixed(1)+'%'&&(await text('#atlasCount')).includes(f.regs[0].count.toLocaleString('en-US')),'Legend and fraction use selected scene')
 check((await text('#atlasFieldInfo')).includes('309')&&(await text('#atlasFieldInfo')).includes('Aug 2026'),'Field date and lux cells are distinguished from satellite data')
 check(await list('#atlasDistrict option').count()===11&&await list('#atlasDays button').count()===7,'District chooser and seven nights')
 check(reg.features.every(f=>which(...centers.regional[f.id])===f.id)&&sub.features.every(f=>which(...centers.subdistricts[f.id],sub)===f.id),'All 84 building targets lie inside the named area')
 const nodes=await list('#atlasDays circle').count()
 check(nodes===nightly.length,'One chart point for each observed night')
 await click('#atlasRegions');await snap('regions')
 check(await an('area')==='0'&&await an('mode')==='regions','Regions shows the full district distribution')
 await expand()
 await click('#atlasDays button:first-of-type')
 check(await an('date')===nightly.at(-1).date&&await text('#atlasNumber')===inspectFrame(nightly.at(-1)).regs[0].share.toFixed(1)+'%','Day selection recomputes the chart')
 await click('#atlasDays button:last-of-type')
 await click('#atlasCompare');await snap('compare',220)
 check(await list('#atlasRows button').count()===10,'Regional comparison table')
 const geo=JSON.parse(await download('#atlasExport'))
 check(geo.features.length===84&&geo.features.every(k=>k.properties.valid_pixels>0&&k.properties.share_percent>=0&&k.properties.worldpop_2020_est>0),'All districts and subdistricts have exported evidence')
 await click('#atlasRows button[data-area="5"]');await snap('futian')
 check(await an('area')==='5'&&await an('mode')==='regions'&&+await an('zoom')>10,'Futian opens as a gradient on the map')
 await expand();await click('#atlasCompare');check(await list('#atlasRows button').count()===10,'Futian subdistrict comparison')
 const lianhua=sub.features.find(f=>f.properties.en==='Lianhua').id
 await click('#atlasRows button[data-area="'+lianhua+'"]')
 check(+await an('zone')===lianhua,'Subdistrict link maintains selection')
 await click('#atlasBlocks');await snap('blocks',1250)
 check(+await an('zoom')>=14.5&&+await an('pitch')>40&&await an('stage')==='blocks','Tilted city blocks appear at deep zoom')
 await click('#atlasTilt');check(+await an('pitch')<4,'View can return to nadir')
 await click('#atlasTilt');await click('#atlasCompass')
 await click('#atlasReset');await click('#atlasBlocks')
 await snap('route',1200)
 await expand()
 check(await list('#atlasLux').isVisible(),'Measured field legend available near survey')
 await click('#atlasField');check(!await list('#atlasLux').isVisible(),'Hiding field data removes its legend')
 await click('#atlasField')
 if(small)await click('#atlasFold')
 await click('#atlasStreet');await p.waitForSelector('#enter')
 await click('#population');await snap('street')
 check(await list('#street').getAttribute('aria-pressed')==='true'&&await text('#residents')==='477'&&await text('#lux')==='31.55','Futian survey street view and population still match the source')
 await click('#city');await snap('home',480)
 check(+await an('pitch')===0&&await an('area')==='0'&&await an('stage')==='wide','City map restores the full city')
 await mode('day')
 await snap('clouds')
 check(await an('date')===dayFrames[0].date,'Newest true-color scene uses the daytime timestamp')
 await expand()
 if(clearScene){
  await click('#atlasClear');await p.waitForFunction(d=>document.getElementById('atlasPage').dataset.date===d,clearScene)
  if(small)await click('#atlasFold')
  await snap('clear')
  check(await an('date')===clearScene,'Cloud alternative names the earlier scene')
 }
 await mode('annual');await snap('annual')
 check(await an('date')==='2025','Annual numeric baseline has its own year')
 await mode('population');await snap('people')
 check(await an('date')==='2020'&&(await text('#atlasCount')).includes(populationMeta.stats.regional[0].valid.toLocaleString('en-US')),'City population coverage uses native 2020 cells')
 await expand();await p.selectOption('#atlasLayer','auto')
 await expand();await p.selectOption('#atlasDistrict','4')
 await click('#atlasBlocks');await snap('nanshan',1560)
 check(+await an('pitch')>=45&&await an('area')==='4'&&await an('stage')==='blocks','Neighborhood 3D outside Futian')
 const hit=await list('#atlasMap').boundingBox()
 let found=false
 for(let i=0;i<20&&!found;i++){
  const x=hit.x+hit.width*.52+i%5*16,y=hit.y+hit.height*.48+Math.floor(i/5)*23
  if(small)await p.touchscreen.tap(x,y);else await p.mouse.click(x,y)
  await p.waitForTimeout(60)
  found=(await text('#atlasPoint')).includes('height')||(await text('#atlasPoint')).includes('floor')
 }
 check(found,'Select a 3D roof to see its height source')
 await snap('roof',260)
 await click('#atlasDismiss');await click('#atlasReset')
 await expand();await click('#atlasSurvey');await snap('field',850)
 check(+await an('zoom')>11,'Fit the selected field survey')
 await click('#analysis');await p.waitForSelector('#inspect');await snap('analysis',340)
 await click('#evidence');await snap('evidence',240)
 check(await list('#modelRows tr').count()>0&&await text('#modelRows tr:first-child td:first-child')===String(audit.validation.review.examples[0].row),'AI review links to the actual cross-validation rows')
 const csv=(await download('#modelCSV')).trim().split(/\r?\n/)
 check(csv.length===6&&csv[0].includes('ridge_lux'),'Comparison CSV')
 await click('#modelRows tr:first-child button')
 await p.waitForSelector('#atlasInspect')
 check((await text('#atlasPoint')).includes('CSV row'),'AI evidence opens the correct point on the main map')
 await click('#plan');await p.waitForSelector('#cityPlan')
 await click('#cityPlan');await snap('priorities',275)
 check(await list('#cityCandidates button').count()===plan.rows.length,'Citywide plan ranks one candidate area in each district')
 const next=JSON.parse(await download('#exportCityPlan'))
 check(next.features.length===10&&next.features[0].properties.name===plan.rows[0].name&&next.features[0].properties.score===plan.rows[0].score&&next.evaluated===74,'Citywide GeoJSON matches scores and source dates')
 await click('#cityCandidates button:first-child');await snap('target')
 check(+await an('zone')===plan.rows[0].id,'Citywide test plan zooms to selected subdistrict')
 await click('#help')
 const meta=JSON.parse(await download('#atlasMeta'))
 check(!!meta.mapData['building-height']&&meta.mapData['relief-sources'].shade===true&&meta.mapData['satellite-sources'].assets.length>=16,'Downloadable provenance includes real elevations, population and imagery')
 await click('#close')
 check(!requests.length,'All baseline and 3D assets load without third-party requests')
 check(!await an('error')&&!errors.length,'No runtime or map errors '+JSON.stringify(errors))
 await writeFile(name+'.json',JSON.stringify({passed:true,findings,errors,requests},null,2))
}catch(e){
 await p.screenshot({path:name+'-failure.png'})
 console.log('errors',errors)
 console.log(e.name,e.message.slice(0,420),e.stack?.split('\n').slice(-4).join('\n'))
 process.exitCode=1
}finally{await browser.close()}
