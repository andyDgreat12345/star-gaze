import {chromium} from 'playwright-core'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
try{
 const p=await b.newPage()
 p.on('console',msg=>console.log(msg.type(),msg.text().slice(0,220)))
 p.on('pageerror',e=>console.log('err',e.message.slice(0,200)))
 p.on('response',r=>{if(r.url().includes('nasa.gov'))console.log(r.status(),r.headers()['layer-time-actual'],r.url().split('default/').at(-1))})
 await p.goto(process.argv[2]||'http://127.0.0.1:5198/city')
 await p.waitForSelector('#atlasPage[data-ready=yes]')
 for(const layer of ['night','day']){
  await p.selectOption('#atlasLayer',layer)
  await p.waitForTimeout(550)
  await p.click('#atlasSync')
  await p.waitForFunction(()=>document.querySelector('#atlasSync').getAttribute('aria-busy')==='false')
  console.log(layer,await p.locator('#notice').textContent(),await p.locator('#atlasDateText').textContent(),await p.locator('#atlasCount').textContent())
 }
}finally{await b.close()}
