import {Vector3} from '../three/build/three.module.js'
import {makeScene,heat} from '../scene.js'
import {fmt,ward,sub,which,district,clamp,timeLabel} from './data.js'
import {readLocalTile} from './map.js'
import {neighborhood} from './street-model.js'
import icons from '../icons.json'

const $=id=>document.getElementById(id)
const text=(id,value)=>{if($(id).textContent!==value)$(id).textContent=value}
const add=(p,q,v)=>[p[0]+q[0]*v,p[1]+q[1]*v]
const roadName=r=>r.name||['Motorway','Major road','Main road','Secondary road','Local road','Local street','Access road','Path'][r.g]
const pauseFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
const heading=(from,to)=>Math.atan2(to[0]-from[0],from[1]-to[1])
const folded=()=>innerWidth<820||innerHeight<630
function inset(model){
 const c=$('streetMini'),ctx=c.getContext('2d'),size=380,scale=.71
 const base=document.createElement('canvas')
 base.width=base.height=Math.ceil(1100*scale)
 const g=base.getContext('2d')
 g.fillStyle='#0c1b2a';g.fillRect(0,0,base.width,base.height)
 g.translate(base.width/2,base.height/2);g.scale(scale,scale);g.lineCap='round';g.lineJoin='round'
 function path(pts){
  g.beginPath()
  g.moveTo(...pts[0])
  for(let i=1;i<pts.length;i++)g.lineTo(...pts[i])
 }
 g.fillStyle='#253f54'
 for(const b of model.buildings){path(b.p);g.fill()}
 for(const r of model.roads){path(r.pts);g.strokeStyle=r.g>=5?'#516678':'#8497a3';g.lineWidth=Math.max(1.8,r.w*.67);g.stroke()}
 path([model.path.pieces[0].a,...model.path.pieces.map(v=>v.b)])
 g.lineWidth=11;g.strokeStyle='#072536';g.stroke()
 g.lineWidth=5.4;g.strokeStyle='#75ffdc';g.stroke()
 for(const s of model.samples){g.fillStyle=heat(s.lux);g.beginPath();g.arc(s.x,s.z,6,0,Math.PI*2);g.fill()}
 return (p,theta)=>{
  ctx.fillStyle='#0c1b2a';ctx.fillRect(0,0,c.width,c.height)
  ctx.save();ctx.translate(size/2,c.height/2)
  ctx.drawImage(base,-base.width/2-p[0]*scale,-base.height/2-p[1]*scale)
  ctx.rotate(theta)
  ctx.fillStyle='#66f9d362';ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,71,-2.23,-.91);ctx.fill()
  ctx.strokeStyle='#0a1e2e';ctx.lineWidth=5;ctx.fillStyle='white';ctx.beginPath();ctx.moveTo(0,-22);ctx.lineTo(14,13);ctx.lineTo(0,7);ctx.lineTo(-14,13);ctx.closePath();ctx.stroke();ctx.fill()
  ctx.restore()
 }
}
export function streetViewer(api){
 const root=$('streetScene'),canvas=$('streetWorld'),panel=$('streetPanel'),slider=$('streetRange')
 let generation=0,request,scene,model,mini,frame,fieldDate,renderer
 let yaw=0,pitch=.075,fov=71,distance=0,showCell=true,last=0,drag,playing=false
 let frameID=0,prev=0,streetXY,opener
 const position=new Vector3(),target=new Vector3()
 const loading=$('streetLoading')
 const visible=()=>!root.hidden
 function show(active){
  root.hidden=!active
  $('street').setAttribute('aria-pressed',active)
  $('city').setAttribute('aria-pressed',!active)
  root.parentElement.classList.toggle('eye-level',active)
  for(const child of root.parentElement.children)if(child!==root)child.inert=active
 }
 function fold(val){
  panel.classList.toggle('folded',val)
  $('streetFold').setAttribute('aria-expanded',!val)
 }
 function play(v){
  playing=!!v;prev=0
  if(playing&&distance>=model.path.length-.1)distance=0
  const btn=$('streetPlay')
  btn.setAttribute('aria-pressed',playing)
  btn.setAttribute('aria-label',playing?'Pause street model':'Play street model')
  btn.innerHTML=icons[playing?'pause':'play']
  if(playing)requestDraw()
 }
 function close(back=false){
  if(!visible())return
  const xy=streetXY
  generation++;request?.abort();cancelAnimationFrame(frameID);frameID=0
  play(false);show(false)
  scene?.dispose(true)
  scene=model=mini=drag=streetXY=null
  renderer?.setSize(1,1,false)
  delete root.dataset.ready
  if(back){
   if(xy)api.returnToMap(xy)
   opener?.focus({preventScroll:true})
  }
 }
 function update({p,xy,road},cell){
  const d=district(which(...xy)),z=ward(which(...xy,sub))
  text('streetArea',(z?.en||'Shenzhen')+(d&&d.en!==z?.en?' · '+d.en:''))
  text('streetRoad',roadName(road))
  text('streetModelSource',(road.g<2?'Major road model':'Street model')+' · '+Math.round(model.path.gap)+' m from selection')
  text('streetCoordinates',xy[1].toFixed(5)+'° N  ·  '+xy[0].toFixed(5)+'° E')
  text('streetPop',cell?fmt(cell.v,0):'—')
  text('streetPopUnit',cell?' est. residents':' No estimate here')
  $('streetCell').disabled=!cell
  $('streetCell').setAttribute('aria-checked',!!cell&&showCell)
  const pixel=frame.get(...xy)
  text('streetNight',pixel?pixel.label:'—')
  text('streetWhen','VIIRS · '+timeLabel(frame.date)+' · 500 m')
  let near=null,best=25
  for(const item of model.samples){
   const gap=Math.hypot(item.x-p[0],item.z-p[1])
   if(gap<=best){near=item;best=gap}
  }
  text('streetLux',near?fmt(near.lux,3)+' lx':'')
  $('streetLux').style.setProperty('--reading',near?heat(near.lux):'')
  text('streetNearest',near?'Cell '+Math.round(best)+' m away · '+fieldDate:model.hidden?'Survey layer hidden':'No surveyed cell within 25 m')
  text('streetCompact',(cell?fmt(cell.v,0)+' est. residents · 2020':'No population estimate')+(near?' · '+fmt(near.lux,3)+' lx nearby':''))
  text('streetMeters',Math.round(distance)+' / '+Math.round(model.path.length)+' m')
  slider.value=distance
  slider.setAttribute('aria-valuetext',Math.round(distance)+' metres')
  $('streetPrev').disabled=distance<.05
  $('streetNext').disabled=distance>=model.path.length-.05
  root.dataset.distance=distance.toFixed(1)
  root.dataset.xy=xy.join(',')
 }
 function requestDraw(){
  if(!frameID&&scene&&visible())frameID=requestAnimationFrame(draw)
 }
 function draw(t){
  frameID=0
  if(!scene||!visible())return
  if(playing){
   if(prev)distance=Math.min(model.path.length,distance+Math.min(115,t-prev)*.006)
   prev=t
   if(distance>=model.path.length)play(false)
  }
  const point=model.at(distance),{p,xy}=point
  streetXY=xy
  const ahead=model.at(distance+8).p,behind=model.at(distance-6).p
  const theta=heading(behind,ahead)+yaw
  const [x,z]=add(p,[Math.sin(theta),-Math.cos(theta)],Math.cos(pitch))
  position.set(p[0],1.7,p[1]);target.set(x,1.7+Math.sin(pitch),z)
  const cell=model.cellAt(xy)
  scene.render({position,target,fov,selected:-1,showPop:showCell,showLight:true,cell,eye:1})
  $('streetNorth').firstElementChild.style.transform='rotate('+(theta-.7854)+'rad)'
  if(t-last>80||!playing||distance===0){update(point,cell);mini(p,theta);last=t}
  if(playing)requestDraw()
 }
 function adjust(delta){
  if(!scene)return
  play(false);distance=clamp(distance+delta,0,model.path.length);requestDraw()
 }
 async function open(xy,latest,field,stamp,hidden){
  close()
  const ticket=++generation
  request=new AbortController()
  const signal=request.signal
  opener=document.activeElement
  show(true);loading.hidden=false
  fold(folded())
  $('streetBack').focus({preventScroll:true})
  try{
   await pauseFrame()
   if(ticket!==generation)return
   const view=await neighborhood(xy,k=>readLocalTile(k,signal),hidden?[]:field)
   if(ticket!==generation)return
   model=view;model.hidden=hidden;frame=latest;fieldDate=stamp
   distance=view.path.start;yaw=0;pitch=.075;fov=71;showCell=true;last=-Infinity
   slider.max=model.path.length
   $('streetCell').setAttribute('aria-checked','true')
   mini=inset(model)
   scene=makeScene(canvas,model,renderer)
   renderer=scene.renderer
   draw(performance.now())
   loading.hidden=true;root.dataset.ready='yes'
   canvas.focus({preventScroll:true})
  }catch(error){
   if(ticket!==generation)return
   close()
   api.announce(error.message.startsWith('No mapped street')?error.message:'This street could not load. Select another road or return to the 3D map.',6500)
   if(!error.message.startsWith('No mapped street'))console.warn('Street model:',error.message)
  }
 }
 $('streetBack').onclick=()=>close(true)
 $('streetFold').onclick=()=>fold(!panel.classList.contains('folded'))
 $('streetCell').onclick=()=>{showCell=!showCell;$('streetCell').setAttribute('aria-checked',showCell);requestDraw()}
 $('streetPrev').onclick=()=>adjust(-10);$('streetNext').onclick=()=>adjust(10)
 $('streetPlay').onclick=()=>play(!playing)
 $('streetNorth').onclick=()=>{yaw=0;pitch=.075;fov=71;requestDraw()}
 slider.oninput=()=>adjust(+slider.value-distance)
 canvas.onwheel=e=>{e.preventDefault();fov=clamp(fov+e.deltaY*.04,38,90);requestDraw()}
 canvas.onpointerdown=e=>{
  canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId)
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch}
 }
 canvas.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return
  const unit=fov*Math.PI/(180*canvas.clientHeight)
  yaw=drag.yaw-(e.clientX-drag.x)*unit
  pitch=clamp(drag.pitch+(e.clientY-drag.y)*unit,-1.03,1.4)
  requestDraw()
 }
 canvas.onlostpointercapture=()=>drag=null
 root.onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return}
  if(!scene||e.target===slider)return
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault()
   if(e.key==='ArrowUp'||e.key==='ArrowDown')adjust(e.key==='ArrowUp'?10:-10)
   else{yaw+=e.key==='ArrowLeft'?-.25:.25;requestDraw()}
  }
  if(e.key===' '&&e.target===canvas){e.preventDefault();play(!playing)}
 }
 canvas.addEventListener('webglcontextrestored',()=>{if(visible())requestDraw()})
 window.addEventListener('resize',()=>{if(scene&&visible()){if(folded())fold(true);scene.resize();requestDraw()}})
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing)play(false)})
 return {visible,open,close}
}
