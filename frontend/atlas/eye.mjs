import {chromium} from 'playwright-core'
import {writeFile} from 'node:fs/promises'
import {pathToFileURL,fileURLToPath} from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'
import {populationFrame,nightly,inspectFrame,reg,sub,which} from '../app/atlas/data.js'
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const file=process.argv.includes('file'),phone=process.argv.includes('phone'),full=process.argv.includes('full')
const width=phone?390:1440,height=phone?844:900,prefix='eye-'+(file?'file':'site')+'-'+width
const url=file?pathToFileURL(path.resolve(process.env.QA_HTML||'../app/dist/Star Gaze.html')).href:'http://127.0.0.1:'+(process.env.QA_PORT||5198)+'/city'
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
const p=await b.newPage({viewport:{width,height},isMobile:phone,hasTouch:phone,reducedMotion:'reduce'})
if(file)await p.context().setOffline(true)
const errors=[],findings=[],scenes=[],warnings=[]
const verify=(ok,label)=>{assert(ok,label);findings.push(label)}
const locator=s=>p.locator(s),read=s=>locator('#'+s).innerText()
const click=s=>locator('#'+s)[phone?'tap':'click']()
const snap=async(s,t=360)=>{await p.waitForTimeout(t);await p.screenshot({path:prefix+'-'+s+'.png'})}
const attrs=()=>locator('#streetScene').evaluate(a=>({...a.dataset}))
const expand=async()=>{if(!await locator('#atlasDetails').isVisible())await click('atlasFold')}
const picture=inspectFrame(nightly[0])
p.setDefaultTimeout(9500)
p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,155));else if(m.type()==='warning')warnings.push(m.text().slice(0,155))})
p.on('pageerror',e=>errors.push(e.stack?.slice(0,270)))
try{
 await p.goto(url)
 await p.waitForSelector('#atlasPage[data-ready=yes]')
 await p.waitForSelector('#atlasLoading',{state:'hidden'})
 for(const id of full?[4,1,2,3,6,7,8,9,10]:[4,7]){
  await expand();await p.selectOption('#atlasDistrict',String(id));await click('atlasBlocks')
  await p.waitForSelector('#atlasPage[data-stage=blocks]')
  await p.waitForTimeout(430)
  const area=await read('atlasPlace')
  const start=Date.now()
  await click('atlasStreet')
  await p.waitForSelector('#streetScene[data-ready=yes]')
  const elapsed=Date.now()-start
  await snap(id+'-first')
  if(!await locator('#streetFacts').isVisible())await click('streetFold')
  const info=await attrs(),xy=info.xy.split(',').map(Number)
  const row={id,area,road:await read('streetRoad'),elapsed,xy,night:await read('streetNight'),people:await read('streetPop'),field:await read('streetNearest')}
  scenes.push(row);console.log(JSON.stringify(row))
  verify(which(...xy)===id,area+' camera is in the selected region')
  verify(row.people===(populationFrame.get(...xy)?.label??'—')&&row.night===(picture.get(...xy)?.label??'—'),area+' rail reports the camera cell from both real layers')
  verify(!await read('streetLux')&&row.field.includes('No surveyed'),area+' has no invented field reading')
  verify(await locator('#atlasMap').isHidden()&&await locator('#streetWorld').isVisible(),area+' switches rendering layers')
  if(row.people==='—')verify(await locator('#streetCell').isDisabled()&&(await read('streetPopUnit')).includes('No estimate'),'Missing WorldPop stays unavailable')
  else{
   await click('streetCell')
   verify(await p.getAttribute('#streetCell','aria-checked')==='false','Toggle cell highlight')
  }
  if(phone)await snap(id+'-expanded')
  if(id===4){
   if(phone)await click('streetFold')
   const was=(await attrs()).distance
   await click('streetNext')
   await p.waitForFunction(was=>Number(document.getElementById('streetScene').dataset.distance)>+was,was)
   await click('streetPlay');await p.waitForTimeout(950)
   await click('streetPlay')
   verify(+(await attrs()).distance>+was+10,'Move 10 m and play')
   await p.locator('#streetRange').evaluate(s=>{s.value=+s.max*.66;s.dispatchEvent(new Event('input',{bubbles:true}))})
   const c=await locator('#streetWorld').boundingBox()
   await p.mouse.move(c.x+c.width*.61,c.y+c.height*.47)
   await p.mouse.down();await p.mouse.move(c.x+c.width*.32,c.y+c.height*.60,{steps:4});await p.mouse.up()
   await snap('dragged')
   verify(await p.getAttribute('#streetPlay','aria-pressed')==='false','Scrub and look around while paused')
   if(phone){
    await p.setViewportSize({width:844,height:390});await snap('landscape')
    await p.setViewportSize({width:390,height:844});await p.waitForTimeout(250)
   }
  }
  await click('streetBack')
  await p.waitForSelector('#streetScene',{state:'hidden'})
  await p.waitForSelector('#atlasPage[data-stage=blocks]')
  verify(await locator('#atlasMap').isVisible()&&+await p.getAttribute('#atlasPage','data-area')===id,area+' returns to the local buildings')
 }
 await click('atlasWide')
 await click('analysis')
 await click('evidence');await p.locator('#modelRows tr:first-child button').click()
 await p.waitForSelector('#atlasInspect')
 await click('atlasInspectRoute');await p.waitForSelector('#streetScene[data-ready=yes]')
 if(!await locator('#streetFacts').isVisible())await click('streetFold')
 await snap('field')
 console.log('Field sample',await read('streetLux'),await read('streetNearest'))
 verify((await read('streetLux')).includes('lx'),'Real model-review point opens the survey layer in the street viewer')
 await p.keyboard.press('Escape')
 verify(await locator('#streetScene').isHidden(),'Escape returns to map')
 verify(!errors.length,'No runtime errors')
 const result={passed:true,errors,warnings,findings,scenes}
 console.log('Street viewer passed',findings.length,warnings.slice(0,3))
 await writeFile(prefix+'.json',JSON.stringify(result,null,2))
}catch(e){
 console.log(e.name,e.message.slice(0,370),e.stack.split('\n').slice(-3),errors.slice(0,3),warnings.slice(-3))
 console.log('notice',await locator('#notice').textContent())
 await snap('failure')
 process.exitCode=1
}finally{await b.close()}
