import * as T from './three/build/three.module.js'
import data from './district.json' with {type:'json'}
import {projectLocation} from './routes.js'

const V=T.Vector3, TAU=Math.PI*2
let seed=234
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
export function heat(v) {
 const scale=[[0,'#678efc'],[.5,'#59c8ff'],[2,'#76f3cd'],[5,'#f7e88a'],[12,'#ffb233'],[25,'#ff6a39'],[34,'#ff4955']]
 for(let i=1;i<scale.length;i++)if(v<=scale[i][0]){
  const [a,c]=scale[i-1],[b,d]=scale[i]
  return '#'+new T.Color(c).lerp(new T.Color(d),(v-a)/(b-a)).getHexString()
 }
 return scale.at(-1)[1]
}
export const aqua=v=>new T.Color('#245979').lerp(new T.Color('#37ffcb'),Math.min(v/1000,1))
function makeTex(n,draw){
 const c=document.createElement('canvas');c.width=c.height=n
 draw(c.getContext('2d'),n)
 const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=4;return t
}
const glow=makeTex(128,(c,n)=>{
 let g=c.createRadialGradient(64,64,0,64,64,64)
 for(let [t,a] of [[0,1],[.07,.86],[.22,.46],[.56,.12],[1,0]])g.addColorStop(t,'rgba(255,255,255,'+a+')')
 c.fillStyle=g;c.fillRect(0,0,n,n)
})
function groundTexture(model){
 const {land,roads,buildings,trees,lamps,crossings,worksite}=model
 return makeTex(model===data?4096:2048,(c,n)=>{
  c.scale(n/2740,n/2740);c.translate(1370,1370)
  c.fillStyle='#152439';c.fillRect(-1370,-1370,2740,2740)
  function path(pts,close=false) {
   c.moveTo(...pts[0]);for(let i=1;i<pts.length;i++)c.lineTo(...pts[i])
   if(close)c.closePath()
  }
  function fill(a,color,edge){
   c.beginPath();path(a.p,true);a.holes?.forEach(h=>path(h,true));c.fillStyle=color;c.fill('evenodd')
   if(edge){c.lineWidth=1;c.strokeStyle=edge;c.stroke()}
  }
  for(let a of land)fill(a,['water','swimming_pool'].includes(a.k)?'#0c3350':a.k==='pitch'?'#23505b':a.k==='park'?'#123636':'#123238','#28505a')
  if(worksite.length)fill({p:worksite},"#364451","#688695");
  for(let b of buildings){
   c.save();c.translate(b.h*.18,b.h*.26);fill(b,'#080f1f85');c.restore()
   c.shadowColor='#020a14';c.shadowBlur=model===data?12:0;fill(b,'#08141f','#08141f');c.shadowBlur=0
  }
  c.lineJoin='round';c.lineCap='round'
  function line(p,w,color){c.beginPath();path(p);c.lineWidth=w;c.strokeStyle=color;c.stroke()}
  for(let r of roads)line(r.pts,r.w+(r.w>5?5:1.3),r.w>5?'#455972':'#253b50')
  for(let r of roads)line(r.pts,r.w+(r.w>5?.9:0),r.w>5?'#8291a5':'#354c5d')
  for(let r of roads)line(r.pts,r.w,r.w>6?'#26394e':r.w>3?'#213145':'#304656')
  for(let r of roads)if(r.n>1){c.setLineDash([3.5,4]);line(r.pts,.45,'#aebcca');c.setLineDash([])}
  for(let [x,z,a,w] of crossings){
   c.save();c.translate(x,z);c.rotate(a);c.fillStyle='#b1c1c8'
   for(let i=-w/2;i<w/2;i+=.95)c.fillRect(-2,i,4,.52)
   c.restore()
  }
  const flare=(x,z,r,from,to)=>{const g=c.createRadialGradient(x,z,0,x,z,r);g.addColorStop(0,from);g.addColorStop(1,to);c.fillStyle=g;c.fillRect(x-r,z-r,2*r,2*r)}
  for(const [x,z,h]of trees){c.fillStyle='#040f2075';c.beginPath();c.arc(x+h*.14,z+h*.2,h*.46,0,TAU);c.fill()}
  c.globalCompositeOperation='lighter'
  for(let [x,z,a] of lamps)flare(x-3*Math.cos(a),z-3*Math.sin(a),16,'#ffd4904a','#ffb13c00')
  for(let i=0;i<(model===data?46000:8000);i++){c.fillStyle=rnd()>.5?'#96adc10f':'#285d750d';c.fillRect(rnd()*2600-1300,rnd()*2600-1300,rnd()*7,1)}
 })
}
// Meter-space facade coordinates keep storeys and window patterns aligned around each footprint.
function architecture(buildings){
 const vertices=[],uvs=[],params=[],edge=[]
 function corner(x,y,z,u,v,f,side,k){vertices.push(x,y,z);uvs.push(u,v);params.push(f,side,k)}
 function volume(p,holes,h,base,f,kind){
  const pts=p.map(q=>new T.Vector2(...q)), voids=(holes||[]).map(q=>q.map(r=>new T.Vector2(...r)))
  const faces=T.ShapeUtils.triangulateShape(pts,voids),all=[...pts,...voids.flat()]
  for(let tri of faces)for(let j of tri){const {x,y}=all[j];corner(x,h,y,x,y,f,2,kind)}
  for(let ring of [p,...(holes||[])]){
   let d=0
   for(let j=0;j<ring.length;j++){
    let [x,z]=ring[j],[a,b]=ring[(j+1)%ring.length],dx=a-x,dz=b-z,l=Math.hypot(dx,dz)
    if(l<.08)continue
    let side=Math.abs(.45*dx/l+.88*dz/l)
    for(let i of [0,1,2,2,3,0])corner(i===1||i===2?a:x,i>=2?h:base,i===1||i===2?b:z,i===1||i===2?d+l:d,i>=2?h:base,f,side,kind)
    if(h>7){edge.push(x,h+.1,z,a,h+.1,b);if(l>5)edge.push(x,h,z,x,base,z)}
    d+=l
   }
  }
 }
 for(let b of buildings){
  const k=b.k==='apartments'||b.k==='residential'?1:b.h<9?2:0
  volume(b.p,b.holes,b.h,b.base,rnd()*97,k)
  if(b.roof){
   let [x,z,r]=b.roof
   let w=r*.58
   volume([[x-r,z-w],[x+r,z-w],[x+r,z+w],[x-r,z+w]],[],b.h+Math.min(3,w),b.h,rnd()*97,2)
   if(r>6)volume([[x-w,z-1],[x,z-1],[x,z+1],[x-w,z+1]],[],b.h+4,b.h+3,rnd()*97,2)
  }
 }
 const geo=new T.BufferGeometry()
 for(let [a,s,v]of [['position',3,vertices],['uv',2,uvs],['params',3,params]])geo.setAttribute(a,new T.Float32BufferAttribute(v,s))
 const mat=new T.ShaderMaterial({
  side:T.DoubleSide,uniforms:{mist:{value:0}},
  vertexShader:`
   attribute vec3 params;
   varying vec2 xy;
   varying vec3 attr;
   varying vec3 world;
   void main(){xy=uv;attr=params;world=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
  `,fragmentShader:`
   varying vec2 xy;
   varying vec3 attr;
   varying vec3 world;
   uniform float mist;
   float hash(vec2 p){vec3 p3=fract(p.xyx*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
   void main(){
    float dist=distance(cameraPosition,world);
    float b=attr.x,s=attr.y,k=attr.z;
    float tile=fract(b);
    vec3 c;
    if(s>1.5) {
     vec2 grid=fract(xy/4.);
     c=mix(vec3(.176,.274,.373),vec3(.352,.473,.566),tile) + .013*step(.96,max(grid.x,grid.y));
    } else {
     vec2 st=xy/vec2(k<.5?2.3:2.95,3.16);
     vec2 id=floor(st),g=fract(st);
     float noise=hash(id+b);
     float band=hash(vec2(id.y,b));
     float col=hash(vec2(id.x,b));
     vec3 dark=mix(vec3(.047,.089,.151),vec3(.143,.23,.33),s);
     vec3 wall=dark*(.86+.32*tile)+.028*(band-.5);
     wall+=.044*step(.91,g.y)+.027*step(.947,g.x);
     float glass=step(abs(g.x-.5),k<.5?.45:.34)*step(abs(g.y-.55),k<.5?.35:.29);
     float prob=k<.5?.87-.16*step(.83,band):.795;
     float light=step(prob,noise)*(.85+.3*band);
     float warm=step(.66,hash(id*2.+b+2.));
     vec3 lit=mix(vec3(.44,.71,.90),vec3(1.,.795,.46),warm);
     vec3 pane=dark*(.42+.36*col)+vec3(.018,.04,.061)*smoothstep(8.,64.,world.y)+lit*light*1.23;
     c=mix(wall,pane,glass);
     if(k>1.5)c=wall;
     if(k>.5&&k<1.5&&mod(id.x,5.)<1.)c*=.54;
     c*=.65+.35*smoothstep(0.,20.,world.y);
     c+=vec3(.21,.125,.055)*(1.-smoothstep(0.,12.,world.y))*(.55+.45*col);
     if(world.y<3.3 && k<1.5)c+=vec3(.68,.42,.2)*glass*step(.53,col);
     float lod=smoothstep(0.28,1.,length(fwidth(st)));
     c=mix(c,dark*.98+lit*.068,lod*.84);
    }
    vec3 sky=mix(vec3(.057,.114,.194),vec3(.205,.323,.466),mist);
    float f=smoothstep(120.+cameraPosition.y*.55,1450.+cameraPosition.y*.5,dist);
    c=mix(c,sky,f*.94);
    gl_FragColor=vec4(c,1.);
   }`
 })
 const mesh=new T.Mesh(geo,mat), wire=new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(edge,3)),new T.LineBasicMaterial({color:0x90bbd4,transparent:true,opacity:.36,depthWrite:false}))
 mesh.add(wire);return mesh
}
function streetDetails(scene,model) {
 const {roads,trees,lamps,crossings}=model
 const obj=new T.Object3D()
 function batch(geo,count,material=new T.MeshLambertMaterial({flatShading:true})){
  const m=new T.InstancedMesh(geo,material,count);scene.add(m);m.count=0
  return (x,y,z,w,h,d,c,angle=0,tilt=0)=>{
   obj.position.set(x,y,z);obj.scale.set(w,h,d);obj.rotation.set(0,-angle,tilt,'YXZ');obj.updateMatrix()
   m.setMatrixAt(m.count,obj.matrix);m.setColorAt(m.count++,new T.Color(c))
  }
 }
 const cube=new T.BoxGeometry(),block=batch(cube,Math.max(17000,trees.length+3*lamps.length+500)),spare=batch(cube,34000,new T.MeshBasicMaterial())
 const crown=batch(new T.IcosahedronGeometry(1,0),Math.max(1,trees.length*7))
 for(let [x,z,h]of trees){
  const close=Math.abs(x)<315&&Math.abs(z)<660
  if(close)block(x,h*.3,z,.24,h*.6,.24,0x444552)
  const r=h*(.24+rnd()*.16),c=[0x27796b,0x31715f,0x246464,0x317969,0x285d5e][Math.floor(rnd()*5)]
  crown(x,h*.72,z,r,r*1.2,r,c,rnd()*6)
  if(close){crown(x-r*.56,h*.63,z+r*.43,r*.8,r*.86,r*.68,c,rnd()*5);crown(x+r*.76,h*.69,z-r*.32,r*.62,r*.85,r*.66,c,rnd()*5);for(let j=0;j<4;j++){const a=j*1.57+rnd()*.35;crown(x+r*.73*Math.cos(a),h*(.66+.24*rnd()),z+r*.73*Math.sin(a),r*.57,r*.63,r*.59,c,a)}}
 }
 const dots=[]
 for(let [x,z,a,h] of lamps){
  const u=Math.cos(a),v=Math.sin(a)
  if(Math.abs(x)<410&&Math.abs(z)<760){
   block(x,h*.5,z,.145,h,.145,0x9cb1bc)
   block(x,h*.055,z,.28,h*.11,.28,0x677687)
   block(x-u,h-.08,z-v,2.22,.12,.12,0x92adb9,a)
   spare(x-u*2,h-.14,z-v*2,1.1,.15,.37,0xfff5ce,a)
  }
  dots.push(x-u*2,h-.23,z-v*2)
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(dots,3))
 scene.add(new T.Points(g,new T.PointsMaterial({map:glow,color:0xffce82,transparent:true,opacity:.92,depthWrite:false,blending:T.AdditiveBlending,size:7})))
 for(const r of roads){
  if(r.w<6.5)continue
  for(let i=1;i<r.pts.length;i++){
   const [x,z]=r.pts[i-1],[xx,zz]=r.pts[i],a=Math.atan2(zz-z,xx-x),d=Math.hypot(xx-x,zz-z),u=Math.cos(a),v=Math.sin(a)
   if(Math.abs(x)>410||Math.abs(z)>730||d<1)continue
   const mark=(l,o,w,t,c,y=.033)=>spare(x+u*l-v*o,y,z+v*l+u*o,w,.032,t,c,a)
   for(let side of [-1,1])mark(d*.5,side*(r.w/2-.22),d,.14,0xb9b5a5)
   for(let j=1;j<r.n;j++)for(let t=0;t<d-1;t+=7){let l=Math.min(3,d-t);mark(t+l/2,r.w*(j/r.n-.5),l,.14,0xcad2d0)}
  }
 }
 // The worksite outline is an OSM land-use polygon. Panels and railings are illustrative.
 const fence=model.worksite
 for(let i=1;i<fence.length;i++){
  const [x,z]=fence[i-1],[a,b]=fence[i],d=Math.hypot(a-x,b-z),angle=Math.atan2(b-z,a-x)
  block((a+x)/2,1.22,(b+z)/2,d,2.44,.23,0x405d73,angle)
  spare((a+x)/2,2.33,(b+z)/2,d,.07,.26,0xbeccdb,angle)
  for(let j=0;j<d;j+=4.8)block(x+(a-x)*j/d,1.26,z+(b-z)*j/d,.17,2.52,.39,0x7590a5,angle)
 }
 // More detailed pavement along the three drive corridors.
 const roadBed=[],uv=[]
 for(const r of roads){
  if(r.w<6||r.pts.every(([x,z])=>Math.abs(x)>560||Math.abs(z)>800))continue
  let sum=0
  for(let i=1;i<r.pts.length;i++){
   const [x,z]=r.pts[i-1],[xx,zz]=r.pts[i],a=Math.atan2(zz-z,xx-x),d=Math.hypot(xx-x,zz-z),u=Math.cos(a),v=Math.sin(a)
   if(d<.01)continue
   for(let j of [0,1,2,0,2,3]){
    let side=(j<2?1:-1),length=(j===1||j===2?d+.15:-.15)
    roadBed.push(x+u*length-v*side*r.w*.5,.009,z+v*length+u*side*r.w*.5);uv.push(side,length+sum)
   }
   sum+=d
  }
 }
 const mesh=new T.BufferGeometry()
 mesh.setAttribute('position',new T.Float32BufferAttribute(roadBed,3));mesh.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 const pavement=new T.Mesh(mesh,new T.ShaderMaterial({side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:0,polygonOffsetUnits:-1,
  vertexShader:`varying vec2 pt;varying vec3 w;void main(){pt=uv;w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`
   varying vec2 pt;varying vec3 w;
   float grain(vec2 p){vec3 p3=fract(p.xyx*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
   void main(){
    float d=distance(cameraPosition,w);
    float n=grain(floor(w.xz*48.))-.5;
    float light=.68+.32*cos(.20944*(pt.y-5.));
    float across=abs(pt.x);
    float pool=light*(.24+.58*across);
    vec3 c=vec3(.101,.148,.205)+vec3(.31,.21,.10)*pool;
    c+=.034*sin(across*15.)*pool;
    c+=.055*n*(1.-smoothstep(3.,44.,d));
    c+=vec3(.043,.029,.015)*light; c=mix(c,vec3(.08,.132,.21),smoothstep(190.,1470.,d));
    gl_FragColor=vec4(c,1.);
   }`}))
 scene.add(pavement)
 // Modeled road-name signs beside the route, based on the mapped street names.
 for(const [x,z,a,en,zh] of model===data?[[-125,-110,0,'Xinzhou Rd','新洲路'],[-42,108.5,1.67,'Hongli Rd','红荔路'],[132,183,0,'Pengcheng 1st Rd','鹏程一路']]:[]){
  const c=document.createElement('canvas');c.width=512;c.height=160;const ctx=c.getContext('2d')
  ctx.fillStyle='#164b83';ctx.fillRect(0,0,512,160);ctx.strokeStyle='#d4f7f5';ctx.lineWidth=6;ctx.strokeRect(6,6,500,148)
  ctx.textAlign='center';ctx.fillStyle='#edfffb';ctx.font='bold 66px sans-serif';ctx.fillText(zh,256,79);ctx.font='bold 40px sans-serif';ctx.fillText(en,256,133)
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace
  const sign=new T.Mesh(new T.PlaneGeometry(4,1.25),new T.MeshBasicMaterial({map:texture}))
  sign.rotation.y=a+Math.PI;sign.position.set(x,3.8,z);scene.add(sign)
  block(x,1.65,z,.12,3.3,.12,0x889eaa);block(x+Math.sin(a)*.08,3.8,z+Math.cos(a)*.08,4,1.25,.1,0x6a8598,a)
 }


 for(const [x,z,a,w]of crossings){
  for(let i=-w/2;i<w/2;i+=.95)spare(x-i*Math.sin(a),.068,z+i*Math.cos(a),4,.03,.53,0xd8dedb,a)
 }
}
// Dynamic overlays live separately from the static district. Replacing a survey
// disposes only its buffers; roads, population cells and buildings stay resident.
function surveyLayers(scene,initial,connected){
 const route=new T.Group(), ribbon=new T.Group(), targets=new T.Group()
 scene.add(route,targets);route.add(ribbon)
 const points=[], colors=[]
 const sphere=new T.SphereGeometry(1,12,8), spot=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2)
 const sphereMat=new T.MeshBasicMaterial(), haloMat=new T.MeshBasicMaterial({
  map:glow,transparent:true,blending:T.AdditiveBlending,depthWrite:false,opacity:.93
 })
 const ring=new T.Mesh(new T.RingGeometry(.7,1,32),new T.MeshBasicMaterial({
  color:0xffffff,side:T.DoubleSide,transparent:true,opacity:.95,depthWrite:false
 }))
 ring.renderOrder=6;ring.rotation.x=-Math.PI/2;route.add(ring)
 const matrix=new T.Matrix4()
 let dots=null, halos=null, lastRadius=0, lastSelected=-1, lastStreet=false
 function strip(w,opacity,y){
  const pos=[],col=[],idx=[]
  for(let i=0;i<points.length;i++){
   const p=points[i],prev=points[i-1],next=points[i+1]
   const left=prev&&prev.distanceTo(p)<=90?prev:p, right=next&&next.distanceTo(p)<=90?next:p
   const dir=right.clone().sub(left).normalize()
   for(const t of [-w,w]){pos.push(p.x+t*dir.z,y,p.z-t*dir.x);col.push(...colors[i].toArray())}
   const j=i*2
   if(left!==p)idx.push(j-2,j,j+1,j+1,j-1,j-2)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new T.Float32BufferAttribute(col,3));g.setIndex(idx)
  const m=new T.Mesh(g,new T.MeshBasicMaterial({
   vertexColors:true,side:T.DoubleSide,transparent:true,opacity,blending:T.AdditiveBlending,depthWrite:false
  }))
  m.renderOrder=3;ribbon.add(m)
 }
 function setRoute(sites=[]){
  if (!Array.isArray(sites)||sites.some(s=>!s||![s.x,s.z,s.lux].every(Number.isFinite)||s.lux<0))
   throw new TypeError('The display route needs finite coordinates and a non-negative illuminance.')
  for(const m of ribbon.children){m.geometry.dispose();m.material.dispose()}
  ribbon.clear()
  if(dots){route.remove(dots,halos);dots.dispose();halos.dispose();dots=halos=null}
  lastRadius=0;points.length=colors.length=0;ring.visible=false
  for(const s of sites){
   points.push(new V(s.x,.25,s.z))
   colors.push(new T.Color(heat(s.lux)))
  }
  if(!points.length)return
  if(connected&&points.length>1){
   strip(.72,1,.25);strip(2.7,.22,.24);strip(6,.12,.23);strip(10,.065,.22)
   strip(.133,.85,.102);strip(.4,.16,.096)
  }
  dots=new T.InstancedMesh(sphere,sphereMat,points.length)
  halos=new T.InstancedMesh(spot,haloMat,points.length)
  halos.renderOrder=4
  for(let i=0;i<points.length;i++){
   dots.setColorAt(i,colors[i]);halos.setColorAt(i,colors[i])
  }
  for(const m of [dots,halos]){m.frustumCulled=false;m.instanceMatrix.setUsage(T.DynamicDrawUsage)}
  route.add(dots,halos)
 }
 function targetMap(rank){
  return makeTex(128,c=>{
   // The pin tip is the requested sample location. Its number is the
   // fieldwork priority, independent of the measured-lux colour scale.
   c.fillStyle='#b7a1ff';c.strokeStyle='#130f28';c.lineWidth=5;c.lineJoin='round'
   c.beginPath();c.moveTo(64,124)
   c.bezierCurveTo(51,104,19,79,19,51)
   c.arc(64,51,45,Math.PI,2*Math.PI)
   c.bezierCurveTo(109,79,77,104,64,124);c.closePath();c.fill();c.stroke()
   c.fillStyle='#191830';c.beginPath();c.arc(64,51,33,0,TAU);c.fill()
   c.fillStyle='#fff';c.font='bold 42px sans-serif';c.textAlign='center';c.textBaseline='middle'
   c.fillText(String(rank),64,54,54)
  })
 }
 function setTargets(recommendations=[]){
  for(const pin of targets.children){pin.material.map.dispose();pin.material.dispose()}
  targets.clear()
  const locations=[]
  for(const [i,site] of (recommendations||[]).entries()){
   const {latitude,longitude}=site||{}
   const loc=projectLocation(latitude,longitude)
   if(!loc)continue
   const rank=Number.isSafeInteger(site.rank)&&site.rank>0?site.rank:i+1
   const mark={x:loc.x,z:loc.z,rank,latitude,longitude}
   const sprite=new T.Sprite(new T.SpriteMaterial({
    map:targetMap(rank),transparent:true,depthTest:false,depthWrite:false,
    sizeAttenuation:false,fog:false
   }))
   sprite.position.set(mark.x,.52,mark.z);sprite.center.set(.5,.029)
   sprite.userData.mark=mark;sprite.frustumCulled=false
   sprite.renderOrder=9+1/rank
   targets.add(sprite);locations.push(mark)
  }
  return locations
 }
 function update({position,eye,selected,showLight,fov,height}){
  const street=eye>.78
  const size=(street?34:42)*2*Math.tan(fov*Math.PI/360)/Math.max(1,height)
  for(const pin of targets.children){
   pin.scale.setScalar(size)
   pin.material.depthTest=street
   pin.visible=!street||pin.position.distanceTo(position)<110
  }
  route.visible=!!showLight&&points.length>0
  if(!route.visible)return
  const radius=Math.min(5,Math.max(.15,position.y*.006))
  if(radius===lastRadius&&selected===lastSelected&&street===lastStreet)return
  lastRadius=radius;lastSelected=selected;lastStreet=street
  ribbon.children.forEach((m,i)=>m.visible=street?i>=4:i<4)
  ring.visible=!street&&!!points[selected]
  if(ring.visible){ring.position.copy(points[selected]);ring.position.y=.42;ring.scale.setScalar(radius*2.65)}
  halos.visible=!street
  for(let i=0;i<points.length;i++){
   const p=points[i],r=radius*(i===selected?1.52:1),y=(street?.105:.25)+radius*.36
   dots.setMatrixAt(i,matrix.makeScale(r,r,r).setPosition(p.x,y,p.z))
   if(!street)halos.setMatrixAt(i,matrix.makeScale(r*14,1,r*14).setPosition(p.x,y,p.z))
  }
  dots.instanceMatrix.needsUpdate=true
  if(!street)halos.instanceMatrix.needsUpdate=true
 }
 setRoute(initial)
 return {points,targets,setRoute,setTargets,update}
}

// Small markers use world units on the road, screen units in the distant overview.
export function makeScene(canvas,model=data,retainedRenderer=null){
 const {pop}=model
 seed=234
 const renderer=retainedRenderer||new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
 renderer.resetState()
 const scene=new T.Scene(),cam=new T.PerspectiveCamera(44,1,.35,4800)
 scene.background=new T.Color('#0d1d31');scene.fog=new T.FogExp2(0x10243d,.00125)
 const hemi=new T.HemisphereLight(0xbce6ff,0x7d879a,1.12);scene.add(hemi)
 const sun=new T.DirectionalLight(0xb3ddff,1.52);sun.position.set(550,800,300);scene.add(sun)
 const ground=new T.Mesh(new T.PlaneGeometry(2740,2740),new T.MeshBasicMaterial({map:groundTexture(model)}));ground.rotation.x=-Math.PI/2;scene.add(ground)
 const city=architecture(model.buildings);scene.add(city);streetDetails(scene,model)
 const sky=new T.Mesh(new T.SphereGeometry(1450,40,32),new T.ShaderMaterial({side:T.DoubleSide,depthWrite:false,depthTest:false,
  vertexShader:`varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`varying vec3 w;void main(){vec3 ray=normalize(w);float h=max(0.,ray.y);
   vec3 col=mix(vec3(.043,.086,.17),vec3(.27,.401,.565),exp(-h*4.7));
   col+=vec3(.31,.115,.03)*exp(-h*26.);
   vec2 p=vec2(atan(ray.z,ray.x),asin(ray.y))*235.;
   float n=fract(sin(dot(floor(p),vec2(41.,289.)))*45782.);
   col+=step(.994,n)*(.6-smoothstep(0.,.24,length(fract(p)-.5))*.6)*smoothstep(.1,.45,h);
   gl_FragColor=vec4(col,1.);}`}))
 sky.renderOrder=-100;sky.frustumCulled=false;scene.add(sky)
 const overlays=surveyLayers(scene,model.samples,model===data)
 const boxGeo=new T.BoxGeometry(1,1,1),bars=new T.InstancedMesh(boxGeo,new T.MeshBasicMaterial({transparent:true,opacity:.39,depthWrite:false}),pop.rows*pop.cols)
 let m=new T.Object3D(),cells=[],grid=[]
 for(let [r,row] of pop.values.entries())for(let [c,v]of row.entries()){
  if(v===null)continue
  let x=pop.x+(c+.5)*pop.dx,z=pop.z+(r+.5)*pop.dz,h=.4+v*.053
  m.position.set(x,h/2,z);m.scale.set(pop.dx-.8,h,pop.dz-.8);m.updateMatrix()
  bars.setMatrixAt(cells.length,m.matrix);bars.setColorAt(cells.length,aqua(v))
  cells.push({x,z,h,v,r,c})
  for(let j=0;j<4;j++)for(let a of [j,j+1])grid.push(x+([1,2].includes(a%4)?1:-1)*(pop.dx/2-.4),h+.02,z+(a%4>=2?1:-1)*(pop.dz/2-.4))
 }
 bars.count=cells.length;bars.renderOrder=1;scene.add(bars)
 const outline=new T.LineSegments(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(grid,3)),new T.LineBasicMaterial({color:0x65edeb,transparent:true,opacity:.26,depthWrite:false}))
 outline.renderOrder=2;scene.add(outline)
 const highlight=new T.Mesh(new T.PlaneGeometry(pop.dx,pop.dz),new T.MeshBasicMaterial({color:0x57f5ce,transparent:true,opacity:.24,depthWrite:false}))
 highlight.rotation.x=-Math.PI/2;highlight.renderOrder=2;scene.add(highlight)
 const pinEdge=new T.LineSegments(new T.EdgesGeometry(boxGeo),new T.LineBasicMaterial({color:0x79ffdf,transparent:true,opacity:.89,depthWrite:false}));pinEdge.renderOrder=3;scene.add(pinEdge)
 let width=0,height=0
 function resize(){
  width=canvas.clientWidth;height=canvas.clientHeight
  renderer.setPixelRatio(Math.min(devicePixelRatio,innerWidth<800?1.6:1.65))
  renderer.setSize(width,height,false);cam.aspect=width/height;cam.updateProjectionMatrix()
 }
 function render({position,target,fov,selected,showPop,showLight,cell,eye}){
  cam.position.copy(position);cam.lookAt(target);cam.fov=fov;cam.near=Math.max(.12,position.y/220);cam.updateProjectionMatrix();cam.updateMatrixWorld()
  sky.visible=eye>.3;sky.position.copy(cam.position);city.material.uniforms.mist.value=eye
  scene.fog.density=.00085+eye*.0002;scene.fog.color.set(0x10243d).lerp(new T.Color(0x384e69),eye)
  overlays.update({position,eye,selected,showLight,fov,height})
  bars.visible=outline.visible=showPop&&eye<.7
  highlight.visible=pinEdge.visible=!!showPop&&Number.isFinite(cell?.v)
  if(highlight.visible){
   const h=eye<.7?.4+cell.v*.053:.105
   highlight.material.opacity=eye>.78?.115:.29;highlight.position.set(cell.x,h+.03,cell.z)
   pinEdge.scale.set(pop.dx,h,pop.dz);pinEdge.position.set(cell.x,h/2,cell.z)
  }
  renderer.render(scene,cam)
 }
 function project(x,y,z){
  const p=new V(x,y,z).project(cam);return {x:(1+p.x)*width/2,y:(1-p.y)*height/2,ok:p.z<1&&p.z>0}
 }
 const ray=new T.Raycaster()
 function pick(x,y){
  ray.setFromCamera(new T.Vector2(2*x/width-1,1-2*y/height),cam)
  if(bars.visible){const hit=ray.intersectObject(bars,false)[0];if(hit)return cells[hit.instanceId]}
  return null
 }
 function targetAt(x,y){
  let nearest=20,result=null
  for(const pin of overlays.targets.children){
   if(!pin.visible)continue
   const p=project(pin.position.x,pin.position.y,pin.position.z)
   if(!p.ok)continue
   const d=Math.hypot(p.x-x,p.y-y-(pin.material.depthTest?20:24))
   if(d<nearest){nearest=d;result=pin.userData.mark}
  }
  return result
 }
 function dispose(keepRenderer=false){
  const resources=new Set()
  scene.traverse(o=>{
   if(o.isInstancedMesh)resources.add(o)
   if(o.geometry)resources.add(o.geometry)
   if(o.material)resources.add(o.material)
   if(o.material?.map&&o.material.map!==glow)resources.add(o.material.map)
  })
  for(const obj of resources)obj.dispose()
  scene.clear();renderer.renderLists.dispose();renderer.resetState()
  if(!keepRenderer)renderer.dispose()
 }
 const {points,setRoute,setTargets}=overlays
 resize();return {resize,render,project,pick,cells,points,setRoute,setTargets,targetAt,dispose,renderer}
}
