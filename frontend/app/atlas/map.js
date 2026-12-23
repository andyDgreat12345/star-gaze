import {Map as MapGL,addProtocol,setWorkerUrl,setWorkerCount} from '../cartography/maplibre-gl.mjs'
import worker from '../cartography/map-worker.txt'
import {atlasStyle,fieldLayers,fieldShade,regionLabels} from './style.js'
import {unpack,mercY,clamp,bbox,reg,sub,corners} from './data.js'
import {hostedDemo} from '../environment.js'
let prepared=false,embedded=null,hostedPack=null
function rawTiles(){
 if(embedded)return embedded
 const bin=document.getElementById('szpack')
 if(!bin)return null
 embedded=JSON.parse(bin.textContent);bin.textContent=''
 return embedded
}
export async function readTilePack(){
 const embeddedPack=rawTiles()
 if(embeddedPack)return embeddedPack
 const fetchPack=async url=>{
  const response=await fetch(url,{credentials:'omit'})
  if(!response.ok)throw Error('Map tile pack is unavailable.')
  return response.json()
 }
 if(!hostedDemo)return fetchPack('/atlas-pack.json')
 // GitHub Pages project sites are served below the owner's domain root.
 hostedPack??=fetchPack(new URL('atlas-pack.json',document.baseURI)).catch(error=>{
  hostedPack=null
  throw error
 })
 return hostedPack
}
async function vector({url},{signal}){
 const id=url.split('gaze://vector/')[1]
 if(!/^(8|10|12|14)\/\d{1,5}\/\d{1,5}$/.test(id))throw Error('Invalid map tile')
 const saved=hostedDemo?await readTilePack():rawTiles()
 if(saved){
  const payload=saved[id]
  if(!payload)return {data:new ArrayBuffer(0)}
  const raw=Uint8Array.fromBase64?Uint8Array.fromBase64(payload):unpack(payload)
  const stream=new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))
  return {data:await new Response(stream).arrayBuffer()}
 }
 const res=await fetch('/api/atlas/'+id+'.pbf',{signal,credentials:'omit'})
 if(!res.ok)throw Error('Local street tile unavailable.')
 return {data:await res.arrayBuffer()}
}
export const readLocalTile=async(id,signal)=>(await vector({url:'gaze://vector/'+id},{signal})).data
export function camera(bounds,w,h,pad,maxZoom=16){
 const [west,south,east,north]=bounds,[l,t,r,b]=pad
 const y0=mercY(north),y1=mercY(south)
 const scale=Math.min(Math.max(90,w-l-r)*360/(east-west),Math.max(75,h-t-b)*2*Math.PI/(y0-y1),512*2**maxZoom)
 const zoom=Math.log2(scale/512)
 const lon=(west+east)/2-(l-r)*180/scale
 const lat=Math.atan(Math.sinh((y0+y1)/2+(t-b)*Math.PI/scale))*180/Math.PI
 return {center:[lon,lat],zoom,bearing:0,pitch:0}
}
// A portrait tablet has space for the controls above Shenzhen, even with the full city in view.
export const sheet=(w,h)=>w<750||(w<=980&&h>w*1.08)
// Keep the city centered in the exposed map, including the paper legend.
export const railWidth=(w,h)=>sheet(w,h)||h<440?0:w<980?244:w<1120?278:w<1400?302:326
// Middle widths can set the title, drawing, and legend beside one another.
export const bannerHeight=(w,h)=>sheet(w,h)&&w>=535&&h>=490?(w<625?103:116):0
const shortPad=w=>[w>=750?147:72,18,57,69]
export const cityPad=(w,h)=>h<440?shortPad(w):bannerHeight(w,h)?
 [23,bannerHeight(w,h)+42,64,106]:sheet(w,h)?[16,h>560?180:116,16,108]:
 [railWidth(w,h)+(w<980?22:38),h>660?55:49,w<980?48:69,h>660?119:104]
