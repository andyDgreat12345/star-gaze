import {chromium} from 'playwright-core'
import {pathToFileURL,fileURLToPath} from 'node:url'
import path from 'node:path'
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const port=+process.env.QA_PORT||5198
const mode=process.argv[2]||'server'
const url=mode==='file'?pathToFileURL(path.resolve('../app/dist/Star Gaze.html')).href:'http://127.0.0.1:'+port+'/city'
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:[mode==='flat'?'--disable-webgl':'--enable-unsafe-swiftshader']})
const w=+(process.argv[3]||1440),h=+(process.argv[4]||900),mobile=w<761,which=process.argv[5]
const p=await b.newPage({viewport:{width:w,height:h},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'})
const errs=[],stats=[]
p.on('pageerror',e=>{console.log('ERROR',e.message.slice(0,310),e.stack?.slice(0,330));errs.push(e.message.slice(0,310))})
p.on('console',msg=>{if(msg.type()!=='info')console.log(msg.type(),msg.text().slice(0,205))})
p.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url().slice(0,154))})
p.setDefaultTimeout(6500)
const shot=async(label,delay=770)=>{
 await p.waitForTimeout(delay)
 const info=await p.evaluate(()=> {
  const panel=document.querySelector('#atlasPanel')
  return {class:document.body.className,state:{...document.querySelector('#atlasPage').dataset},canvas:!!document.querySelector('#atlasMap canvas'),overflow:[panel.scrollHeight-panel.clientHeight,document.documentElement.scrollWidth-innerWidth],height:panel.offsetHeight,hint:document.querySelector('#atlasHint').textContent,notice:document.querySelector('#notice:not([hidden])')?.innerText}
 })
 console.log(label,JSON.stringify(info))
 stats.push({label,info})
 await p.screenshot({path:mode+w+'-'+label+'.png'})
}
const click=s=>p.locator(s)[mobile?'tap':'click']()
const fold=async()=>{if(await p.locator('#atlasLayer').isHidden())await click('#atlasFold')}
try{
 const t=Date.now()
 await p.goto(url)
 await p.waitForFunction(()=>document.querySelector('#atlasPage').dataset.ready,{},{timeout:13300}).catch(e=>console.log(e.message))
 console.log('ready',Date.now()-t,'ms')
 await shot('start',1800)
 if(which!=='first'){
  await click('#atlasRegions');await shot('district')
  if(!which||which==='all'){
   await fold()
   await p.selectOption('#atlasLayer','population')
   await shot('residents')
   await fold();await p.selectOption('#atlasLayer','auto')
  }
  if(mode!=='flat'){
   await click('#atlasBlocks');await shot('blocks',1300)
   await click('#atlasStreet');await shot('street',1300)
   await click('#city')
  }
  if(!which||which==='all'){
   await p.waitForTimeout(450)
   await fold();await p.selectOption('#atlasLayer','regions')
   await shot('regions');await fold();await click('#atlasCompare')
   await shot('comparison',300);await click('#cancelTool')
   await fold();await p.selectOption('#atlasLayer','day')
   await shot('day')
   await fold();await p.selectOption('#atlasLayer','annual')
   await shot('annual')
   await fold();await p.selectOption('#atlasLayer','auto')
   await fold();await click('#atlasSurvey')
   await shot('field')
  }
 }
 console.log('errors',errs)
 await writeFile(mode+w+'.json',JSON.stringify({stats,errs},null,2))
 assert.equal(errs.length,0)
} catch(e){await shot('error',100);console.log(String(e).slice(0,440));process.exitCode=1}
finally{await b.close()}
