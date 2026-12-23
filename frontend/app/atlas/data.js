// The daily products are NASA GIBS display intervals. Only the independent
// annual EOG grid supplies numerical radiances. Neither is a street lux input.
import geography from './geography.json' with {type:'json'}
import people from './population.json' with {type:'json'}
import source from './satellite.json' with {type:'json'}
export const {reg,sub,city,bbox,meta}=geography
export const areas=[...reg.features,...sub.features]
export const ward=id=>sub.features[id-1]?.properties
export const district=id=>reg.features[id-1]?.properties
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
export const fmt=(v,n=1)=>Number.isFinite(v)?v.toLocaleString('en-US',{maximumFractionDigits:n}):'—'
export const timeLabel=(date,short=false)=>new Date(date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',...(short?{}:{year:'numeric'}),timeZone:'UTC'})
export const unpack=b=>Uint8Array.from(atob(b),v=>v.charCodeAt(0))
const decode=b=>Uint8Array.fromBase64?Uint8Array.fromBase64(b):unpack(b)
const mask=Object.fromEntries(Object.entries(geography.masks).map(([k,v])=>[k,{reg:decode(v.reg),sub:decode(v.sub)}]))
const night={x0:source.x0,y0:source.y0,width:source.width,height:source.height,step:source.step}
export const populationMeta=(({data,...rest})=>rest)(people)
let cellValues
export const populationFrame={kind:'population',date:'2020',grid:people,
 valueAt(i){
  if(!cellValues)cellValues=new Uint16Array(decode(people.data).buffer)
  return cellValues[i]==null||cellValues[i]===65535?null:cellValues[i]/10
 },
 get(x,y){
  const col=Math.floor((x-people.x0)/people.step),row=Math.floor((people.y0-y)/people.step)
  if(col<0||row<0||col>=people.width||row>=people.height)return null
  const index=row*people.width+col,value=populationFrame.valueAt(index)
  return value==null?null:{value,label:fmt(value,0),index}
 }
}
const an=source.annual
const annual={x0:an.west,y0:an.north,width:an.width,height:an.height,step:an.step}
const lower=Object.fromEntries(Object.entries(source.lut).map(([k,v])=>[+k,v]))
const breaks=Object.values(lower)
export const thresholds=[0,2,5,10,20,38.2]
export const ramps={
 night:[[0,'#141d37'],[1,'#202947'],[2,'#353a5a'],[5,'#5d4969'],[10,'#845371'],[15,'#ae5a53'],[20,'#d96c40'],[26,'#ef883c'],[32,'#f59e46'],[37,'#ffbf5e'],[38.2,'#ffda80']],
 population:[[0,'#172a3c'],[15,'#23515c'],[50,'#2b726c'],[100,'#56a184'],[250,'#b3c378'],[500,'#f2c363'],[1000,'#d85d36']],
 regions:[[0,'#202f4a'],[20,'#425280'],[40,'#89557a'],[60,'#cf5c4b'],[80,'#fab445'],[100,'#ffefaf']],
 annual:[[0,'#141d37'],[4,'#38496a'],[10,'#79526e'],[25,'#b16354'],[50,'#dc824a'],[85,'#f8bc65'],[160,'#fff2bb']],
 lux:[[0,'#678efc'],[.5,'#59c8ff'],[2,'#76f3cd'],[5,'#f7e88a'],[12,'#ffb233'],[25,'#ff6a39'],[34,'#ff4955']]
}
const rgb=h=>h.slice(1).match(/../g).map(x=>parseInt(x,16))
export function ramp(scale,value){
 const i=scale.findIndex(([v])=>v>=value)
 if(i<1)return rgb(scale[i===0?0:scale.length-1][1])
 const [n,a]=scale[i-1],[m,b]=scale[i],c=rgb(b)
 return rgb(a).map((v,j)=>Math.round(v+(c[j]-v)*(value-n)/(m-n)))
}
export const gradient=stops=>'linear-gradient(90deg,'+stops.map(([v,c])=>c+' '+(v/stops.at(-1)[0]*100)+'%').join(',')+')'
export const point=(coordinates,properties)=>({type:'Feature',geometry:{type:'Point',coordinates},properties})
export const collection=features=>({type:'FeatureCollection',features})
export function contains(coords,x,y){
 const rings=coords.type==='Polygon'?[coords.coordinates]:coords.coordinates
 for(const poly of rings){
  let inside=false
  for(const ring of poly){
   for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [a,b]=ring[i],[c,d]=ring[j]
    if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside
   }
  }
  if(inside)return true
 }
 return false
}
export function which(x,y,areas=reg){
 for(const f of areas.features){
  const [w,s,e,n]=f.properties.bounds
  if(x>=w&&x<=e&&y>=s&&y<=n&&contains(f.geometry,x,y))return f.properties.id
 }
 return 0
}
export const center=b=>[(b[0]+b[2])/2,(b[1]+b[3])/2]
const summary=()=>({count:0,bright:0,available:0,saturated:0,share:null,bins:[0,0,0,0,0,0]})
function add(stats,v){
 stats.available++
 if(!Number.isFinite(v))return
 stats.count++
 if(v>=20)stats.bright++
 if(v>=38.2)stats.saturated++
 let cls=0
 for(let i=1;i<thresholds.length;i++)if(v>=thresholds[i])cls=i
 stats.bins[cls]++
}
export function inspectFrame(data,kind='night'){
 const annualMode=kind==='annual',m=mask[kind],grid=annualMode?annual:night
 const samples=annualMode?new Float32Array(decode(data.data).buffer):decode(data.data)
 if(samples.length!==m.reg.length)throw Error('Unexpected satellite grid dimensions.')
 const valueAt=i=>annualMode?(samples[i]===an.nodata?null:samples[i]):lower[samples[i]]
 const regs=Array.from({length:reg.features.length+1},summary)
 const subs=Array.from({length:sub.features.length+1},summary)
 for(let i=0;i<samples.length;i++){
  if(!m.reg[i])continue
  const v=valueAt(i)
  add(regs[0],v);add(regs[m.reg[i]],v)
  if(m.sub[i])add(subs[m.sub[i]],v)
 }
 for(const s of [...regs,...subs])if(s.count)s.share=100*s.bright/s.count
 const get=(x,y)=>{
  const a=Math.floor((x-grid.x0)/grid.step),b=Math.floor((grid.y0-y)/grid.step)
  if(a<0||a>=grid.width||b<0||b>=grid.height)return null
  const idx=b*grid.width+a,v=valueAt(idx)
  if(!Number.isFinite(v))return null
  const cap=breaks[breaks.indexOf(v)+1]
  return {value:v,label:annualMode?fmt(v,2):cap==null?'≥ 38.2':v+' – '+cap,index:idx}
 }
 return {regs,subs,kind,valueAt,get,grid,date:data.date,layer:data.layer}
}
export const annualFrame=()=>inspectFrame(an,'annual')
const cacheKey='sg.atlas.noaa20.history.3'
export const nightly=source.recent.slice()
export const dayFrames=[source.day,...(source.days||[])]
export const clearScene=source.clearest
const currentISO=()=>new Date().toISOString().slice(0,10)
function validDate(d){
 if(typeof d!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d)||d>currentISO())return false
 const t=Date.parse(d+'T00:00:00Z')
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d
}
function validCache(d,day){
 if(!validDate(d?.date)||typeof d.layer!=='string'||!d.layer.startsWith(day?source.dayLayer:source.nightLayer)||typeof d.data!=='string')return false
 if(day)return d.data.length<900000&&/^data:image\/(?:webp|png);base64,[a-zA-Z0-9+/=]+$/.test(d.data)
 return d.data.length<80000&&decode(d.data).length===night.width*night.height
}
function commit(item,isDay,save=true){
 const store=isDay?dayFrames:nightly
 if(!validCache(item,isDay))throw Error('Unexpected satellite format.')
 if(!isDay){
  const f=inspectFrame(item)
  if(f.regs[0].count<f.regs[0].available*.95)throw Error('The new pass is missing too much of Shenzhen.')
 }
 const index=store.findIndex(d=>d.date===item.date)
 if(index>=0)store.splice(index,1)
 store.push(item);store.sort((a,b)=>b.date.localeCompare(a.date));store.splice(7)
 if(save){
  // This cache contains public imagery only. A storage quota never blocks display.
  try{localStorage.setItem(cacheKey,JSON.stringify({night:nightly,day:dayFrames}))}catch{}
 }
 return true
}
try{
 const history=JSON.parse(localStorage.getItem(cacheKey))
 for(const [key,isDay] of [['night',false],['day',true]]){
  const initial=(isDay?dayFrames:nightly)[0].date
  if(!Array.isArray(history?.[key]))continue
  for(const frame of history[key].slice(0,7)){
   if(frame?.date>=initial){try{commit(frame,isDay,false)}catch{}}
  }
 }
}catch{}
export const addFreshNight=item=>item.date>=nightly[0].date&&commit(item,false)
export const cacheDay=item=>item.date>=dayFrames[0].date&&commit(item,true)
export async function fillRecent(day,notify){
 const rows=day?dayFrames:nightly,newest=Date.parse(rows[0].date)
 for(let i=1;i<=6;i++){
  const when=new Date(newest-i*86400000).toISOString().slice(0,10)
  if(rows.some(r=>r.date===when))continue
  if(!navigator.onLine||document.hidden)return
  try{
   const data=await getFresh(day,when)
   commit(data,day);notify()
  }catch(e){if(e.name==='AbortError'||e.name==='TypeError')return}
 }
}
const gridBounds=g=>[[g.x0,g.y0],[g.x0+g.width*g.step,g.y0],[g.x0+g.width*g.step,g.y0-g.height*g.step],[g.x0,g.y0-g.height*g.step]]
export const corners=type=>gridBounds(type==='annual'?annual:type==='population'?people:night)
export const mercY=y=>Math.log(Math.tan(Math.PI/4+y*Math.PI/360))
export function drawGeometry(ctx,geometry,xy){
 const rings=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates
 ctx.beginPath()
 for(const p of rings)for(const ring of p){
  const [a,...pts]=ring
  ctx.moveTo(...xy(...a));for(const u of pts)ctx.lineTo(...xy(...u))
  ctx.closePath()
 }
}
export function imageAt(url){
 return new Promise((resolve,reject)=>{
  const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Unavailable map background.'));img.src=url
 })
}
export function makeCanvas(w,h){
 const c=document.createElement('canvas');c.width=w;c.height=h;return c
}
// Resample only for the display. District calculations above always count original
// valid pixel centers, including unknown coverage along boundary gaps.
export function paintLayer(frame,type,dayImage){
 const g=type==='day'?night:frame.grid,colors=ramps[frame.kind]
 let raster=dayImage
 if(type!=='day'){
  raster=makeCanvas(g.width,g.height)
  const ctx=raster.getContext('2d'),buf=ctx.createImageData(g.width,g.height),lookup=new Map()
  for(let i=0;i<g.width*g.height;i++){
   const v=frame.valueAt(i)
   if(!Number.isFinite(v))continue
   if(!lookup.has(v))lookup.set(v,ramp(colors,v))
   buf.data.set(lookup.get(v),4*i);buf.data[i*4+3]=255
  }
  ctx.putImageData(buf,0,0)
 }
 const factor=type==='population'?1:6
 const w=g.width*factor,h=g.height*factor,c=makeCanvas(w,h),ctx=c.getContext('2d')
 const top=mercY(g.y0),dy=top-mercY(g.y0-g.height*g.step)
 drawGeometry(ctx,city,(x,y)=>[(x-g.x0)*factor/g.step,(top-mercY(y))*h/dy])
 ctx.clip('evenodd')
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
 // Render the short latitude strip on its Mercator rows.

 const native=makeCanvas(w,h),n=native.getContext('2d')
 n.imageSmoothingQuality='high';n.drawImage(raster,0,0,w,h)
 for(let row=0;row<h;row++){
  const lat=(Math.atan(Math.exp(top-(row+.5)*dy/h))*360/Math.PI)-90
  const offset=(g.y0-lat)/g.step*factor-.5
  const line=type==='population'?Math.round(offset):offset
  ctx.drawImage(native,0,clamp(line,0,h-1),w,1,0,row,w,1)
 }
 return c
}
const baseURL=(day,row,when='default')=>source.stem+(day?source.dayLayer:source.nightLayer)+'/default/'+when+'/'+(day?'250m/8/'+(59+row)+'/261.jpg':'500m/7/'+(29+row)+'/130.png')
class MissingObservation extends Error {}
async function getTile(day,row,signal,when){
 const res=await fetch(baseURL(day,row,when),{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
 if(!res.ok)throw Error('NASA imagery is temporarily unavailable.')
 const date=res.headers.get('layer-time-actual')?.slice(0,10)
 const layer=res.headers.get('layer-identifier-actual')
 if(!date&&!layer)throw new MissingObservation('NASA did not return an observation date.')
 if(!validDate(date)||!layer?.startsWith(day?source.dayLayer:source.nightLayer))throw Error('NASA did not return a matching source date.')
 const blob=await res.blob()
 if(blob.size>2500000||!blob.type.startsWith('image/'))throw Error('Invalid satellite image.')
 const img=await createImageBitmap(blob,{colorSpaceConversion:'none'})
 if(img.width!==512||img.height!==512){img.close();throw Error('Unexpected image size.')}
 return {date,layer,img}
}
export async function getFresh(day=false,when='default'){
 if(when!=='default'&&!validDate(when))throw Error('Invalid scene date.')
 try{return await checkedImage(day,when)}
 catch(error){
  // Before a daytime pass, GIBS can serve empty placeholders for the new
  // UTC day. Never infer an acquisition time from the requested URL.
  if(!day||when!=='default'||!(error instanceof MissingObservation))throw error
  const yesterday=new Date(Date.parse(currentISO())-86400000).toISOString().slice(0,10)
  if(yesterday<dayFrames[0].date)throw error
  return checkedImage(true,yesterday)
 }
}
async function checkedImage(day,when){
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),15000)
 const parts=[]
 try{
  const results=await Promise.allSettled([0,1].map(async r=>{parts[r]=await getTile(day,r,abort.signal,when)}))
  const failed=results.filter(r=>r.status==='rejected')
  if(failed.length){
   const invalid=failed.find(r=>!(r.reason instanceof MissingObservation))
   throw (invalid||failed[0]).reason
  }
  const [{date,layer,img},b]=parts
  if(date!==b.date||layer!==b.layer||(when!=='default'&&date!==when))throw Error('The satellite tiles have different observation dates.')
  const c=makeCanvas(day?512:256,day?304:152),ctx=c.getContext('2d',{willReadFrequently:true})
  const x=day?0:-256,y=day?-284:-398
  ctx.drawImage(img,x,y);ctx.drawImage(b.img,x,512+y)
  const pixels=ctx.getImageData(0,0,c.width,c.height).data
  let count=0,raw=''
  for(let i=0;i<pixels.length;i+=4){
   const [r,g,b,a]=pixels.subarray(i,i+4)
   if(day){if(a&&Math.max(r,g,b)>6)count++;continue}
   if(a&&(r!==g||r!==b||lower[r]===undefined))throw Error('The source palette changed. Using the last checked version.')
   raw+=String.fromCharCode(a?r:0)
  }
  if(day&&count<.84*c.width*c.height)throw Error('Daytime coverage is incomplete.')
  return {date,layer,data:day?c.toDataURL('image/webp',.94):btoa(raw)}
 }finally{
  clearTimeout(timer);abort.abort()
  for(const t of parts)t?.img.close()
 }
}
export const sourceManifest=(frame,day)=>({
 selected:frame.date,daytime:day.date,dayProduct:day.layer,nightProduct:frame.layer,
 source:'NASA GIBS, NOAA-20 VIIRS. Daily display intervals, gap filled. Numeric radiance only for the annual EOG layer.',
 nightTiles:[0,1].map(i=>baseURL(false,i,frame.date)),
 dayTiles:[0,1].map(i=>baseURL(true,i,day.date)),
 displayIntervals:lower,grid:night,mapData:meta,population:populationMeta
})
export const sourceLink='https://nasa-gibs.github.io/gibs-api-docs/'
export const paletteURL=source.palette
export const buildChecked=Math.min(...meta['satellite-sources'].assets.slice(0,4).map(a=>a.retrieved))*1000

