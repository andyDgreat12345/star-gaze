// Isolated test context. Intercept imagery only. No test responses can reach the app database.
import {chromium} from 'playwright-core'
import {writeFile} from 'node:fs/promises'
import {nightly,dayFrames,inspectFrame} from '../app/atlas/data.js'
import assert from 'node:assert/strict'
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
const findings=[],errors=[]
try{
 const p=await b.newPage({viewport:{width:1280,height:800}})
 p.on('pageerror',e=>errors.push(e.message.slice(0,140)))
 p.setDefaultTimeout(8000)
 // Emulate midnight after the most recent daytime scene, including an
 // empty default tile. The requests are routed to fixtures, never NASA.
 await p.clock.setFixedTime(new Date(Date.parse(dayFrames[0].date)+86400000+1000))
 let scenario='outage',images
 await p.route('https://gibs.earthdata.nasa.gov/**',async route=>{
  const url=route.request().url(),day=url.endsWith('jpg')
  const src=(day?dayFrames:nightly)[0]
  if(scenario==='outage')return route.abort()
  if(scenario.startsWith('undated')&&(url.includes('/default/default/')||scenario==='undated-pair')){
   return route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'image/png',body:Buffer.from(images.fill,'base64')})
  }
  let date=src.date
  if(scenario==='undated-wrong-day')date=dayFrames[1].date
  if(scenario==='undated-incomplete'&&url.includes('/60/'))date=dayFrames[1].date
  if(scenario==='split'&&url.includes('/30/'))date=nightly[1].date
  if(scenario==='older')date=nightly.at(-1).date
  if(scenario==='future')date='2099-05-04'
  const body=images[scenario]||images.fill
  await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-expose-headers':'layer-time-actual,layer-identifier-actual','layer-time-actual':date+'T00:00:00Z','layer-identifier-actual':scenario==='wrong'?'other':src.layer},contentType:'image/png',body:Buffer.from(body,'base64')})
 })
 await p.goto('http://127.0.0.1:'+(process.env.QA_PORT||5198)+'/city#test')
 await p.waitForSelector('#atlasPage[data-ready=yes]')
 images=await p.evaluate(()=>{
  const picture=(color,w=512)=>{
   const c=document.createElement('canvas');c.width=c.height=w
   if(color){const g=c.getContext('2d');g.fillStyle=color;g.fillRect(0,0,w,w)}
   return c.toDataURL().split(',')[1]
  }
  return {fill:picture('white'),palette:picture('blue'),sparse:picture(),blank:picture('black'),tiny:picture('red',64)}
 })
 for(const [name,reason] of [['outage','network'],['wrong','matching source date'],['future','matching source date'],['split','different observation dates'],['tiny','image size'],['palette','palette changed'],['sparse','missing too much'],['older','older'],['blank','Daytime coverage']]){
  scenario=name
  if(name==='blank'){
   await p.selectOption('#atlasLayer','day')
   await p.waitForSelector('#atlasPage[data-mode=day]')
  }
  await p.click('#atlasSync')
  await p.waitForSelector('#atlasSync[aria-busy=false]')
  const row=await p.evaluate(()=>({n:document.getElementById('notice').textContent,v:document.getElementById('atlasNumber').textContent,d:document.getElementById('atlasPage').dataset.date}))
  assert(row.n.startsWith('Keeping ')&&row.n.includes(reason),name+' '+row.n)
  assert.equal(row.d,(name==='blank'?dayFrames:nightly)[0].date)
  if(name!=='blank')assert.equal(row.v,inspectFrame(nightly[0]).regs[0].share.toFixed(1)+'%')
  findings.push(name+' kept the verified view')
 }
 for(const method of ['undated-pair','undated-wrong-day','undated-incomplete','undated-ok']){
  scenario=method
  await p.click('#atlasSync')
  await p.waitForSelector('#atlasSync[aria-busy=false]')
  const status=await p.textContent('#notice')
  const actual=await p.getAttribute('#atlasPage','data-date')
  assert.equal(actual,dayFrames[0].date)
  assert(status.startsWith(method==='undated-ok'?'NASA verified':'Keeping '),method+': '+status)
  findings.push(method==='undated-ok'?'Verified dated pair recovered the daytime scene':method+' kept the verified view')
 }
 assert.deepEqual(errors,[])
 await writeFile(new URL('guard.json',import.meta.url),JSON.stringify({passed:true,findings,errors},null,2))
 console.log('Imagery fallback',findings.length,'passed.')
}finally{await b.close()}
