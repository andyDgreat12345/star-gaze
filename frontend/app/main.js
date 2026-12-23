import {Vector3 as V} from './three/build/three.module.js'
import {heat,makeScene} from './scene.js'
import data from './district.json' with {type:'json'}
import {initTesting} from './testing.js'
import icons from './icons.json'
import {browserWorkspace} from './environment.js'
const {pop,buildings:B}=data
let S=data.samples, custom=false, currentName='', testing, storedData='' 
const $=id=>document.getElementById(id), txt=(id,v)=>$(id).textContent=v, on=(id,f)=>$(id).onclick=f
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
const streets=['Xinzhou Road','Hongli Road','Pengcheng 1st Road'],han=['新洲路','红荔路','鹏程一路']
const narrow=()=>innerWidth<=760||innerHeight<=540
let params=new URLSearchParams(location.hash.slice(1))
let index=clamp(parseInt(params.get('stop')||25,10)-1||0,0,S.length-1)
let mode=params.get('view')==='street',showPop=params.get('pop')==='1',showLight=true
let D=S.at(-1).d;const snap=d=>S.reduce((i,s,j)=>Math.abs(s.d-d)<Math.abs(S[i].d-d)?j:i,0)
const str=v=>v==null?'—':v.toLocaleString('en-US',{maximumFractionDigits:0}),lux=v=>v.toFixed(v<1?3:2)
let canvas=$('scene'),view,activeCell,customCell=null,playing=false,travel=S[index].d,cur=travel,last=0,dirty=true,stopped=true
let theta=2.05,tilt=.82,range=820,heading=0,pitch=.065,zoom=72,eye=+mode,now=new V(0,0,0),center=now.clone()
const toV=s=>new V(s.x,0,s.z)
function sampleAt(d){
 const j=S.findIndex(a=>a.d>d)
 if(j<1)return toV(d>=D?S.at(-1):S[0])
 let a=S[j-1],b=S[j];return toV(a).lerp(toV(b),(d-a.d)/(b.d-a.d))
}
function following(){
 const a=sampleAt(cur-10),b=sampleAt(cur+21)
 return Math.atan2(b.x-a.x,b.z-a.z)
}
function recenter(){
 const s=S[index],p=toV(s)
 if(narrow()){p.z+=42;p.x+=12}
 else{p.x+=Math.cos(theta)*(-range*.105);p.z-=Math.sin(theta)*(-range*.105)}
 center.copy(p)
}
function defaultView(){
 theta=2.47;tilt=.66;range=narrow()?665:704;heading=0;pitch=.072;zoom=73;recenter()
}
function compact(state){
 document.querySelector('aside').classList.toggle('compact',state);$('collapse').setAttribute('aria-expanded',!state)
}
document.querySelectorAll('[data-icon]').forEach(i=>i.outerHTML=icons[i.dataset.icon])
function onlyData(){
 const a=$('lab');if(browserWorkspace){a.textContent='Survey data';a.removeAttribute('href');a.setAttribute('role','button');a.tabIndex=0;a.onclick=()=>openGuide();a.onkeydown=e=>{if(e.key==='Enter')openGuide()}}
 else {const link=a.cloneNode(true);link.id='labDialog';link.style.cssText='display:flex;justify-content:center;padding:8px';document.querySelector('.content').append(link)}
}
onlyData()
function mark(){if(!view)return;dirty=true;if(stopped){stopped=false;requestAnimationFrame(frame)}}

