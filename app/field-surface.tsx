import {useState} from 'react';
import {fieldIndex} from '../lib/field-gradient.mjs';
import {compareCounts,countHeader} from '../lib/activity.mjs';

// Distinct from the multicolor satellite palette. Positions use log(1 + lux).
const stops=[[0,24,33,95],[1,50,72,159],[3,55,164,194],[10,145,224,194],[30,241,246,170],[100,255,196,112],[1000,245,111,86]];
const colors=Array.from({length:512},(_,i)=>{
 const t=i*Math.log1p(1000)/511;
 let j=1;while(j<stops.length-1&&Math.log1p(stops[j][0])<t)j++;
 const a=stops[j-1],b=stops[j],f=(t-Math.log1p(a[0]))/(Math.log1p(b[0])-Math.log1p(a[0]));
 return a.slice(1).map((v,k)=>Math.round(v+(b[k+1]-v)*f));
});
export const fieldColor=(value:number)=>colors[Math.min(511,Math.round(Math.log1p(value)*511/Math.log1p(1000)))];
export function addFieldTiles(map:any,L:any,sites:any[],wide:boolean){
 const estimate=fieldIndex(sites,wide).estimate;
 if(!map.getPane('fieldLux')){const pane=map.createPane('fieldLux');pane.style.zIndex='415';pane.style.pointerEvents='none';}
 const grid=L.gridLayer({minZoom:12,maxZoom:19,pane:'fieldLux',zIndex:1,className:'ambient-field-layer',attribution:'Star Gaze · field lux model'});
 grid.createTile=(coords:any)=>{
  const canvas=document.createElement('canvas'),size=coords.z<=14?128:coords.z<=16?192:96;
  canvas.width=canvas.height=size;
  const step=256/size,origin=L.point(coords.x*256,coords.y*256);
  const nw=map.unproject(origin,coords.z),se=map.unproject(origin.add([256,256]),coords.z);
  const padLat=(wide?240:120)/111195,padLon=padLat/Math.max(.001,Math.cos((nw.lat+se.lat)*Math.PI/360));
  const center=(se.lng+nw.lng)/2;
  if(!sites.some(p=>p.latitude>=se.lat-padLat&&p.latitude<=nw.lat+padLat&&Math.abs(((p.longitude-center+540)%360)-180)<=(se.lng-nw.lng)/2+padLon))return canvas;
  const ctx=canvas.getContext('2d')!,img=ctx.createImageData(size,size);
  const lons=Array.from({length:size},(_,x)=>nw.lng+(se.lng-nw.lng)*(x+.5)/size);
  for(let y=0;y<size;y++){
   const latitude=map.unproject(origin.add([0,(y+.5)*step]),coords.z).lat;
   for(let x=0;x<size;x++){
    const value=estimate({latitude,longitude:lons[x]});
    if(!value.supported)continue;
    const rgb=fieldColor(value.value!),i=4*(y*size+x);
    img.data[i]=rgb[0];img.data[i+1]=rgb[1];img.data[i+2]=rgb[2];img.data[i+3]=value.support_class==='street'?255:190;
   }
  }
  ctx.putImageData(img,0,0);return canvas;
 };
 return grid.addTo(map);
}
export function FieldLegend(){return <div className="sky-legend field-surface-key"><strong>Field illuminance <small>· lux</small></strong><div className="field-ramp"/><div className="sky-ticks"><span>0</span><span>3</span><span>10</span><span>30</span><span>100</span><span>1,000+</span></div><small>Solid near readings · translucent across outdoor areas</small></div>;}
export function FieldReport({field,rows}:{field:any,rows:any[]}){
 const [result,setResult]=useState<any>(null),[err,setErr]=useState('');
 if(!field)return null;
 const v=field.validation;
 return <section className="field-method"><h2>Field coverage and quality</h2><p>{field.eligible} readings across {field.sites.length} sampled cells contribute to the lux surface. {field.transients} possible brief light spikes and {field.acquisition_excluded} geotagged readings with acquisition or lux issues were excluded.</p>
 {field.wide&&<p>{field.grid_counts.street.toLocaleString()} street, {field.grid_counts.frontage.toLocaleString()} frontage and {field.grid_counts.perimeter.toLocaleString()} perimeter-supported cells in the 20 m display grid. The lighter extension shows inferred outdoor conditions around a block.</p>}
 <details><summary>How to interpret the surface</summary><p>Each 20 m cell gets one median. Nearby cells are weighted by distance on a logarithmic lux scale. The street estimate needs three cells within 120 m and one within 60 m.  {field.wide?'Outdoor area extends coverage to nearby frontage within 85 m of a sampled cell, using at least four cells within 240 m. Farther inside a block it needs six cells within 240 m, a nearest cell within 180 m, and readings around the location with no angular gap above 165°.':'Street survey only applies the closer support rule.'} Shading over buildings represents outdoor perimeter conditions. Indoor light levels require an indoor measurement.</p>
 <p>The vehicle screen looks for one or two bright readings between two stable readings on each side, on the same device and campaign. A passing headlight and a brief pass under a fixed lamp can look alike. Steady glare can survive the screen. Inspect flagged readings and confirm the source on a repeat pass.</p>
 <p>{v.tested?('With 100 m blocks held out, '+v.tested+' of '+v.sites+' sampled cells had enough neighbors for a prediction. Mean absolute error was '+v.mae_lux.toFixed(2)+' lx. A training-median baseline scored '+v.median_baseline_mae_lux.toFixed(2)+' lx on those same cells.'):'The current slice has too little spatial support for a holdout error estimate.'} This checks interpolation within the selected survey. Calibration and performance on other nights need separate measurements.</p></details>
 <details><summary>Compare light with pedestrian counts</summary><p>Load independently observed pedestrian counts from commercial streets to test whether brighter locations had more foot traffic during this survey. Give the start time with its time zone and the counting duration. The file stays in this browser.</p>
 <a download="star-gaze-count-template.csv" href={'data:text/csv;charset=utf-8,'+encodeURIComponent(countHeader+'\n')}>Download count template</a> <label>Compare count CSV <input type="file" accept=".csv,text/csv" onChange={async e=>{const file=e.target.files?.[0];setErr('');setResult(null);if(!file)return;try{if(file.size>500000)throw Error('Use a CSV under 500 KB.');setResult(compareCounts(await file.text(),rows));}catch(e:any){setErr(e.message);}}}/></label>
 {err&&<p role="alert">{err}</p>}{result?<p role="status">{result.matched} of {result.counts} count records matched across {result.sites} field cells. {result.duplicates} duplicate windows skipped. {result.rho==null?'A rank correlation needs ten matched cells and variation in both measures.':'Spearman rank correlation '+result.rho.toFixed(2)+'.'}</p>:<p>No independent pedestrian counts supplied for this comparison.</p>}
 <small>Pairs use the nearest sampled cell within 60 m and field readings within 15 minutes of the count midpoint. The comparison uses one median per cell. Sales, land use and the cause of a lighting change require separate evidence.</small></details></section>;
}
