import {bbox,reg,sub} from './data.js'

// Small north-up locator. This uses the same geographic extents and boundaries
// as the main map, including islands and holes. Round only the drawing paths.
const ns='http://www.w3.org/2000/svg'
const [west,south,east,north]=bbox
const mercator=lat=>Math.asinh(Math.tan(lat*Math.PI/180))
const degrees=180/Math.PI
const scale=300/(east-west)
const top=mercator(north)
const height=(top-mercator(south))*degrees*scale
const project=([lng,lat])=>[(lng-west)*scale,(top-mercator(lat))*degrees*scale]
function shape(geometry){
 const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates
 const rings=[]
 for(const polygon of polygons)for(const ring of polygon){
  const points=[]
  for(const coord of ring){
   const [x,y]=project(coord)
   const point=x.toFixed(1)+','+y.toFixed(1)
   if(point!==points.at(-1))points.push(point)
  }
  if(points.length>2)rings.push('M'+points.join('L')+'Z')
 }
 return rings.join('')
}
function element(name,attrs){
 const e=document.createElementNS(ns,name)
 for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v)
 return e
}
export function makeInset(button,reset){
 const svg=element('svg',{viewBox:'-5 -5 310 '+(height+10),'aria-hidden':'true','fill-rule':'evenodd','stroke-linejoin':'round'})
 button.append(svg)
 button.onclick=reset
 const parts=new Map()
 let active=0,ward=0
 const mark=element('circle',{r:5.5,'stroke-width':2.7})
 const zoneShape=element('path',{class:'localBoundary'})
 return (area,zone,location)=>{
  if(active===area&&ward===zone)return
  if(area&&!parts.size){
   for(const f of reg.features){
    const path=element('path',{d:shape(f.geometry)})
    parts.set(f.id,path)
    svg.append(path)
   }
   svg.append(zoneShape,mark)
  }
  parts.get(active)?.classList.remove('chosen')
  active=area;ward=zone
  button.hidden=!area
  if(!area)return
  const selected=parts.get(area)
  selected.classList.add('chosen')
  svg.insertBefore(selected,zoneShape)
  const f=zone?sub.features[zone-1]:null
  if(f&&location){
   const [x,y]=project(location)
   zoneShape.setAttribute('d',shape(f.geometry))
   mark.setAttribute('cx',x)
   mark.setAttribute('cy',y)
  }
  for(const el of [zoneShape,mark])el.style.display=f&&location?'':'none'
  const label=(f?.properties.en||reg.features[area-1].properties.en)+' in Shenzhen. Show the whole city'
  button.title=label
  button.setAttribute('aria-label',label)
 }
}
