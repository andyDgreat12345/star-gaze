import {chromium} from 'playwright-core'
import {writeFile} from 'node:fs/promises'
import {pathToFileURL,fileURLToPath} from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
const port=+(process.env.QA_PORT||5197),site='http://127.0.0.1:'+port+'/city',p=await b.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
const errors=[],findings=[]
p.on('pageerror',e=>errors.push(e.message.slice(0,160)))
const file=pathToFileURL(path.resolve(process.env.QA_HTML||'../../outputs/Star Gaze - Shenzhen.html')).href
const get=s=>'#atlasPage[data-ready=yes]'+s
p.setDefaultTimeout(9000)
try{
 for(const base of [site,file]){
  await p.context().setOffline(base===file)
  for(const [param,sel] of [
   ['',get('[data-stage="wide"]')],
   ['tab=city&layer=regions',get('[data-mode="regions"]')],
   ['tab=city&layer=population',get('[data-mode="population"]')],
   ['tab=city&region=4&stage=3d',get('[data-stage=blocks][data-area="4"]')],
   ['tab=city&zone=25&stage=street','#streetScene[data-ready=yes]'],
   ['tab=devices',base===file?'#toolDialog':'#loginForm'],['tab=plan','#cityPlan'],
   ['tab=upload','#importForm'],['tab=analysis','#evidence'],['tab=plan&rank=4','#locate'],
   ['stop=25&view=street&pop=1','#street[aria-pressed=true]']
  ]){
   console.log(base===file?'Standalone':'Site',param)
   await p.goto(base+(param?'#'+param:''))
   await p.waitForSelector(sel)
   if(param.includes('stage=street')){
    assert((await p.innerText('#streetArea')).toLowerCase().includes('buji'))
    await p.waitForTimeout(420)
    if(base===site)await p.screenshot({path:'buji.png'})
    await p.click('#streetBack')
    await p.waitForSelector(get('[data-area="7"][data-stage=blocks]'))
   }
   if(param==='tab=plan'&&base===site){await p.waitForTimeout(450);await p.screenshot({path:'next-tests.png'})}
   if(param.startsWith('stop='))assert.equal(await p.innerText('#residents'),'477')
   findings.push((base===file?'Offline file ':'Mac server ')+(param||'default'))
  }
 }
 assert.deepEqual(errors,[])
 await writeFile('links.json',JSON.stringify({passed:true,errors,findings},null,2))
 console.log('Navigation checks',findings.length)
}catch(e){
 console.log(e.message.slice(0,240),errors)
 await p.screenshot({path:'link-failure.png'})
 process.exitCode=1
}finally{await b.close()}
