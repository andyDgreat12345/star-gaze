// A software-only view keeps the local map, regions, survey and data inspection
// available on machines where WebGL 2 is disabled.
import {reg,sub,city,drawGeometry,ramp,ramps,mercY,imageAt,clamp} from './data.js'
import {relief} from './style.js'
import {cityCamera} from './map.js'
export function flatEngine(host){
 const canvas=document.createElement('canvas')
 canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none;outline-offset:-3px'
 canvas.tabIndex=0;canvas.setAttribute('aria-label','Shenzhen 2D map. Use plus and minus to zoom.')
 host.append(canvas)
 const ctx=canvas.getContext('2d'),events={},state={},layers={},setup=cityCamera(host)
 let xy=setup.center,z=setup.zoom,min=z-.12,w,h,bg,light,area=false,detail=false,dirty=false,visible=true
 let drag=null,moving=false
 const point=(lng,lat)=>({lng,lat,toArray:()=>[lng,lat]})
 const matrix=()=>512*2**z
 function project([x,y]){
  return {x:w/2+(x-xy[0])*matrix()/360,y:h/2+(mercY(xy[1])-mercY(y))*matrix()/(Math.PI*2)}
 }
 function unproject([x,y]){
  return point(xy[0]+(x-w/2)*360/matrix(),Math.atan(Math.sinh(mercY(xy[1])-(y-h/2)*Math.PI*2/matrix()))*180/Math.PI)
 }
 const pixel=(...p)=>{const {x,y}=project(p);return [x,y]}
 function emit(type,params){
  const list=[...(events[type]||[])]
  for(const a of list){if(a.once)api.off(type,a.fn);a.fn(params)}
 }
 function image(img,coordinates){
  const a=project(coordinates[0]),b=project(coordinates[2])
  ctx.drawImage(img,a.x,a.y,b.x-a.x,b.y-a.y)
 }
 function render(){
  dirty=false;ctx.fillStyle='#071220';ctx.fillRect(0,0,w,h)
  if(bg)image(bg,relief.corners)
  if(!area&&light){
   ctx.globalAlpha=.89;image(light.image,light.coordinates);ctx.globalAlpha=1
  }
  const wards=detail
  for(const [key,sets] of [['wards',sub],['districts',reg]]){
   if(key==='wards'&&!wards)continue
   for(const f of sets.features){
    const s=state[key+f.id]||{}
    drawGeometry(ctx,f.geometry,pixel)
    if(area&&wards===(key==='wards')){
     ctx.fillStyle='rgba('+ramp(ramps.regions,s.share??0).join(',')+',.79)';ctx.fill('evenodd')
    }
    if(s.dim||s.over){ctx.fillStyle=s.dim?'#06132466':'#ffffff18';ctx.fill('evenodd')}
    ctx.strokeStyle=s.focus?'#fff':key==='wards'?'#aff3ff70':'#d2eaffbb';ctx.lineWidth=s.focus?2:1;ctx.stroke()
   }
  }
  drawGeometry(ctx,city,pixel);ctx.strokeStyle='#ffe4b6';ctx.lineWidth=1.4;ctx.stroke()
  if(visible){
   for(const f of layers.path?.features||[]){
    ctx.beginPath()
    f.geometry.coordinates.forEach((p,k)=>k?ctx.lineTo(...pixel(...p)):ctx.moveTo(...pixel(...p)))
    ctx.lineWidth=2.2;ctx.strokeStyle='#99d9e3';ctx.stroke()
   }
   for(const f of layers.cells?.features||[]){
    ctx.beginPath();ctx.arc(...pixel(...f.geometry.coordinates),z>13?4:1.45,0,2*Math.PI)
    ctx.fillStyle=z>13?'rgb('+ramp(ramps.lux,f.properties.value)+')':'#99eafb';ctx.fill()
   }
  }
  const used=[]
  ctx.font='700 '+clamp(10+(z-8)*1.6,9,14)+'px Manrope, sans-serif';ctx.textAlign='center'
  for(const f of (wards?sub:reg).features){
   const {pin,en}=f.properties,[x,y]=pixel(...pin),a=ctx.measureText(en).width/2
   if(wards&&used.some(([a1,a2,b])=>Math.abs(y-b)<17&&x+a>a1&&x-a<a2))continue
   used.push([x-a,x+a,y])
   ctx.lineWidth=3;ctx.strokeStyle='#061224';ctx.strokeText(en,x,y);ctx.fillStyle='#fff';ctx.fillText(en,x,y)
  }
  emit('idle')
 }
 function redraw(){if(!dirty){dirty=true;requestAnimationFrame(render)}}
 function resize(){
  w=host.clientWidth;h=host.clientHeight
  const d=Math.min(devicePixelRatio,2);canvas.width=w*d;canvas.height=h*d
  ctx.setTransform(d,0,0,d,0,0);redraw()
 }
 function easeTo(target){
  moving=true;emit('movestart')
  const around=target.around,q=around&&project(around.toArray?.()||around)
  if(target.center)xy=target.center
  if(target.zoom!=null)z=clamp(target.zoom,min,15.8)
  if(q){
   const [x,y]=around.toArray?.()||around
   xy=[x,y];xy=unproject([w-q.x,h-q.y]).toArray()
  }
  moving=false;emit('zoom');emit('move');redraw();emit('moveend')
 }
 const api={
  on:(type,fn)=>{(events[type]??=[]).push({fn})},once:(type,fn)=>{(events[type]??=[]).push({fn,once:true})},
  off:(type,fn)=>{events[type]=(events[type]||[]).filter(e=>e.fn!==fn)},
  getZoom:()=>z,getPitch:()=>0,getBearing:()=>0,getCenter:()=>point(...xy),project,unproject,
  getMinZoom:()=>min,setMinZoom:n=>min=n,getMaxZoom:()=>15.8,
  getSource:key=>({setData:d=>{layers[key]=d;redraw()},updateImage:obj=>{light=obj;redraw()}}),
  setPaintProperty:(key,prop,value)=>{if(key==='sat'&&prop==='raster-opacity')area=value===0;redraw()},
  setFeatureState:({source,id},values)=>{state[source+id]={...state[source+id],...values};redraw()},
  setLayoutProperty:(key,p,v)=>{if(key==='field-points')visible=v==='visible';if(key==='zone-names')detail=v==='visible';redraw()},
  getBounds:()=>({getSouth:()=>unproject([0,h]).lat,getNorth:()=>unproject([0,0]).lat,getWest:()=>unproject([0,0]).lng,getEast:()=>unproject([w,0]).lng,contains:p=>{const {x,y}=project(p);return x>=0&&y>=0&&x<w&&y<h}}),
  queryRenderedFeatures:box=>visible&&Array.isArray(box)?(layers.cells?.features||[]).filter(f=>{const {x,y}=project(f.geometry.coordinates);return x>=box[0][0]&&y>=box[0][1]&&x<=box[1][0]&&y<=box[1][1]}):[],
  easeTo,jumpTo:easeTo,stop:()=>{},resize,isMoving:()=>moving
 }
 function eFor(e){return {originalEvent:e,lngLat:unproject([e.offsetX,e.offsetY]),point:{x:e.offsetX,y:e.offsetY}}}
 canvas.onwheel=e=>{e.preventDefault();easeTo({around:eFor(e).lngLat,zoom:z-clamp(e.deltaY/360,-.7,.7)})}
 canvas.onpointerdown=e=>{drag={x:e.offsetX,y:e.offsetY,dist:0};canvas.setPointerCapture(e.pointerId)}
 canvas.onpointermove=e=>{
  if(!drag){emit('mousemove',eFor(e));return}
  const dx=e.offsetX-drag.x,dy=e.offsetY-drag.y;drag.dist+=Math.hypot(dx,dy)
  if(!moving){moving=true;emit('movestart')}
  drag.x=e.offsetX;drag.y=e.offsetY
  xy=unproject([w/2-dx,h/2-dy]).toArray()
  emit('move');redraw()
 }
 canvas.onpointerup=e=>{
  if(!drag)return
  const click=drag.dist<6;drag=null
  if(moving){moving=false;emit('moveend')}
  if(click)emit('click',eFor(e))
 }
 canvas.onpointercancel=()=>{drag=null;moving=false}
 canvas.onpointerleave=()=>emit('mouseout')
 canvas.onkeydown=e=>{if(['+','=','-'].includes(e.key))easeTo({zoom:z+(e.key==='-'?-1:1)})}
 resize();imageAt(relief.image).then(img=>{bg=img;redraw()}).catch(()=>{})
 return api
}
