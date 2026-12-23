import {useEffect,useRef,useState} from 'react';
import {fieldColor} from './field-surface';
import {addPreviewBasemap} from './preview-basemap';
export function VerificationMap({center,radius,cells,checkpoints,selected,onChoose,onPlace,tolerance,route=[]}:any){
 const el=useRef<HTMLDivElement>(null),map=useRef<any>(null),events=useRef<any>({}),[ready,setReady]=useState(false),[error,setError]=useState('');
 const g=useRef<any>(null);
 events.current={onChoose,onPlace};
 useEffect(()=>{
  let mounted=true;
  const start=()=>{
   if(!mounted)return;
   const L=window.L;if(!L){setError('The map library could not load. Checkpoint coordinates are available in the table.');return;}
   const m=L.map(el.current,{preferCanvas:true,zoomAnimation:false}).setView([center.latitude,center.longitude],16);
   addPreviewBasemap(L,m,setError);
   m.on('click',(e:any)=>events.current.onPlace?.({latitude:+e.latlng.lat.toFixed(6),longitude:+e.latlng.wrap().lng.toFixed(6)}));
   map.current=m;g.current=L.layerGroup().addTo(m);setReady(true);
  };
  if(document.readyState==='loading'&&!window.L)document.addEventListener('DOMContentLoaded',start,{once:true});else start();
  return()=>{mounted=false;document.removeEventListener('DOMContentLoaded',start);map.current?.remove();map.current=null;};
 },[]);
 useEffect(()=>{
  if(!ready)return;
  const L=window.L;
  map.current.fitBounds(L.latLng(center.latitude,center.longitude).toBounds(2*radius),{padding:[15,15],maxZoom:18,animate:false});
 },[ready,center.latitude,center.longitude,radius]);
 useEffect(()=>{
  if(!ready)return;
  const L=window.L,layer=g.current;layer.clearLayers();
  if(cells?.length)L.geoJSON(cells,{interactive:false,style:(f:any)=>({stroke:false,fillColor:'rgb('+fieldColor(f.properties.estimated_lux).join(',')+')',fillOpacity:f.properties.support_class==='street'?.86:.58})}).addTo(layer);
  for(const p of route)L.circleMarker([p.latitude,p.longitude],{radius:2,color:'#137367',weight:0,fillOpacity:.6,interactive:false}).addTo(layer);
  L.circle([center.latitude,center.longitude],{radius,fill:false,color:'#52695c',weight:1,dashArray:'5 5',interactive:false}).addTo(layer);
  for(const c of checkpoints){
   const icon=L.divIcon({className:'verify-marker '+(c.id===selected?'selected ':'')+(c.error_lx!=null&&Math.abs(c.error_lx)>tolerance?'discrepancy':c.status==='Checked'?'checked':c.status==='No model support'?'unsupported':'waiting'),iconSize:[28,28],iconAnchor:[14,14],html:''});
   const marker=L.marker([c.latitude,c.longitude],{icon,title:c.id+' · '+c.label,alt:'Checkpoint '+c.id}).on('click',()=>events.current.onChoose?.(c.id)).addTo(layer);
   marker.getElement().textContent=c.id;
  }
 },[ready,cells,checkpoints,route,selected,center,radius,tolerance]);
 return <div>{error&&<p role="status" className="basemap-notice">{error}</p>}<div className="verify-map" aria-label="Block and checkpoint map" ref={el}/></div>;
}
