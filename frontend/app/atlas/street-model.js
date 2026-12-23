// Build an eye-level view from the same local z14 vector pack as the map.
// Positions are in metres east and south of the selected coordinate. This is
// a visualization of centerlines on a flat plane, never navigation advice.
import {VectorTile,PbfReader} from '../cartography/reader.mjs'
import {mercY,populationFrame,populationMeta,which,clamp} from './data.js'

const count=2**14,radius=915
const norm=([x,y])=>Math.hypot(x,y)
const dist=([a,b],[c,d])=>Math.hypot(a-c,b-d)
const along=([a,b],[c,d],v)=>[a+(c-a)*v,b+(d-b)*v]
const atKey=([x,y])=>Math.round(x*4)+','+Math.round(y*4)
function inRing([x,y],ring){
 let q=false
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [a,b]=ring[i],[c,d]=ring[j]
  if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)q=!q
 }
 return q
}
// Clip the padded tiles. Vertices crossing a tile border must still meet.
function clipped(a,b,rect){
 let u=0,v=1
 for(let k=0;k<2;k++){
  const delta=b[k]-a[k]
  if(delta===0){if(a[k]<rect[k]||a[k]>rect[k+2])return null;continue}
  const i=(rect[k]-a[k])/delta,j=(rect[k+2]-a[k])/delta
  u=Math.max(u,Math.min(i,j));v=Math.min(v,Math.max(i,j))
  if(u>=v)return null
 }
 return [along(a,b,u),along(a,b,v)]
}
function clipRing(pts,box){
 for(const edge of [0,1,2,3]){
  if(!pts.length)break
  const k=edge%2,b=box[edge],inside=p=>edge<2?p[k]>=b:p[k]<=b
  if(pts.every(inside))continue
  const out=[]
  let prev=pts.at(-1)
  for(const p of pts){
   if(inside(p)!==inside(prev))out.push(along(prev,p,(b-prev[k])/(p[k]-prev[k])))
   if(inside(p))out.push(p)
   prev=p
  }
  pts=out
 }
 return pts
}
function occupied(buildings){
 const bins=new Map(),s=v=>Math.floor(v/30)
 for(const b of buildings){
  if(b.base>2.5)continue
  const x=b.p.map(p=>p[0]),y=b.p.map(p=>p[1])
  for(let i=s(Math.min(...x));i<=s(Math.max(...x));i++)for(let j=s(Math.min(...y));j<=s(Math.max(...y));j++){
   const key=i*1024+j
   if(!bins.has(key))bins.set(key,[])
   bins.get(key).push(b)
  }
 }
 return p=>!!bins.get(s(p[0])*1024+s(p[1]))?.some(b=>inRing(p,b.p)&&!b.holes?.some(h=>inRing(p,h)))
}
export async function neighborhood([lng,lat],getTile,sites=[]){
 const size=40075016.68558*Math.cos(lat*Math.PI/180)/count
 const tx=(lng+180)*count/360,ty=(1-mercY(lat)/Math.PI)*count/2
 const location=([x,z])=>[(tx+x/size)*360/count-180,Math.atan(Math.sinh(Math.PI*(1-2*(ty+z/size)/count)))*180/Math.PI]
 const metric=([x,y])=>[((x+180)*count/360-tx)*size,((1-mercY(y)/Math.PI)*count/2-ty)*size]
 const roads=[],buildings=[],wanted=[]
 for(let i=Math.floor(tx-radius/size);i<=Math.floor(tx+radius/size);i++)
  for(let j=Math.floor(ty-radius/size);j<=Math.floor(ty+radius/size);j++)wanted.push([i,j])
 const tiles=await Promise.all(wanted.map(([i,j])=>getTile('14/'+i+'/'+j)))
 for(let k=0;k<tiles.length;k++){
  const buf=tiles[k]
  if(!buf?.byteLength)continue
  const {layers}=new VectorTile(new PbfReader(new Uint8Array(buf)))
  const [i,j]=wanted[k],west=(i-tx)*size,north=(j-ty)*size
  const box=[Math.max(-radius,west),Math.max(-radius,north),Math.min(radius,west+size),Math.min(radius,north+size)]
  for(const layer of [layers.buildings,layers.roads]){
   if(!layer)continue
   const step=size/layer.extent
   const point=p=>[west+p.x*step,north+p.y*step]
   for(let u=0;u<layer.length;u++){
    const f=layer.feature(u),[x0,y0,x1,y1]=f.bbox()
    if(west+x1*step<box[0]||north+y1*step<box[1]||west+x0*step>box[2]||north+y0*step>box[3])continue
    if(layer===layers.buildings){
     const {h,s,b=0}=f.properties
     if(!(h>0))continue
     let part=null
     for(const ring of f.loadGeometry()){
      const pts=clipRing(ring.slice(0,-1).map(point),box)
      if(pts.length<3)continue
      let signed=0
      for(let a=0;a<pts.length;a++){
       const [x,y]=pts[a],[xx,yy]=pts[(a+1)%pts.length];signed+=x*yy-xx*y
      }
      if(Math.abs(signed)<2)continue
      if(signed<0&&part){part.holes.push(pts);continue}
      part={p:pts,holes:[],h,base:b<h?b:0,src:s};buildings.push(part)
     }
    }else{
     const {g,n:name=''}=f.properties
     for(const line of f.loadGeometry()){
      let road
      for(let a=1;a<line.length;a++){
       const clip=clipped(point(line[a-1]),point(line[a]),box)
       if(!clip||dist(...clip)<.15)continue
       if(road&&dist(road.pts.at(-1),clip[0])<.08)road.pts.push(clip[1])
       else{
        road={pts:clip,g,name,w:[13.2,12.5,11,9.6,8,6.7,4,2.6][g],n:[4,3,3,3,2,2,1,1][g]}
        roads.push(road)
       }
      }
     }
    }
   }
  }
 }
 const inside=occupied(buildings)
 const edges=[],links=new Map(),seen=new Set()
 for(const road of roads){
  for(let i=1;i<road.pts.length;i++){
   const a=road.pts[i-1],b=road.pts[i]
   const d=dist(a,b)
   if(d<.3)continue
   const key=[atKey(a),atKey(b)].sort().join(':')
   if(seen.has(key))continue
   seen.add(key)
   const t=clamp(-(a[0]*(b[0]-a[0])+a[1]*(b[1]-a[1]))/(d*d),0,1)
   const here=along(a,b,t),gap=norm(here)
   if(gap>600)continue
   const edge={a,b,d,road,t,here,gap,cost:gap+([32,20,8,3,0,0,6,15][road.g])+(road.name?0:4)}
   edges.push(edge)
   for(const p of [a,b]){
    const k=atKey(p)
    if(!links.has(k))links.set(k,[])
    links.get(k).push(edge)
   }
  }
 }
 edges.sort((a,b)=>a.cost-b.cost)
 const clear=(a,b)=>{
  const n=Math.ceil(dist(a,b)/1.1)
  for(let j=0;j<=n;j++)if(inside(along(a,b,n?j/n:0)))return false
  return true
 }
 function trace(seed){
  const used=new Set([seed])
  function follow(forward){
   const path=[]
   let from=seed.here,edge=seed,l=0,n=0
   while(l<245&&n++<225){
    let end=forward?edge.b:edge.a
    const start=forward?edge.a:edge.b
    const d=dist(from,end)
    if(l+d>245)end=along(from,end,(245-l)/d)
    if(!clear(from,end)){
     for(let j=1;j<dist(from,end);j++){
      const p=along(from,end,j/dist(from,end))
      if(inside(p))break
      if(j>1)path.at(-1).b=p
      else path.push({a:from,b:p,road:edge.road})
     }
     break
    }
    if(d>.04)path.push({a:from,b:end,road:edge.road})
    l+=d
    if(l>=245)break
    let choice,best=-9
    for(const e of links.get(atKey(end))||[]){
     if(used.has(e))continue
     const fw=dist(e.a,end)<.15,target=fw?e.b:e.a
     const dot=((end[0]-start[0])*(target[0]-end[0])+(end[1]-start[1])*(target[1]-end[1]))/(edge.d*e.d)
     if(dot<.42)continue
     const score=dot+(edge.road.name&&e.road.name===edge.road.name?.45:0)-.14*Math.abs(edge.road.g-e.road.g)
     if(score>best){choice={e,fw};best=score}
    }
    if(!choice)break
    edge=choice.e;forward=choice.fw;used.add(edge);from=end
   }
   return path
  }
  const right=follow(true),left=follow(false).reverse().map(({a,b,road})=>({a:b,b:a,road}))
  const pieces=left.concat(right)
  let length=0
  for(const e of pieces){e.begin=length;length+=dist(e.a,e.b);e.end=length}
  const start=left.at(-1)?.end||0
  return {pieces,length,start,gap:seed.gap,cost:seed.cost+Math.max(0,(120-length)*.28)}
 }
 let path=null
 for(const edge of edges){
  if(path&&edge.cost>path.cost+1)break
  if(edge.gap>220)continue
  if(inside(edge.here)||!which(...location(edge.here)))continue
  const candidate=trace(edge)
  if(candidate.length>=15&&(!path||candidate.cost<path.cost))path=candidate
 }
 if(!path)throw Error('No mapped street within 220 m. Select a nearby road or a different neighborhood.')
 if(path.start>path.length*.65){
  path.pieces=path.pieces.reverse().map(e=>({a:e.b,b:e.a,road:e.road,begin:path.length-e.end,end:path.length-e.begin}))
  path.start=path.length-path.start
 }
 function at(d){
  const length=clamp(d,0,path.length)
  const piece=path.pieces.find(p=>p.end>=length)||path.pieces.at(-1)
  const p=along(piece.a,piece.b,(length-piece.begin)/(piece.end-piece.begin))
  return {p,xy:location(p),road:piece.road}
 }
 let seed=2345
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const trees=[],lamps=[]
 // Visual context only. Fixture spacing, facade materials and lights are illustrative.
 for(const r of roads){
  if(r.g>=6)continue
  for(let i=1;i<r.pts.length;i++){
   const a=r.pts[i-1],b=r.pts[i],d=dist(a,b),angle=Math.atan2(b[1]-a[1],b[0]-a[0])
   if(d<6)continue
   for(let side of [-1,1]){
    const theta=angle+Math.PI/2*side,u=Math.cos(theta),v=Math.sin(theta)
    for(let j=4+random()*4;j<d;j+=9){
     const [x,z]=along(a,b,j/d),lamp=j<9&&d>11||Math.floor(j/9)%4===0
     const k=r.w/2+(lamp?1.2:3)
     const xx=x+u*k,zz=z+v*k
     if(Math.abs(xx)>407||Math.abs(zz)>520||inside([xx,zz]))continue
     if(path.pieces.some(({a,b})=>{
      const u=b[0]-a[0],v=b[1]-a[1]
      const t=clamp(((xx-a[0])*u+(zz-a[1])*v)/(u*u+v*v),0,1)
      return Math.hypot(a[0]+t*u-xx,a[1]+t*v-zz)<3.35
     }))continue
     if(lamp)lamps.push([xx,zz,theta,7.4])
     else if(r.g>=2&&random()>.18)trees.push([xx,zz,5+random()*3.3])
    }
   }
  }
 }
 const grid=populationMeta
 const dx=grid.step*count*size/360,dz=dx/Math.cos(lat*Math.PI/180)
 function cellAt(xy){
  const cell=populationFrame.get(...xy)
  if(!cell)return null
  const col=cell.index%grid.width,row=Math.floor(cell.index/grid.width)
  const [x,z]=metric([grid.x0+grid.step*(col+.5),grid.y0-grid.step*(row+.5)])
  return {x,z,v:cell.value}
 }
 const samples=sites.map(s=>{
  const [x,z]=metric([s.longitude,s.latitude])
  return {x,z,lux:s.value,n:s.samples}
 }).filter(p=>Math.hypot(p.x,p.z)<600&&Number.isFinite(p.lux))
 const pop={rows:1,cols:1,values:[[null]],dx,dz}
 // Cull short background roofs well beyond the route, keeping its complete
 // collision test above. Draw nearby facades first to limit overdraw.
 const visible=buildings.filter(b=>{
  b.range=Math.min(...b.p.map(norm))
  return b.range<Math.max(560,path.gap+470)||b.h>38
 }).sort((a,b)=>a.range-b.range)
 return {trees,lamps,roads,buildings:visible,samples,pop,worksite:[],crossings:[],land:[],path,at,cellAt,location,inside}
}
