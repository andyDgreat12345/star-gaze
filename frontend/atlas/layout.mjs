import {chromium} from 'playwright-core'
import {writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'
import {bbox} from '../app/atlas/data.js'
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const port=+process.env.QA_PORT||5198
const b=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']})
const p=await b.newPage({viewport:{width:1440,height:900}})
const errors=[],cases=[]
p.on('pageerror',e=>errors.push(e.message.slice(0,150)))
try{
 await p.goto('http://127.0.0.1:'+port+'/city')
 await p.waitForSelector('#atlasPage[data-ready=yes]')
 for(const [w,h] of [[1512,982],[1440,900],[1280,800],[1221,800],[1160,880],[1100,710],[1065,735],[1024,768],[980,880],[930,670],[880,740],[820,1180],[800,585],[768,1024],[750,945],[725,845],[680,740],[671,900],[674,710],[674,660],[674,602],[674,582],[674,840],[680,664],[535,650],[536,860],[600,760],[540,740],[430,932],[393,852],[375,667],[360,790],[320,568],[844,390],[780,360],[667,375]]){
  await p.setViewportSize({width:w,height:h})
  await p.waitForTimeout(230)
  const metrics=await p.evaluate(()=>{
   const $=s=>document.querySelector(s)
   const boxes=['.brand','.modes','.actions','.surveyname','#surveyHealth','.surveybar .right','#atlasPanel','#atlasTools','#atlasStages','#atlasAnchor','#atlasHint','#atlasCredit','#atlasScale'].filter(q=>$(q)?.offsetWidth>0)
   const overflow=[],collisions=[]
   for(const q of boxes){
    const el=$(q),r=el.getBoundingClientRect()
    if(r.left<-.2||r.top<-.2||r.right>innerWidth+.2||r.bottom>innerHeight+.2||el.scrollWidth>el.clientWidth+2)overflow.push([q,r.left,r.right,el.clientWidth,el.scrollWidth])
    for(const k of boxes.slice(boxes.indexOf(q)+1)){
     const b=$(k).getBoundingClientRect()
     if(Math.min(r.right,b.right)-Math.max(r.left,b.left)>1&&Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>1)collisions.push([q,k])
    }
   }
   const p=$('#atlasPanel'),d=$('#atlasPage')
   return {w:innerWidth,h:innerHeight,overflow,collisions,sideScroll:p.scrollHeight-p.clientHeight,zoom:Number(d.dataset.zoom),mapHeight:d.clientHeight,doc:document.documentElement.scrollWidth-innerWidth}
  })
  const my=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))
  const [west,south,east,north]=bbox,map=512*2**metrics.zoom
  metrics.fit=(east-west)/360*map<w&&(my(north)-my(south))*map/(2*Math.PI)<metrics.mapHeight
  if(metrics.overflow.length||metrics.collisions.length||metrics.doc>0||!metrics.fit)console.log('ISSUE',JSON.stringify(metrics))
  cases.push(metrics)
  if([820,600,671,375,844,320,780,667].includes(w))await p.screenshot({path:'layout'+w+'.png'})
 }
 console.log('checked',cases.length,errors)
 await writeFile('layout.json',JSON.stringify({cases,errors},null,2))
 assert(!cases.some(m=>m.overflow.length||m.collisions.length||m.doc>0||!m.fit))
 assert.equal(errors.length,0)
}finally{await b.close()}
