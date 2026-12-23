// Fixed bands keep printed surveys comparable and the legend readable in the field.
export const bands=[
 [0,'#303779','<1'],[1,'#3878a6','1–<3'],[3,'#58b9b6','3–<10'],
 [10,'#b9d99e','10–<30'],[30,'#efbd71','30–<100'],[100,'#d86e4f','100+']
];
export function inspectionMap(sites,grid,visits,roads){
 if(!sites.length)return '<div class="empty-map">No eligible outdoor readings in this time window.</div>';
 const W=405,H=320,origin=sites[0],dy=111195,dx=dy*Math.max(.000001,Math.cos(origin.latitude*Math.PI/180));
 const local=(lon,lat)=>[(((lon-origin.longitude+540)%360)-180)*dx,(lat-origin.latitude)*dy];
 let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
 function extend(lon,lat){const [x,y]=local(lon,lat);xmin=Math.min(xmin,x);xmax=Math.max(xmax,x);ymin=Math.min(ymin,y);ymax=Math.max(ymax,y);}
 for(const p of [...sites,...visits])extend(p.longitude,p.latitude);
 for(const f of grid){const ring=f.geometry.coordinates[0];extend(...ring[0]);extend(...ring[2]);}
 const scale=Math.min((W-56)/Math.max(100,xmax-xmin),(H-52)/Math.max(100,ymax-ymin));
 const project=(lon,lat)=>{const [x,y]=local(lon,lat);return [W/2+(x-(xmin+xmax)/2)*scale,H/2-(y-(ymin+ymax)/2)*scale];};
 const n=v=>v.toFixed(2),xy=p=>p.map(n).join(',');
 const paths=bands.map(()=>[]);
 for(const f of grid){
  const coords=f.geometry.coordinates[0],a=project(...coords[0]),b=project(...coords[2]);
  const idx=bands.findLastIndex(([min])=>f.properties.estimated_lux>=min);
  paths[idx].push('M'+xy(a)+'H'+n(b[0])+'V'+n(b[1])+'H'+n(a[0])+'Z');
 }
 const background=[];
 for(const road of roads){
  const projected=road.map(coord=>project(...coord));
  if(!projected.some(([x,y])=>x>=-20&&x<=W+20&&y>=-20&&y<=H+20))continue;
  background.push('M'+projected.map(xy).join('L'));
 }
 const markers=sites.map(s=>{const [x,y]=project(s.longitude,s.latitude);return '<circle cx="'+n(x)+'" cy="'+n(y)+'" r="1.25"/>';}).join('');
 const labels=[];
 const pins=visits.map((p,i)=>{
  const [x,y]=project(p.longitude,p.latitude);
  const offsets=[[0,-14],[15,0],[-15,0],[0,15],[15,-12],[-15,-12],[-19,14],[21,13]];
  const [ox,oy]=offsets.find(([a,b])=>x+a>10&&x+a<W-10&&y+b>10&&y+b<H-10&&labels.every(l=>Math.hypot(l[0]-x-a,l[1]-y-b)>20))||offsets[0];
  const lx=x+ox,ly=y+oy;labels.push([lx,ly]);
  return '<path d="M'+xy([x,y])+'L'+xy([lx,ly])+'" stroke="#182d33" stroke-width="1.5"/><circle cx="'+n(x)+'" cy="'+n(y)+'" r="2.3" fill="#172d32"/><circle cx="'+n(lx)+'" cy="'+n(ly)+'" r="8.2" fill="#18372f" stroke="white" stroke-width="1.2"/><text x="'+n(lx)+'" y="'+n(ly+3.5)+'" text-anchor="middle" fill="white" font-size="10" font-weight="700">'+(i+1)+'</text>';
 }).join('');
 const unit=10**Math.floor(Math.log10(62/scale)),bar=[5,2,1].map(x=>x*unit).find(x=>x*scale<=62);
 return '<svg class="route-map" viewBox="0 0 '+W+' '+H+'" aria-label="Outdoor illuminance with sampled cells and numbered field visits" role="img"><rect width="100%" height="100%" fill="#f1f3ef"/><path d="'+background.join('')+'" fill="none" stroke="#cdd4ce" stroke-width=".85"/>'+paths.map((p,i)=>'<path fill="'+bands[i][1]+'" d="'+p.join('')+'"/>').join('')+'<g fill="#132e33" stroke="white" stroke-width=".4">'+markers+'</g>'+pins+'<g fill="#263b36" font-size="10"><text x="16" y="18" font-weight="700">N</text><path d="M20 22l-4 13 4-3 4 3z"/><rect x="8" y="'+(H-27)+'" width="'+n(Math.max(44,bar*scale+16))+'" height="25" rx="2" fill="#f1f3ef"/><text x="14" y="'+(H-14)+'">'+(bar>=1000?bar/1000+' km':bar+' m')+'</text><path d="M14 '+(H-10)+'v3h'+n(bar*scale)+'v-3" fill="none" stroke="#263b36" stroke-width="1.4"/></g></svg>';
}
