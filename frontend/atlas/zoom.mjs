import {chromium} from 'playwright-core'
import {writeFile} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const port=+process.env.QA_PORT||5198
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage({viewport:{width:1440,height:900}})
 const errs=[],snap=[]
 p.on('pageerror',e=>errs.push(e.message.slice(0,160)))
 p.on('console',m=>{if(m.type()!=='info')console.log(m.type(),m.text().slice(0,90))})
 await p.goto('http://127.0.0.1:'+port+'/city')
 await p.waitForSelector('#atlasPage[data-ready=yes]');p.setDefaultTimeout(3800)
 async function last(id,t,shot){
  await p.waitForTimeout(t)
  const s=await p.evaluate(()=>{
   const a=document.querySelector('#atlasPage').dataset
   return [document.body.className,a.zoom,a.pitch,a.mode,a.stage,a.area,a.zone,document.querySelector('#atlasPlace').textContent,document.querySelector('#atlasHint').textContent,a.error]
  })
  console.log(id,JSON.stringify(s))
  snap.push([id,s])
  if(shot)await p.screenshot({path:'zoom-'+id+'.png'})
  return s
 }
 await last('open',1000)
 await p.mouse.move(578,520)
 await p.mouse.click(578,520)
 await last('nanshan',1200,true)
 for(let i=0;i<5;i++){
  await p.click('#atlasIn')
  await last('plus'+i,1100,i===3)
 }
 for(let i=0;i<3;i++){await p.click('#atlasOut');await last('minus'+i,1080)}
 await p.click('#atlasReset')
 await last('back',900)
 await p.click('#atlasBlocks')
 await last('model',1290,true)
 for(let i=1;i<=3;i++){
  if(!await p.locator('#atlasIn').isVisible())break
  await p.click('#atlasIn')
  await last('futian'+i,1050,true)
 }
 if(await p.locator('#minus').isVisible()){
  for(let i=0;i<6;i++){
   if(await p.locator('#minus').isHidden())break
   await p.click('#minus')
  }
  await last('return',1200,true)
 }
 await p.click('#city');await last('home2',660)
 await p.mouse.move(578,520)
 for(let i=0;i<5;i++){
  await p.mouse.wheel(0,-400);await last('wheel'+i,1250,i===3)
 }
 console.log('errors',errs)
 await writeFile('zoom.json',JSON.stringify({snap,errs}))
} finally{await b.close()}
