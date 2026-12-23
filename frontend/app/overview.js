import streets from './streets.json' with {type:'json'}
const roads=streets.features.map(f=>({p:f.geometry.coordinates,major:['primary','secondary','tertiary'].includes(f.properties.highway)}))
const [west,south,east,north]=streets.bbox
export function renderOverview(host,{sites,candidates,selectedRank,onSelect}){
 host.innerHTML='<canvas tabindex="0" aria-label="Surveyed cells and proposed test sites. Drag to pan, use plus or minus to zoom."></canvas><div class="mapKeys"><button aria-label="Zoom in">+</button><button aria-label="Zoom out">−</button><button aria-label="Fit survey">⌖</button></div><div class="mapReadout"></div><div class="mapScale"></div><a class="mapCredit" target="_blank" rel="noopener" href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors · ODbL</a>'
 const canvas=host.querySelector('canvas'),ctx=canvas.getContext('2d'),readout=host.querySelector('.mapReadout'),scale=host.querySelector('.mapScale')
 const all=[...sites,...candidates]
 const zero=all[0].longitude,lon=lng=>zero+((lng-zero+540)%360)-180
 const ys=all.map(s=>s.latitude),xs=all.map(s=>lon(s.longitude))
 const cx=(Math.min(...xs)+Math.max(...xs))/2,cy=(Math.min(...ys)+Math.max(...ys))/2,k=111195*Math.max(.01,Math.cos(cy*Math.PI/180))
 const spanX=Math.max(175,(Math.max(...xs)-Math.min(...xs))*k),spanY=Math.max(175,(Math.max(...ys)-Math.min(...ys))*111195)
 const local=all.some(s=>s.latitude>=south&&s.latitude<=north&&s.longitude>=west&&s.longitude<=east)
 let w,h,zoom=1,ox=0,oy=0,m=1,drag,pins=[],dots=[]
 const x=v=>(lon(v)-cx)*k*m+w/2+ox,y=v=>(cy-v)*111195*m+h/2+oy
 const coord=s=>[x(s.longitude),y(s.latitude)]
 const draw=()=>{
  const ratio=Math.min(2,window.devicePixelRatio||1)
  w=host.clientWidth;h=host.clientHeight
  if(!w||!h)return
  canvas.width=w*ratio;canvas.height=h*ratio;ctx.setTransform(ratio,0,0,ratio,0,0)
  m=Math.min((w-76)/spanX,(h-96)/spanY)*zoom
  ctx.fillStyle='#efeee5';ctx.fillRect(0,0,w,h)
  let unit=10**Math.floor(Math.log10(80/m))
  if(unit*m<16)unit*=5;else if(unit*m<36)unit*=2
  const step=unit*m
  ctx.beginPath()
  for(let i=(ox+w/2)%step;i<w;i+=step){ctx.moveTo(i,0);ctx.lineTo(i,h)}
  for(let i=(oy+h/2)%step;i<h;i+=step){ctx.moveTo(0,i);ctx.lineTo(w,i)}
  ctx.lineWidth=.7;ctx.strokeStyle='#e3e2d8';ctx.stroke()
  scale.style.width=step+'px';scale.textContent=unit>=1000?unit/1000+' km':Number(unit.toPrecision(4))+' m'
  if(local)for(const major of [false,true]){
   ctx.beginPath()
   for(const r of roads)if(r.major===major){
    let first=true
    for(const p of r.p){const u=x(p[0]),v=y(p[1]);if(first)ctx.moveTo(u,v);else ctx.lineTo(u,v);first=false}
   }
   ctx.lineCap='round';ctx.strokeStyle=major?'#b2b8b0':'#d3d6cc'
   ctx.lineWidth=Math.min(major?6:3,Math.max(major?1.65:.8,m*(major?13:5)));ctx.stroke()
  }
  dots=sites.map(s=>({p:coord(s),s}))
  ctx.fillStyle='#307769';ctx.strokeStyle='#f3f0e3';ctx.lineWidth=.8
  for(const {p:[u,v]} of dots){
   ctx.beginPath();ctx.arc(u,v,Math.max(2,Math.min(5,8*m)),0,7);ctx.fill();ctx.stroke()
  }
  pins=[]
  for(const c of candidates){
   const [u,v]=coord(c)
   let a=u,b=v-14
   for(let n=0;n<48&&pins.some(t=>Math.hypot(t.a-a,t.b-b)<30);n++){
    const d=31+14*Math.floor(n/8);a=u+Math.cos(n*2.4)*d;b=v+Math.sin(n*2.4)*d
   }
   pins.push({a,b,c,u,v})
  }
  for(const {a,b,c,u,v} of pins){
   const active=c.rank===selectedRank
   ctx.beginPath();ctx.moveTo(u,v);ctx.lineTo(a,b);ctx.lineWidth=1.5;ctx.strokeStyle='#bd4523';ctx.stroke()
   ctx.beginPath();ctx.arc(u,v,2.6,0,7);ctx.fillStyle='#bd4523';ctx.fill()
   ctx.beginPath();ctx.arc(a,b,active?14:11.5,0,7);ctx.fillStyle=active?'#bd4523':'#fffef8';ctx.fill();ctx.lineWidth=active?3:1.5;ctx.strokeStyle=active?'#fffdf9':'#bd4523';ctx.stroke()
   ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='500 12px Helvetica Neue, sans-serif';ctx.fillStyle=active?'#ffffff':'#91391b';ctx.fillText(c.rank,a,b)
  }
  readout.textContent=local?'Shenzhen · Survey corridor':'Survey coordinates · WGS84'
 }
 const zoomAt=(factor,u=w/2,v=h/2)=>{
  const next=Math.min(100,Math.max(1,zoom*factor))
  ox=(ox-u+w/2)*next/zoom+u-w/2;oy=(oy-v+h/2)*next/zoom+v-h/2;zoom=next
  if(zoom===1)ox=oy=0
  draw()
 }
 const [plus,minus,fit]=host.querySelectorAll('.mapKeys button')
 plus.onclick=()=>zoomAt(1.7);minus.onclick=()=>zoomAt(1/1.7);fit.onclick=()=>zoomAt(.001)
 canvas.onwheel=e=>{e.preventDefault();zoomAt(e.deltaY<0?1.2:1/1.2,e.offsetX,e.offsetY)}
 canvas.onkeydown=e=>{if(['+','=','-','0'].includes(e.key))zoomAt(e.key==='0'?.001:e.key==='-'?.6:1.6)}
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.offsetX,y:e.offsetY,ox,oy}}
 const hit=e=>pins.find(p=>Math.hypot(p.a-e.offsetX,p.b-e.offsetY)<16)
 const inspect=e=>{
  const pin=hit(e)
  canvas.style.cursor=pin?'pointer':'grab'
  const d=dots.find(d=>Math.hypot(d.p[0]-e.offsetX,d.p[1]-e.offsetY)<6)
  readout.textContent=pin?'Test '+pin.c.rank+' · '+pin.c.label:d?Number(d.s.value.toFixed(3))+' lx · '+d.s.samples+' readings':local?'Shenzhen · Survey corridor':'Survey coordinates · WGS84'
 }
 canvas.onpointermove=e=>{
  if(!drag)return inspect(e)
  const dx=e.offsetX-drag.x,dy=e.offsetY-drag.y
  if(Math.hypot(dx,dy)>4)drag.moved=true
  if(drag.moved){ox=drag.ox+dx;oy=drag.oy+dy;draw()}
 }
 canvas.onpointercancel=()=>drag=null
 canvas.onpointerup=e=>{
  const p=hit(e),move=drag?.moved;drag=null
  if(!move&&p)onSelect(p.c.rank);else inspect(e)
 }
 const obs=new ResizeObserver(draw);obs.observe(host);draw()
 return ()=>obs.disconnect()
}