function updateUI(){
 let s=S[index],v=pop.values[s.row][s.col]
 activeCell=view.cells.find(c=>c.r===s.row&&c.c===s.col)
 txt('road',s.roadName||streets[s.street]);txt('zh',s.roadZh||han[s.street])
 $('popmeta').textContent=v==null?'No WorldPop value at this location':'WorldPop 2020 · 86 × 92 m cell'
 if(custom&&s.timestamp)txt('surveyDate',s.timestamp)
 txt('lux',lux(s.lux));$('lux').style.setProperty('--reading',heat(s.lux));$('lux').title=s.n+' eligible '+(s.n===1?'reading':'readings')+' in a 20 m cell'
 $('summary').innerHTML='<b style="--reading:'+heat(s.lux)+'">'+lux(s.lux)+' lx</b> &nbsp;·&nbsp; '+str(v)+' est. residents';txt('residents',str(v));txt('current',String(index+1).padStart(2,'0'));txt('total','/ '+S.length)
 txt('tag',showPop?(showLight?lux(s.lux)+' lx  ·  ':'')+str(v)+' residents':lux(s.lux)+' lx')
 $('pin').style.setProperty('--c',showLight?heat(s.lux):'#7cf3d1')
 $('play').disabled=S.length<2;$('scrub').disabled=S.length<2;$('prev').disabled=index===0;$('next').disabled=index===S.length-1
 $('scrub').value=Math.round(s.d);$('scrub').setAttribute('aria-valuetext',(s.roadName||streets[s.street])+', '+lux(s.lux)+' lux, '+str(v)+' estimated residents')
 const n=$('needle');n.style.left=100*s.d/D+'%';n.style.setProperty('--y',100*yAt(s.lux)/48+'%');n.style.setProperty('--c',heat(s.lux))
 for(let [i,b] of [...document.querySelectorAll('[data-jump]')].entries())b.classList.toggle('active',custom?+b.dataset.jump===index:i===s.street)
 txt('distance',Math.round(s.d)+' m / '+(S.length===1?'1 stop':D>999?(D/1000).toFixed(2)+' km':Math.round(D)+' m'))
 if(!document.body.matches('.city-on,.reporting')){
  $('aerial').setAttribute('aria-pressed',!mode);$('street').setAttribute('aria-pressed',mode)
 }
 document.body.classList.toggle('eye',mode)
 $('enter').innerHTML=icons[mode?'box':'footprints']+'<span>'+(mode?'Back to 3D map':'Enter street view')+'</span>'+icons['arrow-right']
 $('light').setAttribute('aria-checked',showLight);$('population').setAttribute('aria-checked',showPop)
 $('extra').hidden=!showPop;$('popchart').style.display=showPop?'block':'none';$('popLegend').hidden=!showPop||mode
 document.querySelector('.legend').hidden=!showLight
 document.querySelector('#gesture span').textContent=mode?'Drag to look around  ·  Use ← → to travel':'Drag to orbit  ·  Scroll to zoom  ·  Right-drag to pan'
 if(testing&&!playing&&!custom&&!document.body.matches('.city-on,.reporting')&&location.protocol!=='file:'&&location.hash!=='#test'){
  history.replaceState(null,'',location.pathname+location.search+'#stop='+(index+1)+'&view='+(mode?'street':'map')+(showPop?'&pop=1':''))
 }
 updateMini();mark()
}
let hintTimer
function hint(s){clearTimeout(hintTimer);txt('hint',s);hintTimer=setTimeout(()=>txt('hint',''),3400)}
function clearCell(){customCell=null;$('cellInfo').hidden=true;mark()}
function changeMode(v){
 txt('hint','');mode=v;heading=0;pitch=.072;zoom=73;clearCell();recenter()
 if(narrow())compact(innerHeight<640)
 updateUI();if(mode)hint('Modeled street · Drag to look around')
}
function setPlaying(v){
 playing=v;$('play').innerHTML=icons[v?'pause':'play'];$('play').title=v?'Pause':'Play survey';$('play').setAttribute('aria-label',$('play').title)
 if(v&&S.length<2){playing=false;return}if(v){last=0;clearCell();if(travel>=D-.1){cur=travel=0;index=0;recenter();now.copy(center)}heading=0;pitch=.07}
 updateUI()
}
function select(i,focus=true){
 if(playing)setPlaying(false)
 clearCell()
 index=clamp(i,0,S.length-1);travel=S[index].d
 if(focus)recenter()
 if(mode&&Math.abs(cur-travel)>100)cur=travel
 if(mode)heading=0
 updateUI()
}
function scale(z){
 if(!mode&&range>=1578&&z>1&&testing){
  testing.go('city',null,{action:'model'})
  range=narrow()?665:704;recenter();return
 }
 if(mode)zoom=clamp(zoom*z,35,96);else range=clamp(range*z,115,1580)
 mark()
}
on('enter',()=>testing.go(mode?'aerial':'street'))
on('prev',()=>select(index-1));on('next',()=>select(index+1));on('play',()=>setPlaying(!playing))
on('summary',()=>compact(false));on('collapse',()=>compact($('collapse').getAttribute('aria-expanded')==='true'))
on('plus',()=>scale(.78));on('minus',()=>scale(1.28));on('clear',clearCell)
on('reset',()=>{defaultView();clearCell();mark()})
on('compass',()=>{if(mode){heading=Math.PI-following();pitch=0}else{theta=0;recenter()}mark()})
on('light',()=>{showLight=!showLight;updateUI()})
on('population',()=>{showPop=!showPop;clearCell();updateUI();if(showPop)hint(mode?'Mint area · 2020 population cell':'Select a cell for its population estimate')})
document.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>select(+b.dataset.jump))
function openGuide(){
 if(playing)setPlaying(false);$('guide').showModal();$('guide').scrollTop=0
}
on('help',openGuide);on('sources',openGuide);on('close',()=>$('guide').close())
txt('model','The scene uses '+str(B.length)+' mapped building volumes. '+str(B.filter(b=>b.src===2).length)+' use mapped heights, '+str(B.filter(b=>b.src===1).length)+' use floor counts at 3.15 m per level, '+str(B.filter(b=>b.src===3).length)+' use 2020 CNBH model estimates and '+str(B.filter(b=>b.src===0).length)+' use illustrative heights based on building type or footprint.')
function download(name,type,data){
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
on('geo',()=>download('Futian-map-ODbL.json','application/json',JSON.stringify({source:data.source,supplement:'Overture Maps Foundation 2026-12-16, Qian Shi et al. 2023 https://doi.org/10.5281/zenodo.8174931 (CC BY 4.0), simplified and filtered',coordinates:'lon = 114.0453 + x/102693, lat = 22.5515 - z/111195. Height code src 2 mapped, 1 floor estimate, 3 CNBH 2020 model (Wanben Wu, https://doi.org/10.5281/zenodo.7064268, CC BY 4.0), 0 illustrative',buildings:B,roads:data.roads,land:data.land,crossings:data.crossings})))
on('csv',()=>download(custom?'Futian-current-segment.csv':'Futian-2026-08-15.csv','text/csv;charset=utf-8','stop,road,meters,lat,lon,median_lux,readings_in_20m_cell,worldpop_2020_grid_id,est_residents_per_cell,source,license\r\n'+S.map((s,i)=>[i+1,(s.roadName||streets[s.street]).replaceAll(',',' '),s.d,s.lat,s.lon,s.lux,s.n,'r'+s.row+'c'+s.col,pop.values[s.row][s.col],'WorldPop and CIESIN via Esri https://doi.org/10.5258/SOTON/WP00645','CC BY 4.0'].join(',')).join('\r\n')))
let scaleLog=Math.log(34);const yAt=v=>45-41*Math.log1p(v)/scaleLog
function chart(){
 scaleLog=Math.log1p(Math.max(1,...S.map(p=>p.lux)))
 const curve=S.map(s=>[800*s.d/D,yAt(s.lux)].join(',')).join(' ')
 $('chart').querySelector('svg').innerHTML='<defs><linearGradient id="heat">'+S.map(s=>'<stop offset="'+(s.d/D)+'" stop-color="'+heat(s.lux)+'"/>').join('')+'</linearGradient></defs><polygon points="0,48 '+curve+' 800,48" fill="url(#heat)" opacity=".18"/><polyline points="'+curve+'" stroke="url(#heat)" fill="none" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>'
 const counts=S.map(s=>pop.values[s.row][s.col]),maximum=Math.max(1,...counts)
 const cells=S.map((s,i)=>{
  let a=i>0?(s.d+S[i-1].d)/2:0,b=i<S.length-1?(s.d+S[i+1].d)/2:D
  return counts[i]==null?'':'M'+(a*800/D)+',47 V'+(47-37*counts[i]/maximum)+' H'+(b*800/D)+' V47Z'
 }).join(' ')
 $('chart').querySelector('svg').insertAdjacentHTML('afterbegin','<path id="popchart" d="'+cells+'" stroke="#7cf3d1" stroke-width="1.2" fill="#7cf3d1" stroke-opacity=".65" fill-opacity=".14" vector-effect="non-scaling-stroke"/>')
 let r=$('scrub');r.max=Math.round(D);r.oninput=()=>select(snap(+r.value))
 r.onpointermove=e=>{
  if(e.pointerType!=='mouse')return
  const b=r.getBoundingClientRect(),p=clamp((e.clientX-b.left)/b.width,0,1),s=S[snap(p*D)]
  $('bubble').hidden=false;$('bubble').style.left=clamp(p*100,15,85)+'%';txt('bubble',Math.round(s.d)+' m · '+lux(s.lux)+' lx'+(showPop?' · '+str(pop.values[s.row][s.col])+' est. residents':''))
 };r.onpointerleave=()=>$('bubble').hidden=true
 r.onkeydown=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();e.stopPropagation();select(index+(['ArrowRight','ArrowUp'].includes(e.key)?1:-1))}}
}
const minimap=document.querySelector('#mini canvas'),ctx=minimap.getContext('2d')
function updateMini(){
 if(!mode||!view)return
 let s=S[index]
 ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#0b1726';ctx.fillRect(0,0,392,300)
 ctx.setTransform(.68,0,0,.68,196-s.x*.68,150-s.z*.68)
 function draw(a){ctx.beginPath();for(let p of a)ctx.lineTo(...p)}
 ctx.fillStyle='#2e4256';for(let b of B){draw(b.p);ctx.fill()}
 for(let r of data.roads){ctx.strokeStyle='#44566c';ctx.lineWidth=r.w;draw(r.pts);ctx.stroke()}
 if(showPop)for(let cell of view.cells){
  ctx.fillStyle='rgba(76,242,212,'+Math.min(.7,cell.v/1600)+')';ctx.fillRect(cell.x-pop.dx/2,cell.z-pop.dz/2,pop.dx-2,pop.dz-2)
 }
 ctx.lineWidth=6
 for(let i=1;i<S.length;i++){let a=S[i-1],b=S[i];ctx.strokeStyle=showLight?heat(a.lux):'#c5dded';draw([[a.x,a.z],[b.x,b.z]]);ctx.stroke()}
 ctx.beginPath();ctx.arc(s.x,s.z,11,0,Math.PI*2);ctx.fillStyle='#0e2633';ctx.fill();ctx.strokeStyle='#ffffff';ctx.lineWidth=5;ctx.stroke()
}
let pointers=new Map(),moved=0
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,e);moved=pointers.size===1?0:10}
function move(dx,dy,pan){
 if(mode){heading+=dx*.005;pitch=clamp(pitch+dy*.004,-1.15,1.15)}
 else if(!pan){theta-=dx*.005;tilt=clamp(tilt+dy*.004,.21,1.54)}
 else{
  let k=range*.95/canvas.clientHeight
  center.x=clamp(center.x-k*(Math.cos(theta)*dx+Math.sin(theta)*dy),-1120,1120)
  center.z=clamp(center.z-k*(-Math.sin(theta)*dx+Math.cos(theta)*dy),-1320,1320)
 }
 mark()
}
canvas.onpointermove=e=>{
 let prev=pointers.get(e.pointerId)
 if(!prev)return
 const dx=e.clientX-prev.clientX,dy=e.clientY-prev.clientY;moved+=Math.abs(dx)+Math.abs(dy)
 pointers.set(e.pointerId,e)
 if(pointers.size===2){
  const p=[...pointers.values()].find(p=>p.pointerId!==e.pointerId),dist=q=>Math.hypot(p.clientX-q.clientX,p.clientY-q.clientY)
  scale(dist(prev)/Math.max(5,dist(e)));if(!mode)move(dx/2,dy/2,true)
 }else if(moved>3)move(dx,dy,e.buttons===2||e.shiftKey)
}
canvas.onpointerup=e=>{
 pointers.delete(e.pointerId)
 if(moved>6||mode||e.button===2)return
 const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top
 const target=view.targetAt(x,y);if(target){testing?.go('plan',target.rank);return}
 let best=-1,d=showPop?10:26
 if(showLight)S.forEach((p,i)=>{let q=view.project(p.x,1,p.z),a=Math.hypot(q.x-x,q.y-y);if(q.ok&&a<d){d=a;best=i}})
 if(best>=0){select(best,false);return}
 const cell=view.pick(x,y)
 if(cell){
  if(playing)setPlaying(false);customCell=cell;$('cellInfo').hidden=false;txt('cellNumber',str(cell.v)+' residents')
  txt('cellLoc','Est. · '+(22.5515-cell.z/111195).toFixed(4)+'° N  '+(114.0453+cell.x/102693).toFixed(4)+'° E')
  mark()
 }
}
canvas.onpointercancel=e=>pointers.delete(e.pointerId)
canvas.onwheel=e=>{e.preventDefault();scale(Math.exp(clamp(e.deltaY*.0015,-.4,.4)))}
window.onkeydown=e=>{
 if(!view||document.querySelector('dialog[open]')||document.body.matches('.city-on,.reporting')||['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return
 if(e.key==='ArrowLeft'||e.key==='ArrowDown')select(index-1)
 if(e.key==='ArrowRight'||e.key==='ArrowUp')select(index+1)
 if(e.key==='Escape'&&mode)changeMode(false)
 if(e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();setPlaying(!playing)}
}
let labels=[]
function drawLabels(){
 const s=S[index],pin=view.project(s.x,2.5,s.z)
 $('pin').hidden=mode||eye>.2||!pin.ok||(!showLight&&!showPop)
 $('pin').style.left=pin.x+'px';$('pin').style.top=pin.y+'px'
 $('compass').firstElementChild.style.transform='rotate('+((mode?following()+heading-Math.PI:theta)*180/Math.PI)+'deg)'
 let points=[],count=0
 function label(text,x,y,z,kind=''){
  const q=view.project(x,y,z)
  if(!q.ok||q.x<45||q.y<32||q.x>canvas.clientWidth-52||q.y>canvas.clientHeight-48)return
  if(Math.abs(q.x-pin.x)<99&&Math.abs(q.y-pin.y+35)<54)return
  if(points.some(p=>Math.abs(q.x-p.x)<119&&Math.abs(q.y-p.y)<53))return
  points.push(q)
  if(!labels[count]){let l=document.createElement('span');$('labels').append(l);labels.push(l)}
  let el=labels[count++];el.className='place '+kind;el.hidden=false;el.textContent=text;el.style.left=q.x+'px';el.style.top=q.y+'px'
 }
 if(mode&&eye>.9&&showLight){
  let j=S.findIndex(a=>a.d>cur+7)
  if(j>=0&&Math.abs(heading%6.283)<1.45){
   let s=S[j],q=view.project(s.x,.27,s.z)
   if(q.ok&&q.x>72&&q.x<canvas.clientWidth-72&&q.y>128&&q.y<canvas.clientHeight-140){
    if(!labels[count]){let l=document.createElement('span');$('labels').append(l);labels.push(l)}
    const el=labels[count++];el.hidden=false;el.className='place upcoming';el.textContent=lux(s.lux)+' lx  ·  '+Math.round(s.d-cur)+' m ahead';el.style.left=q.x+'px';el.style.top=q.y+'px';el.style.setProperty('--c',heat(s.lux))
   }
  }
 }
 if(!mode&&eye<.2){
  if(showPop){
   for(let cell of view.cells)if(Math.hypot(cell.x-now.x,cell.z-now.z)<range*.345)label(str(cell.v),cell.x,cell.h+3,cell.z,'poptag')
  }else{
   label('Hongli Rd',32,13,82);label('Xinzhou Rd',-107,10,-232)
   label('Pengcheng 1st Rd',145,11,261);label('Lianhuashan Park',185,27,-279,'park')
   label('Fuzhong Rd',-9,10,468);label('Mintian Rd',246,15,278)
   label('Lianhua Rd',-350,12,-551);label('Jingtian',-525,78,-155)
  }
 }
 for(let i=count;i<labels.length;i++)labels[i].hidden=true
}
function frame(t){
 if(document.body.matches('.city-on,.reporting')){stopped=true;last=0;return}
 let dt=last?Math.min(.08,(t-last)/1000):.016;last=t
 if(playing){
  travel=Math.min(D,travel+dt*(mode?11.5:31))
  const i=snap(travel)
  if(i!==index){index=i;updateUI();recenter()}
  if(travel===D)setPlaying(false)
 }
 const ease=1-Math.exp(-dt*8),reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
 cur+=(travel-cur)*(playing||reduce?1:ease)
 if(Math.abs(cur-travel)<.04)cur=travel
 now.lerp(center,reduce?1:ease)
 eye=clamp(eye+Math.sign(+mode-eye)*(reduce?1:dt*1.15),0,1)
 const mix=eye*eye*(3-2*eye),pos=now.clone().add(new V(Math.sin(theta)*Math.cos(tilt),Math.sin(tilt),Math.cos(theta)*Math.cos(tilt)).multiplyScalar(range))
 const road=sampleAt(cur);road.y=1.7
 const dir=following()+heading,look=road.clone().add(new V(Math.sin(dir)*Math.cos(pitch),Math.sin(pitch),Math.cos(dir)*Math.cos(pitch)).multiplyScalar(42))
 pos.lerp(road,mix);const target=now.clone().lerp(look,mix)
 const angle=narrow()?56:44
 view.render({position:pos,target,fov:angle+(zoom-angle)*mix,selected:index,showPop,showLight,cell:customCell||activeCell,eye:mix})
 drawLabels()
 dirty=playing||eye!==+mode||Math.abs(cur-travel)>.01||now.distanceTo(center)>.12
 if(dirty)requestAnimationFrame(frame);else{stopped=true;last=0}
}
const startSegments=document.querySelector('.segments').innerHTML
function changeSurvey(samples,info={}){
 if(playing)setPlaying(false)
 if(!view)return false
 clearCell()
 custom=!!samples;S=samples||data.samples;D=Math.max(S.at(-1).d,1)
 index=custom?Math.floor(S.length/2):24
 if(info.index!=null)index=clamp(info.index,0,S.length-1)
 travel=cur=S[index].d
 mode=false;eye=0;showLight=true;showPop=false
 currentName=info.name||'Futian'
 view.setRoute(S);view.setTargets([])
 $('surveyDate').textContent=info.date||'15 Aug 2026'
 document.querySelector('.time').hidden=custom
 const bar=document.querySelector('.segments')
 if(custom){
  bar.innerHTML=''
  for(const k of new Set([0,Math.floor(S.length/2),S.length-1])){
   const b=document.createElement('button');b.dataset.jump=k;b.textContent=S.length===1?'Single reading':k===0?'Start':k===S.length-1?'Finish':'Midpoint'
   bar.append(b)
  }
 }else bar.innerHTML=startSegments
 for(const b of bar.children)b.onclick=()=>select(+b.dataset.jump)
 defaultView();if(custom){range=clamp(D*1.25,190,820);recenter()}
 now.copy(center);chart();updateUI();return true
}
function focusTest(candidate){
 const [m]=view.setTargets([candidate]);if(!m)return
 mode=false;eye=0;range=360;tilt=.99;center.set(m.x,0,m.z);now.copy(center)
 $('targetInfo').hidden=false
 txt('targetName','Test '+candidate.rank+' · '+candidate.reason)
 txt('targetCoords',candidate.latitude.toFixed(5)+', '+candidate.longitude.toFixed(5))
 updateUI()
}
function clearTarget(){view?.setTargets([]);$('targetInfo').hidden=true;mark()}
on('dismissTarget',()=>{clearTarget();defaultView();mark()})
on('returnPlan',()=>testing.go('plan'))
function boot(){
 try{
  view=makeScene(canvas);defaultView();now.copy(center)
  chart();updateUI();$('loading').hidden=true
  window.addEventListener('resize',()=>{view.resize();if(narrow()&&innerHeight<565)compact(true);mark()})
  if(innerHeight<640&&innerWidth<760)compact(true)
 }catch(e){console.error(e);txt('loading','The 3D view needs WebGL 2. Open in a current browser with hardware acceleration enabled.')}
}
boot()
testing=initTesting({ready:!!view,changeSurvey,focusTest,clearTarget,download,hint,
 pause(){if(playing)setPlaying(false)},
 focusReading(xy,population){
  if(!view)return
  if(population)showPop=true
  if(xy){
   let distance=Infinity,choice=index
   for(const [i,s] of S.entries()){
    const d=Math.hypot((s.lon-xy[0])*102693,(s.lat-xy[1])*111195)
    if(d<distance){distance=d;choice=i}
   }
   select(choice)
   if(distance>80)hint('Nearest modeled reading · '+Math.round(distance)+' m away')
  }else updateUI()
 },
 openMap(street){if(!view)return;view.resize();changeMode(street);mark()},
 resize(){if(view){view.resize();mark()}},
 showSource:openGuide})
