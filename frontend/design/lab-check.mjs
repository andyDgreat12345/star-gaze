import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
const origin='http://127.0.0.1:'+(process.env.QA_PORT||5198)
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
const errors=[],checks=[]
try{
 const p=await b.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'})
 p.on('pageerror',e=>errors.push(e.message.slice(0,180)))
 await p.goto(origin+'/city#test')
 const href=await p.locator('#lab').getAttribute('href')
 assert(href.startsWith('/map?'))
 await p.goto(origin+href)
 await p.waitForSelector('.atlas-main')
 await p.waitForTimeout(1750)
 for (const [w,h] of [[1440,900],[1220,770],[1080,710],[980,890],[875,665],[768,1024],[615,844],[430,932],[390,844],[375,667],[320,568]]){
  await p.setViewportSize({width:w,height:h})
  await p.waitForTimeout(200)
  const s=await p.evaluate(()=>{
   const read=q=>document.querySelector(q).getBoundingClientRect()
   const a=read('.atlas-brand'),n=read('.atlas-nav'),z=read('.atlas-account'),box=read('.atlas-head')
   return {width:innerWidth,pageExcess:document.documentElement.scrollWidth-innerWidth,
    masthead:Math.round(box.height),navOverflow:n.right>innerWidth+1,
    navOverlap:a.right>n.left&&n.top<a.bottom-1||n.right>z.left&&n.top<z.bottom-1,display:document.querySelector('.atlas-title h1').textContent}
  })
  checks.push(s)
  if([1440,980,768,390,320].includes(w))await p.screenshot({path:'work/design/lab-'+w+'.png'})
 }
 await p.click('.atlas-city')
 await p.waitForSelector('#atlasPage[data-ready=yes]')
 assert(p.url().includes('/city'))
 await writeFile('work/design/lab-results.json',JSON.stringify({errors,checks},null,2))
 const failed=checks.filter(s=>s.navOverflow||s.navOverlap||s.pageExcess>1)
 console.log('Data Lab header and map return',checks.length,failed,errors)
 assert.equal(errors.length,0);assert.equal(failed.length,0)
}finally{await b.close()}
