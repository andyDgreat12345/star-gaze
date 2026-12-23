import {median} from './science.mjs';

export const FIELD_METHOD='ambient-lux-idw-v1';
const metres=111195;
const wrap=lon=>((lon+540)%360)-180;
const scale=lat=>metres*Math.max(.000001,Math.cos(lat*Math.PI/180));
function separation(a,b){
 return Math.hypot((a.latitude-b.latitude)*metres,wrap(a.longitude-b.longitude)*scale((a.latitude+b.latitude)/2));
}
// Latitude bands have a fixed longitude origin and a whole number of columns around the globe.
function bandFor(lat,size){return Math.floor((lat+90)*metres/size);}
function columns(band,size){return Math.max(1,Math.round(360*scale(Math.min(90,(band+.5)*size/metres-90))/size));}
const columnFor=(lon,n)=>Math.min(n-1,Math.floor((wrap(lon)+180)/360*n));
export function fieldCell(point,size=20){
 const band=bandFor(point.latitude,size);
 return band+','+columnFor(point.longitude,columns(band,size));
}
function uninterrupted(segment){
 return segment.every((r,i)=>{
  if(!i)return true;
  const previous=segment[i-1],seconds=(Date.parse(r.timestamp)-Date.parse(previous.timestamp))/1000;
  return seconds>0&&seconds<=6&&separation(r,previous)<=Math.min(75,seconds*35+8);
 });
}
function markRun(rows,marked){
 // Two flanking readings on each side must return to comparable levels.
 for(let i=2;i<rows.length-2;i++){
  for(const length of [1,2]){
   const end=i+length;
   if(end+1>=rows.length)continue;
   const segment=rows.slice(i-2,end+2);
   if(!segment.every(r=>r.usable&&Number.isFinite(r.lux))||!uninterrupted(segment))continue;
   const flank=[rows[i-2],rows[i-1],rows[end],rows[end+1]].map(r=>r.lux);
   const low=Math.min(...flank),high=Math.max(...flank);
   if(high-low>Math.max(2,low*.8))continue;
   const peak=rows.slice(i,end);
   if(peak.every(r=>r.lux>=high+3&&r.lux>=3*Math.max(high,.2))){
    for(const r of peak)marked.add(r);
    i=end-1;break;
   }
  }
 }
}
export function screenField(rows,datasets,campaign=''){
 const fieldIds=new Set(datasets.filter(d=>d.source_type==='field_sensor').map(d=>d.id));
 const tracks=new Map(),field=new Set(),candidates=new Set();
 for(const r of rows){
  const memberships=r.dataset_ids??[r.dataset_id];
  const ids=(campaign&&memberships.includes(campaign)?[campaign]:memberships).filter(id=>fieldIds.has(id));
  if(!ids.length)continue;
  field.add(r);
  for(const id of ids){
   const key=JSON.stringify([id,r.device_id]);
   if(!tracks.has(key))tracks.set(key,[]);
   tracks.get(key).push(r);
  }
 }
 for(const track of tracks.values())markRun(track.sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp)),candidates);
 return rows.map(r=>({...r,ambient_status:!field.has(r)?'reference':!r.mapped||!r.usable||!Number.isFinite(r.lux)?'acquisition_excluded':candidates.has(r)?'possible_transient':'eligible'}));
}
export function fieldSites(rows){
 const groups=new Map();
 for(const r of rows){
  if(r.ambient_status!=='eligible')continue;
  const key=fieldCell(r);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);
 }
 return [...groups].map(([key,g])=>({key,latitude:median(g.map(r=>r.latitude)),longitude:median(g.map(r=>r.longitude)),value:median(g.map(r=>r.lux)),samples:g.length}));
}
function neighborhood(sites,size,wide){
 const bands=new Map();
 for(const site of sites){
  const band=bandFor(site.latitude,size);
  if(!bands.has(band))bands.set(band,new Map());
  const cells=bands.get(band),x=columnFor(site.longitude,columns(band,size));
  if(!cells.has(x))cells.set(x,[]);
  cells.get(x).push(site);
 }
 function estimate(point){
  const band=bandFor(point.latitude,size);
  let count=0,samples=0,nearest=Infinity,sw=0,sl=0,s1=0,s2=0;
  const bearings=wide?[]:null;
  for(let b=band-1;b<=band+1;b++){
   const cells=bands.get(b);if(!cells)continue;
   const n=columns(b,size),center=columnFor(point.longitude,n);
   const span=Math.min(2,Math.floor(n/2));
   for(let off=-span;off<=span;off++){
    if(off===span&&off>0&&span*2===n)continue;
    const group=cells.get((center+off+n)%n);if(!group)continue;
    for(const s of group){
     const d=separation(point,s);
     if(d>=size)continue;
     if(bearings)bearings.push(Math.atan2(wrap(s.longitude-point.longitude)*scale(point.latitude),(s.latitude-point.latitude)*metres));
     const w=(1-d/size)**2/Math.max(d,5)**2;
     nearest=Math.min(d,nearest);count++;samples+=s.samples;
     sw+=w;sl+=w*Math.log1p(s.value);s1+=w*s.value;s2+=w*s.value*s.value;
    }
   }
  }
  let support_class='street';
  if(wide){
   if(count<4||nearest>180)return {supported:false};
   if(nearest<=85)support_class='frontage';
   else{
    if(count<6)return {supported:false};
    bearings.sort((a,b)=>a-b);
    let gap=2*Math.PI+bearings[0]-bearings.at(-1);
    for(let i=1;i<bearings.length;i++)gap=Math.max(gap,bearings[i]-bearings[i-1]);
    if(gap>165*Math.PI/180)return {supported:false};
    support_class='perimeter';
   }
  }else if(count<3||nearest>60)return {supported:false,sites:count,reason:'Ground coverage needs three sampled 20 m cells within 120 m and one within 60 m.'};
  return {supported:true,support_class,value:Math.expm1(sl/sw),spread:Math.sqrt(Math.max(0,s2/sw-(s1/sw)**2)),nearest_m:nearest,sites:count,samples,method:FIELD_METHOD};
 }
 return {estimate};
}
export function fieldIndex(sites,wide=false){
 const street=neighborhood(sites,120,false);
 if(!wide)return street;
 const area=neighborhood(sites,240,true);
 return {estimate(point){
  const s=street.estimate(point);
  if(s.supported)return s;
  const a=area.estimate(point);
  return a.supported?a:{supported:false,reason:'Outside supported outdoor coverage. Survey more of the perimeter or collect a closer reading.'};
 }};
}
export function validateField(sites,wide=false){
 const blocks=new Map();
 for(const s of sites){const k=fieldCell(s,100);if(!blocks.has(k))blocks.set(k,0);}
 [...blocks.keys()].sort().forEach((k,i)=>blocks.set(k,i%4));
 let tested=0,absolute=0,baseline=0;
 if(blocks.size>=4)for(let fold=0;fold<4;fold++){
  const train=sites.filter(s=>blocks.get(fieldCell(s,100))!==fold),predict=fieldIndex(train,wide).estimate,constant=median(train.map(s=>s.value));
  for(const s of sites){
   if(blocks.get(fieldCell(s,100))!==fold)continue;
   const v=predict(s);if(!v.supported)continue;
   tested++;absolute+=Math.abs(v.value-s.value);baseline+=Math.abs(constant-s.value);
  }
 }
 return {sites:sites.length,blocks:blocks.size,tested,mae_lux:tested?absolute/tested:null,median_baseline_mae_lux:tested?baseline/tested:null};
}

export function fieldGrid(sites,wide=false){
 const reach=wide?10:4,size=20,index=fieldIndex(sites,wide),visited=new Set(),features=[];
 for(const site of sites){
  const base=bandFor(site.latitude,size);
  for(let band=base-reach;band<=base+reach;band++){
   const n=columns(band,size),cx=columnFor(site.longitude,n);
   for(let offset=-reach;offset<=reach;offset++){
    const x=(cx+offset+n)%n,key=band+','+x;
    if(visited.has(key))continue;
    visited.add(key);
    const south=band*size/metres-90,north=(band+1)*size/metres-90,west=360*x/n-180,east=360*(x+1)/n-180;
    const point={latitude:(south+north)/2,longitude:(east+west)/2},result=index.estimate(point);
    if(!result.supported)continue;
    features.push({type:'Feature',geometry:{type:'Polygon',coordinates:[[[west,south],[east,south],[east,north],[west,north],[west,south]]]},properties:{...point,estimated_lux:result.value,support_class:result.support_class,scope:'outdoor field estimate',support_cells:result.sites,nearest_m:result.nearest_m}});
   }
  }
 }
 return features;
}
