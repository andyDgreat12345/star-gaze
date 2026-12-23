import {useEffect,useState} from 'react';

const popFile='/lighting/shenzhen-survey-population-2020';
function cellAt(dataset:any,p:any){
 if(!dataset||!p)return null;
 const [south,west,north,east]=dataset.bounds;
 if(p.latitude<=south||p.latitude>north||p.longitude<west||p.longitude>=east)return null;
 const row=Math.floor((north-p.latitude)*dataset.rows/(north-south)),col=Math.floor((p.longitude-west)*dataset.cols/(east-west));
 return dataset.values[row]?.[col]??null;
}
function inside(p:any,ring:number[][]){
 let within=false;
 for(let i=0,j=ring.length-1;i<ring.length;j=i++){
  const [x,y]=ring[i],[a,b]=ring[j];
  if((y>p.latitude)!==(b>p.latitude)&&p.longitude<(a-x)*(p.latitude-y)/(b-y)+x)within=!within;
 }
 return within;
}
export function PlanningContext({map,date,point,layers,onLayers}:{map:any,date:string,point:any,layers:string[],onLayers:(x:string[])=>void}){
 const pop=layers.includes('population'),heat=layers.includes('heat');
 const toggle=(name:string,active:boolean)=>onLayers(active?[...layers,name]:layers.filter(l=>l!==name));
 const [population,setPopulation]=useState<any>(null),[period,setPeriod]=useState<any>(null),[popError,setPopError]=useState(''),[heatError,setHeatError]=useState('');
 useEffect(()=>{
  if(!pop||population)return;
  const abort=new AbortController();setPopError('');
  fetch(popFile+'.json',{signal:abort.signal}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(!abort.signal.aborted)setPopulation(d);}).catch(()=>{if(!abort.signal.aborted)setPopError('Population cells could not load.');});
  return()=>abort.abort();
 },[pop,population]);
 useEffect(()=>{
  setPeriod(null);setHeatError('');
  if(!heat||!date)return;
  const abort=new AbortController();
  fetch('/api/lab?'+new URLSearchParams({action:'satellite',date}),{signal:abort.signal}).then(async r=>{if(!r.ok)throw Error();return r.json();}).then(d=>{if(!abort.signal.aborted)setPeriod({date,data:d});}).catch(()=>{if(!abort.signal.aborted)setHeatError('Surface temperature could not load.');});
  return()=>abort.abort();
 },[heat,date]);
 const satellite=period?.date===date?period.data:null;
 useEffect(()=>{
  if(!map||!pop||!population)return;
  const L=window.L,[s,w,n,e]=population.bounds,dy=(n-s)/population.rows,dx=(e-w)/population.cols;
  if(!map.getPane('populationContext')){const p=map.createPane('populationContext');p.style.zIndex='360';p.style.pointerEvents='none';}
  const group=L.layerGroup().addTo(map);
  population.values.forEach((row:any[],y:number)=>row.forEach((v:number|null,x:number)=>{
   if(v===null)return;
   const alpha=Math.min(.62,.05+.57*Math.log1p(v)/Math.log1p(85000));
   L.rectangle([[n-(y+1)*dy,w+x*dx],[n-y*dy,w+(x+1)*dx]],{pane:'populationContext',interactive:false,stroke:false,fillColor:'#623797',fillOpacity:alpha,className:'population-cell'}).addTo(group);
  }));
  return()=>{group.remove();};
 },[map,pop,population]);
 useEffect(()=>{
  if(!map||!heat||!satellite?.night?.cells)return;
  const L=window.L;
  if(!map.getPane('heatContext')){const p=map.createPane('heatContext');p.style.zIndex='370';p.style.pointerEvents='none';}
  const features=satellite.night.cells.filter((c:any)=>c.accepted).map((c:any)=>({type:'Feature',geometry:c.geometry,properties:{celsius:c.celsius}}));
  const layer=L.geoJSON(features,{pane:'heatContext',interactive:false,style:(f:any)=>({color:'#a0440a',weight:2,dashArray:'5 3',fillColor:'#ff8c32',fillOpacity:Math.max(.06,Math.min(.46,(f.properties.celsius-15)/50)),className:'planning-heat-cell'})}).addTo(map);
  return()=>layer.remove();
 },[map,heat,satellite]);
 const residents=cellAt(population,point),pixel=point&&satellite?.night?.cells?.find((c:any)=>c.accepted&&inside(point,c.geometry.coordinates[0]));
 return <section className="planning-layers"><h3>Planning context</h3>
 <label className="check-field"><input type="checkbox" checked={pop} onChange={e=>toggle('population',e.target.checked)}/>Resident population · 2020</label>
 {pop&&<><small><i className="population-swatch"/>Purple shading runs from 0 to 85,000 estimated residents per roughly 1 km cell. Click to read the WorldPop estimate.</small>
 {popError?<p role="alert">{popError}</p>:!population?<small>Loading population…</small>:point&&<p>{residents===null?'Outside population coverage.':Math.round(residents).toLocaleString()+' estimated residents in this cell.'}</p>}
 <a href={popFile+'.tif'} download>Download population GeoTIFF</a></>}
 <label className="check-field"><input type="checkbox" checked={heat} onChange={e=>toggle('heat',e.target.checked)}/>Night surface temperature</label>
 {heat&&<><small><i className="heat-swatch"/>Orange outlines mark accepted MODIS 1 km cells. Darker fill indicates warmer surfaces. Click for °C.</small>
 <p>{heatError||(!date?'Select a field date.':!satellite?'Loading temperature…':satellite.night?.summary?.accepted? satellite.night.summary.accepted+' accepted cells · '+satellite.period.start+' to '+satellite.period.end:'No accepted nighttime cells for this date.')}</p>
 {point&&satellite&&<small>{pixel?pixel.celsius.toFixed(1)+' °C surface temperature in this composite.':'No accepted temperature at this location.'}</small>}</>}
 </section>;
}
