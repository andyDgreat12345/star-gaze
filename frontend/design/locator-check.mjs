import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {reg,sub,nightly,inspectFrame,buildChecked} from '../app/atlas/data.js'
const url='http://127.0.0.1:'+(process.env.QA_PORT||5198)+'/city'
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
const errors=[],checks=[],sizes=[],stages=[]
const out='work/design/checked'
await mkdir(out,{recursive:true})
try{
 const p=await browser.newPage({viewport:{width:674,height:710},reducedMotion:'reduce'})
 p.setDefaultTimeout(9000)
 p.on('pageerror',e=>errors.push(e.message.slice(0,165)))
 await p.clock.setFixedTime(new Date(buildChecked+60000))
 await p.goto(url)
 await p.waitForSelector('#atlasPage[data-ready=yes]')
 await p.waitForSelector('#atlasLoading',{state:'hidden'})
 const shot=async name=>{
  await p.mouse.move(3,5)
  await p.waitForTimeout(425)
  await p.screenshot({path:out+'/'+name+'.png'})
 }
 const verify=(condition,note)=>{assert.ok(condition,note);checks.push(note)}
 const at=async (area,zone=0)=>p.waitForSelector('#atlasPage[data-area="'+area+'"][data-zone="'+zone+'"]')
 const selector=async id=>{await p.selectOption('#atlasDistrict',String(id));await at(id)}
 await shot('window')
 verify(await p.isVisible('#atlasPanel.folded .bay'),'Window shows the shoreline illustration')
 verify(await p.isVisible('#atlasPin'),'Window shows the survey marker')
 await p.click('#atlasPin')
 await p.waitForFunction(()=>+document.querySelector('#atlasPage').dataset.zoom>=11)
 await p.click('#atlasReset')
 await at(0)
 await p.click('#atlasFold')
 await p.click('#atlasDays button:first-of-type')
 verify(await p.textContent('#atlasNumber')===inspectFrame(nightly.at(-1)).regs[0].share.toFixed(1)+'%','Window date selection recomputes the selected night')
 await p.click('#atlasDays button:last-of-type')
 if(await p.isVisible('#atlasDetails'))await p.click('#atlasFold')
 await p.click('#atlasRegions')
 await shot('regions')
 await p.click('#atlasWide')
 const checkSize=async(stage)=>{
  const m=await p.evaluate(()=>{
   const $=s=>document.querySelector(s)
   const bounds=s=>$(s).getBoundingClientRect()
   const panel=$('#atlasPanel')
   const banner=$('#atlasPage').classList.contains('banner')
   const boxes=['#atlasTop','#atlasPanel .location','#atlasCompact','#atlasSummary','#atlasFold','#atlasMobileField','#atlasLocator','#atlasLocator svg','.bay','#atlasLegend','#atlasSurvey','#atlasTools','#atlasDock','#atlasCredit','#atlasPlace','#atlasValue','#atlasPanel .a-source','#atlasPin']
   const over=[]
   for(const id of boxes){
    const el=$(id)
    if(!el||!el.getBoundingClientRect().width||getComputedStyle(el).visibility==='hidden')continue
    const b=bounds(id)
    const p=bounds('#atlasPanel')
    if(b.left<-.5||b.top<-.5||b.right>innerWidth+1||b.bottom>innerHeight+1)over.push('page '+id)
    if(banner&&panel.contains(el)&&b.bottom>p.bottom+1)over.push('legend '+id)
    if(el.scrollWidth>el.clientWidth+1&&el.clientWidth&&id!=='#atlasPin')over.push('text '+id)
   }
   return {w:innerWidth,h:innerHeight,banner,panelScroll:panel.scrollHeight-panel.clientHeight,over,
   atlas:$('#atlasPlace').textContent,clipped:bounds('#atlasSurvey').bottom>bounds('#atlasPage').bottom}
  })
  const item={stage,...m}
  sizes.push(item)
  if(item.over.length||m.panelScroll>2||m.clipped)console.log('CHECK',JSON.stringify(item))
 }
 for(const district of reg.features){
  await selector(district.id)
  const name=district.properties.en
  const active=await p.locator('#atlasLocator path').evaluateAll(els=>els.filter(el=>el.classList.contains('chosen')&&el.getAttribute('d').length>50).length)
  const accessible=await p.getAttribute('#atlasLocator','aria-label')
  verify(active===1&&accessible.startsWith(name+' in Shenzhen')&&await p.isVisible('#atlasLocator'),name+' indexed by its geographic outline')
  await checkSize(name)
  if(district.id===5)await shot('futian')
  await p.click('#atlasLocator')
  await at(0)
  verify(await p.isVisible('.bay')&&!(await p.isVisible('#atlasLocator')),name+' returns to whole-city view')
 }
 await selector(5)
 const part=sub.features.find(f=>f.properties.parent===5)
 await p.click('#atlasFold')
 await p.selectOption('#atlasWard',String(part.id));await at(5,part.id)
 verify(await p.isVisible('#atlasLocator circle')&&await p.isVisible('#atlasLocator path.localBoundary'),'Subdistrict point and outline visible')
 await p.click('#atlasLocator');await at(0)
 await p.click('#atlasBlocks')
 await p.waitForSelector('#atlasPage[data-stage=blocks]')
 await shot('blocks')
 for(const [w,h] of [[674,710],[1280,720],[1536,864],[1366,768],[1440,900],[1365,820],[1600,1000],[1920,1080],[1200,790],[1024,768],[980,721],[860,730],[800,590],[820,1180],[768,1024],[535,650],[674,664],[600,756],[430,932],[390,844],[375,667],[320,568]]){
  await p.setViewportSize({width:w,height:h})
  await p.waitForTimeout(240)
  await checkSize('blocks')
 }
 await p.setViewportSize({width:674,height:710})
 await p.waitForTimeout(340)
 await p.click('#atlasWide')
 await p.waitForSelector('#atlasPage[data-stage=wide][data-area="0"]')
 for(const layer of ['day','population','annual','regions','night']){
  if(!await p.isVisible('#atlasDetails'))await p.click('#atlasFold')
  await p.selectOption('#atlasLayer',layer)
  await p.waitForSelector('#atlasPage[data-mode="'+layer+'"]')
  await checkSize(layer)
 }
 verify(errors.length===0,'No runtime errors across geographic selection, scaling and layer changes')
 await writeFile(out+'/inset.json',JSON.stringify({checks,sizes,errors},null,2))
 assert.equal(sizes.filter(s=>s.panelScroll>2||s.clipped||s.over.length).length,0)
 console.log(checks.length,'locator checks,',sizes.length,'visual cases.',errors)
}finally{await browser.close()}