export const districtPad=(w,h)=>h<440?shortPad(w):bannerHeight(w,h)?
 [30,bannerHeight(w,h)+28,65,108]:sheet(w,h)?[27,h>560?194:125,31,114]:
 [railWidth(w,h)+(w<980?30:51),h>660?61:43,w<980?64:91,h>660?111:94]
export function cityCamera(host){
 const w=host.clientWidth,h=host.clientHeight
 return camera(bbox,w,h,cityPad(w,h),10.2)
}
export function engine(host){
 if(!prepared){
  const url=URL.createObjectURL(new Blob([worker],{type:'text/javascript'}))
  setWorkerUrl(url);setWorkerCount(2);addProtocol('gaze',vector)
  prepared=true
 }
 const start=cityCamera(host)
 const map=new MapGL({
  container:host,...start,style:atlasStyle(),minZoom:Math.max(5,start.zoom-.12),maxZoom:18.6,maxPitch:65,
  attributionControl:false,canvasContextAttributes:{antialias:true,alpha:true},
  pixelRatio:Math.min(devicePixelRatio,1.65),renderWorldCopies:false,
  dragRotate:true,doubleClickZoom:false,boxZoom:false,touchPitch:true,fadeDuration:130,
  collectResourceTiming:false,refreshExpiredTiles:false
 })
 map.getCanvas().setAttribute('aria-label','Shenzhen night-light map. Scroll or pinch to zoom, drag to move, or choose a district.')
 return map
}
const states=(map,id,rows,vals)=>{
 for(const f of rows.features)map.setFeatureState({source:id,id:f.id},{share:vals[f.id].share??-1})
}
const stops=(...args)=>['interpolate',['linear'],['zoom'],...args]
export function showLayer(map,frame,mode,image,detail){
 const areaMode=mode==='regions'
 map.setLayoutProperty('texture','visibility',['day','population'].includes(mode)?'none':'visible')
 map.setPaintProperty('sat','raster-resampling',mode==='population'?'nearest':'linear')
 if(image)map.getSource('light').updateImage({image,coordinates:corners(mode)})
 map.setPaintProperty('sat','raster-opacity',areaMode?0:['population','day'].includes(mode)?stops(11,.97,13,.86,14,.62,15,mode==='day'?.2:.43):stops(9,.88,10.8,.84,13,.70,14,.49,15,.18,17,.11))
 map.getSource('areas').setData(regionLabels(reg,areaMode?frame.regs:null))
 map.getSource('villages').setData(regionLabels(sub,areaMode?frame.subs:null))
 states(map,'districts',reg,frame.regs);states(map,'wards',sub,frame.subs)
 zoneDisplay(map,areaMode,detail)
}
export function zoneDisplay(map,areaMode,detail){
 map.setPaintProperty('district-color','fill-opacity',(areaMode&&!detail) ? .86 : 0)
 map.setPaintProperty('ward-color','fill-opacity',areaMode&&detail?stops(10,.85,11.8,.82,12.7,.74,14,.42,15,.145):0)
 map.setLayoutProperty('zone-cities','visibility',detail?'none':'visible')
 map.setLayoutProperty('zone-names','visibility',detail?'visible':'none')
 map.setLayoutProperty('zone-edges','visibility',detail?'visible':'none')
}
export function toggleSurvey(map,visible){
 for(const k of fieldLayers)map.setLayoutProperty(k,'visibility',visible?'visible':'none')
}
export function updateSurvey(map,data){
 for(const name of ['cells','path','model'])map.getSource(name).setData(data[name])
 map.getSource('fieldSurface').setData({type:'FeatureCollection',features:[]})
}
export function updateFieldGrid(map,data){
 if(data.field.length<3)return
 const bounds=map.getBounds()
 const near=data.field.length<=1000?data.field:data.field.filter(p=>p.longitude>=bounds.getWest()-.002&&p.longitude<=bounds.getEast()+.002&&p.latitude>=bounds.getSouth()-.002&&p.latitude<=bounds.getNorth()+.002)
 map.getSource('fieldSurface').setData(fieldShade(near))
}

