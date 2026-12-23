import {DatabaseSync} from 'node:sqlite';
import {distance} from './science.mjs';

const order=['Entrance','Road edge','Pedestrian plaza','Pedestrian crossing','Pedestrian walkway','Residential street','Street vicinity'];
function classify(t,coordinates){
 if(['private','no','customers','permit'].includes(t.access)||['no','private'].includes(t.foot)||
    t.indoor==='yes'||t.location==='underground'||t.tunnel==='yes'||(t.level&&t.level!=='0'))return null;
 if(['yes','main','entrance'].includes(t.entrance))return ['Entrance','entrance='+t.entrance,25];
 if(t.barrier==='kerb'||(t.kerb&&t.kerb!=='no')||t.footway==='sidewalk')return ['Road edge',t.footway==='sidewalk'?'footway=sidewalk':t.barrier==='kerb'?'barrier=kerb':'kerb='+t.kerb,25];
 if(t.highway==='crossing'||t.footway==='crossing')return ['Pedestrian crossing',t.highway==='crossing'?'highway=crossing':'footway=crossing',25];
 const closed=coordinates.length>3&&coordinates[0][0]===coordinates.at(-1)[0]&&coordinates[0][1]===coordinates.at(-1)[1];
 if(closed&&(t.place==='square'||(t.highway==='pedestrian'&&t.area==='yes')))return ['Pedestrian plaza',t.place==='square'?'place=square':'highway=pedestrian, area=yes',40];
 if(['footway','pedestrian'].includes(t.highway))return ['Pedestrian walkway','highway='+t.highway,30];
 if(['residential','living_street'].includes(t.highway))return ['Residential street','highway='+t.highway,30];
 if(['tertiary','secondary','primary','unclassified'].includes(t.highway))return ['Street vicinity','highway='+t.highway,30];
 return null;
}
// Project onto the actual point or line. A road centreline never establishes the curb position.
function nearest(site,coords){
 const sx=111195*Math.cos(site.latitude*Math.PI/180),sy=111195;
 let best=null;
 for(let i=0;i<coords.length;i++){
  const a=coords[Math.max(i-1,0)],b=coords[i],dx=(b[0]-a[0])*sx,dy=(b[1]-a[1])*sy;
  const ox=(site.longitude-a[0])*sx,oy=(site.latitude-a[1])*sy;
  const t=dx||dy?Math.max(0,Math.min(1,(ox*dx+oy*dy)/(dx*dx+dy*dy))):0;
  const gap=Math.hypot(ox-t*dx,oy-t*dy);
  if(!best||gap<best.gap_m)best={latitude:a[1]+t*(b[1]-a[1]),longitude:a[0]+t*(b[0]-a[0]),gap_m:gap};
 }
 return best;
}
export function openStreetContext(path){
 const db=new DatabaseSync(path,{readOnly:true});
 const meta=JSON.parse(db.prepare('SELECT json FROM metadata').get().json);
 const query=db.prepare('SELECT f.* FROM bounds b JOIN feature f ON f.id=b.id WHERE b.e>=? AND b.w<=? AND b.n>=? AND b.s<=?');
 const [s,w,n,e]=meta.bbox;
 const cache=new Map();
 function match(sites,block){
  const matches=new Map();let covered=0,matched=0;
  for(const site of sites){
   if(block&&distance(site,block)>block.radius+41)continue;
   if(site.latitude<s||site.latitude>n||site.longitude<w||site.longitude>e)continue;
   covered++;
   const dy=41/111195,dx=dy/Math.max(.001,Math.cos(site.latitude*Math.PI/180));let found=false;
   for(const row of query.iterate(site.longitude-dx,site.longitude+dx,site.latitude-dy,site.latitude+dy)){
    let f=cache.get(row.id);
    if(f===undefined){
     const tags=JSON.parse(row.tags),coords=JSON.parse(row.coords),type=classify(tags,coords);
     f=type?{kind:type[0],tag:type[1],limit:type[2],name:tags.name||tags['name:en']||'',coords}:null;
     if(cache.size>=12000)cache.clear();cache.set(row.id,f);
    }
    if(!f)continue;
    const p=nearest(site,f.coords);if(!p||p.gap_m>f.limit||(block&&distance(p,block)>block.radius))continue;
    found=true;
    const old=matches.get(row.osm);
    if(old&&old.gap_m<=p.gap_m)continue;
    matches.set(row.osm,{...p,kind:f.kind,tag:f.tag,name:f.name,osm:row.osm,nearby_cell_lux:site.value,cell_latitude:site.latitude,cell_longitude:site.longitude});
   }
   if(found)matched++;
  }
  const byKind=order.map(k=>[...matches.values()].filter(c=>c.kind===k).sort((a,b)=>a.gap_m-b.gap_m||a.osm.localeCompare(b.osm)));
  const chosen=[];
  while(chosen.length<12){
   const before=chosen.length;
   for(const group of byKind){
    while(group.length){
     const c=group.shift();if(chosen.some(old=>distance(old,c)<35))continue;
     chosen.push({...c,id:'OSM-'+c.osm.replace('/','-'),label:(c.name||c.kind)+' candidate'});break;
    }
    if(chosen.length===12)break;
   }
   if(before===chosen.length)break;
  }
  return {sites:sites.length,covered_sites:covered,matched_sites:matched,distinct_features:matches.size,candidates:chosen,source:meta};
 }
 // Use the same dated street extract for the printable location map.
 const mainRoads=db.prepare("SELECT coords FROM feature WHERE json_extract(tags,'$.highway') IN ('primary','secondary','tertiary')");
 let roads;
 function referenceRoads(){return roads??=(mainRoads.all().map(row=>JSON.parse(row.coords)));}
 return {match,meta,referenceRoads,close:()=>db.close()};
}
