'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {Check,ChevronRight,Database,Layers3,Map,MapPin,Upload,X,RefreshCw,Search,AlertTriangle} from 'lucide-react';
import {METRICS} from '../lib/science.mjs';
import {UploadReport} from './upload-report';
import {PlanningContext} from './planning-context';
import {addFieldTiles,FieldLegend,FieldReport} from './field-surface';
import {CampaignTable,ReadingTable} from './catalog';
import {SurveySummary,SiteList,AnalysisTools,downloadSaved} from './map-evidence';
import {DarkMapViewer} from './darkmap-panel';
import {RadianceHistory,SkyglowLegend} from './skyglow-info';
import {GovernmentPanel} from './explore-panels';
import {MAP_LAYERS,LIGHTING,SOURCES} from '../lib/government.mjs';
import {addPreviewBasemap} from './preview-basemap';
declare global{interface Window{L:any;}}
const api='/api/lab';
const fmt=(v:any,d=2)=>v==null?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:d});
const time=(s:string)=>s?new Date(s).toLocaleString('en-GB',{timeZone:'Asia/Shanghai',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'No time';
async function req(action:string,body?:any,query?:any):Promise<any>{const res=await fetch(api+'?'+new URLSearchParams({action,...query}),{cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})}:{})});const v:any=await res.json();if(!res.ok)throw Error(v.error??'Request failed.');return v;}
function color(v:number,m:string){const t=m==='lux'?Math.min(1,Math.max(0,(Math.log10(Math.max(v,.1))+1)/4)):m==='temperature'?Math.max(0,Math.min(1,(v-20)/20)):m==='radiance'?Math.min(1,Math.log1p(v)/Math.log(101)):v/100;return ['#26896f','#64ad72','#c3be56','#ed9e45','#de6246'][Math.max(0,Math.min(4,Math.floor(t*5)))];}
const tips:any={lux:'Upward-facing illuminance. Mounting and field of view affect interpretation.',blue_share:'415, 445 and 480 nm counts / all eight visible channels. Uncalibrated proxy, not a physical blue-light dose.',temperature:'Device temperature. Shielding and self-heating are not documented.',humidity:'Relative humidity recorded by the device.',radiance:'Public reference radiance stays in its original units. It is not averaged with lux.'};
export default function Lab({userName,signedIn}:{userName:string,signedIn:boolean}){
 const initialSlice=useRef(new URLSearchParams(location.search)).current;
 const initialHour=(key:string,fallback:number)=>{
  const value=initialSlice.get(key);
  return value!==null&&/^(?:[0-9]|1[0-9]|2[0-4])$/.test(value)?Number(value):fallback;
 };
 const [view,setView]=useState(()=>({'/analysis':'insights','/recommendations':'insights','/official-data':'datasets','/data':'datasets','/model':'insights'} as Record<string,string>)[location.pathname]||'map'),[metric,setMetric]=useState('lux'),[date,setDate]=useState(()=>{const d=initialSlice.get('date');return d!==null&&(!d||/^\d{4}-\d{2}-\d{2}$/.test(d))?d:'2026-08-15';}),[hourStart,setHourStart]=useState(()=>initialHour('from',20)),[hourEnd,setHourEnd]=useState(()=>initialHour('to',24)),[flagged,setFlagged]=useState(false),[dataset,setDataset]=useState(()=>{const value=new URLSearchParams(location.search).get('campaign')||'';return /^[a-f0-9]{64}$/.test(value)?value:'';}),[mode,setMode]=useState(initialSlice.get('display')==='points'?'measured':'estimated');
 const [data,setData]=useState<any>(null),[files,setFiles]=useState<any[]>([]),[health,setHealth]=useState<any>(null),[runs,setRuns]=useState<any[]>([]),[selected,setSelected]=useState<any>(null),[estimate,setEstimate]=useState<any>(null),[surface,setSurface]=useState<any[]>([]);
 const [busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[updated,setUpdated]=useState<Date|null>(null),[upload,setUpload]=useState(false),[csv,setCsv]=useState(''),[name,setName]=useState(''),[device,setDevice]=useState('star-eye-legacy'),[sourceType,setSourceType]=useState('field_sensor'),[offset,setOffset]=useState(8),[calibration,setCalibration]=useState(''),[mapError,setMapError]=useState('');
 const [sourceId,setSourceId]=useState(()=>SOURCES.find(s=>s.id===initialSlice.get('source'))?.id||'');
 const [officialLayer,setOfficialLayer]=useState(()=>['skyglow','xichong_sky','annual_viirs'].includes(initialSlice.get('layer')||'')?initialSlice.get('layer')!:'annual_viirs'),[officialDate,setOfficialDate]=useState('2026-08-15'),[satelliteInfo,setSatelliteInfo]=useState<any>(null),[layerError,setLayerError]=useState(''),[mapReady,setMapReady]=useState(0),[target,setTarget]=useState<any>(null);
 const [tab,setTab]=useState(location.pathname==='/official-data'?'official':initialSlice.get('tab')==='readings'?'readings':'campaigns');
 const yearParam=Number(initialSlice.get('year'));
 const [radianceYear,setRadianceYear]=useState(yearParam>=2012&&yearParam<=2025?Math.floor(yearParam):2025);
 const [officialHour,setOfficialHour]=useState(0);
 const selectOverlay=(key:string)=>{
  if(key==='himawari'){
   const recent=new Date(Date.now()-2*3600000);
   setOfficialDate(recent.toISOString().slice(0,10));setOfficialHour(recent.getUTCHours());
  }
  setOfficialLayer(key);
 };
 const annualView=officialLayer==='annual_viirs';
 const [extent,setExtent]=useState(['world','field'].includes(initialSlice.get('extent')||'')?initialSlice.get('extent')!:'shenzhen');
 const [picked,setPicked]=useState<{latitude:number,longitude:number}|null>(null),[skyRead,setSkyRead]=useState<any>(null);
 const showsSky=officialLayer==='skyglow'||officialLayer==='xichong_sky';
 const skySite=selected||picked;
 const contextTime=selected?.timestamp||(date&&hourStart<24?date+'T'+String(hourStart).padStart(2,'0')+':00:00+08:00':'');
 useEffect(()=>{
  setSkyRead(null);
  if(!skySite||(!showsSky&&!annualView))return;
  const abort=new AbortController();
  const url='/api/lab?'+new URLSearchParams({action:'skyglow',lat:String(skySite.latitude),lon:String(skySite.longitude),at:contextTime});
  fetch(url,{signal:abort.signal}).then(async r=>{if(!r.ok)throw Error();return r.json();})
   .then(v=>{if(!abort.signal.aborted)setSkyRead(v);}).catch(()=>{if(!abort.signal.aborted)setSkyRead({error:true});});
  return()=>abort.abort();
 },[skySite?.latitude,skySite?.longitude,contextTime,showsSky,annualView]);
 const [showSites,setShowSites]=useState(false),[showChanges,setShowChanges]=useState(false);
 const [bounds,setBounds]=useState(''),[dates,setDates]=useState<any>({}),[overrides,setOverrides]=useState<any>({});
 const [calculation,setCalculation]=useState<any>(null),[calcError,setCalcError]=useState('');
 const legacyModel=useRef(location.pathname==='/model').current;
 const hasMap=view!=='datasets', isPlan=view==='insights', sitesVisible=isPlan||showSites;
 const pendingEstimate=useRef(0);
 const clearPoint=()=>{setPicked(null);pendingEstimate.current++;setTarget(null);setSelected(null);setEstimate(null);};
 const officialRef=useRef<any>(null);
 const mapRef=useRef<any>(null),layerRef=useRef<any>(null),mapDiv=useRef<HTMLDivElement>(null),seq=useRef(0),filterRef=useRef<any>(null),drawRef=useRef<any>(null);
 const [planningLayers,setPlanningLayers]=useState(()=>[...new Set((initialSlice.get('context')||'').split(',').filter(x=>['heat','population'].includes(x)))]);
 const [mobileFilters,setMobileFilters]=useState(false);
 const layerHeading=useRef<HTMLHeadingElement>(null);
 const [fieldRange,setFieldRange]=useState(initialSlice.get('range')==='street'?'street':'area');
 const [fieldViewport,setFieldViewport]=useState<any>(null);
 const filters={range:fieldRange,date,hourStart,hourEnd,utcOffset:8,includeFlagged:flagged,dataset};filterRef.current={...filters,metric};
 const refresh=useCallback(async()=>{const n=++seq.current;try{const d=await req('snapshot',undefined,{...filters,metric});if(n!==seq.current)return;setData({...d,sliceKey:JSON.stringify([dataset,date,hourStart,hourEnd,flagged,metric,fieldRange])});setFiles(d.datasets);setHealth(d.health);setRuns(d.runs);setUpdated(new Date());setError('');}catch(e:any){if(n===seq.current)setError(e.message);}},[date,hourStart,hourEnd,flagged,dataset,metric,fieldRange]);
 useEffect(()=>{
  let running=false;
  async function load(initial=false){
   if(running||(!initial&&document.visibilityState!=='visible'))return;
   running=true;
   try{await refresh();}finally{running=false;}
  }
  // WebKit can initially report a newly opened or embedded map as hidden.
  // Fetch its selected survey once; suspend only periodic work in hidden tabs.
  void load(true);
  const onVisible=()=>{if(document.visibilityState==='visible')void load();};
  const timer=setInterval(()=>void load(),15000);
  document.addEventListener('visibilitychange',onVisible);
  return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',onVisible);seq.current++;};
 },[refresh]);
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),9000);return()=>clearTimeout(t);},[notice]);
 const revision=files.map(f=>f.id).sort().join(',');
 const scope=JSON.stringify([dataset,date,hourStart,hourEnd,flagged]);
 const queryKey=JSON.stringify({action:'insights',date,hourStart,hourEnd,utcOffset:8,includeFlagged:flagged,dataset,...(overrides.scope===scope?overrides.query:{})});
 const report=calculation?.key===queryKey+revision?calculation.value:null;
 useEffect(()=>{
  if(!hasMap||!data)return;
  const abort=new AbortController();setCalcError('');
  (async()=>{
   try{const response=await fetch('/api/lab?'+new URLSearchParams(JSON.parse(queryKey)),{signal:abort.signal});const value=await response.json();if(!response.ok)throw Error(value.error||'Analysis unavailable');if(!abort.signal.aborted)setCalculation({key:queryKey+revision,value});}
   catch(e:any){if(!abort.signal.aborted)setCalcError(e.message);}
  })();
  return()=>abort.abort();
 },[hasMap,queryKey,revision,!!data]);
 useEffect(()=>{setDates({});setBounds('');},[scope]);
 const currentKey=JSON.stringify([dataset,date,hourStart,hourEnd,flagged,metric,fieldRange]);
 const field=data?.sliceKey===currentKey?data.field:null;
 const [automatic,setAutomatic]=useState<any>(null),[placePins,setPlacePins]=useState(true),[placeError,setPlaceError]=useState('');
 const autoKey=JSON.stringify([dataset,date,hourStart,hourEnd,fieldRange]);
 const [retrySurvey,setRetrySurvey]=useState(0);
 const automaticValue=automatic?.key===autoKey?automatic.value:null;
 useEffect(()=>{
  setPlaceError('');
  if(!hasMap||!dataset)return;
  const abort=new AbortController();let retry:ReturnType<typeof setTimeout>;
  fetch('/api/lab?'+new URLSearchParams({action:'survey-report',dataset,date,hourStart:String(hourStart),hourEnd:String(hourEnd),range:fieldRange}),{signal:abort.signal})
   .then(async r=>{if(!r.ok)throw Error('The automatic survey report could not be loaded.');return r.json();})
   .then(value=>{if(!abort.signal.aborted)setAutomatic({key:autoKey,value});})
   .catch(e=>{if(!abort.signal.aborted){setPlaceError(e.message);retry=setTimeout(()=>setRetrySurvey(v=>v+1),15000);}});
  return()=>{abort.abort();clearTimeout(retry);};
 },[autoKey,hasMap,retrySurvey]);
 const ambientMode=mode==='estimated'&&metric==='lux';
 const fieldTileKey=JSON.stringify(field?.sites||[]);
 const nearbyField=ambientMode&&fieldViewport?.zoom>=12&&field?.sites.some((p:any)=>fieldViewport.bounds.contains([p.latitude,p.longitude]));
 useEffect(()=>{
  if(!ambientMode||!hasMap||!mapRef.current||!field?.sites.length)return;
  const tiles=addFieldTiles(mapRef.current,window.L,field.sites,field.wide);
  return()=>{tiles.remove();};
 },[ambientMode,hasMap,mapReady,fieldTileKey,fieldRange]);
 const draw=()=>{const m=mapRef.current,g=layerRef.current;if(!m||!g)return;m.invalidateSize();g.clearLayers();const L=window.L;
  if(mode==='estimated'&&!ambientMode)for(const p of surface){const dy=15/111195,dx=15/(111195*Math.cos(p.latitude*Math.PI/180));L.rectangle([[p.latitude-dy,p.longitude-dx],[p.latitude+dy,p.longitude+dx]],{stroke:false,fillColor:color(p.value,metric),fillOpacity:.48,interactive:false}).addTo(g);}
  if(!ambientMode&&data?.sliceKey===currentKey)for(const p of (data?.observations??[]).filter((p:any)=>p[metric]!=null)){L.circleMarker([p.latitude,p.longitude],{radius:mode==='estimated'?3:4,color:p.usable&&p.ambient_status!=='possible_transient'?'#20483f':'#b60048',weight:p.usable&&p.ambient_status!=='possible_transient'?0.65:3,bubblingMouseEvents:false,fillColor:color(p[metric],metric),fillOpacity:.92}).on('click',(e:any)=>{L.DomEvent.stopPropagation(e);pendingEstimate.current++;setTarget(null);setSelected(p);setEstimate(null);}).addTo(g);}
  if(placePins)for(const p of automaticValue?.places?.candidates||[]){
   const icon=L.divIcon({className:'auto-place-marker',html:'◇',iconSize:[22,22],iconAnchor:[11,11]});
   const label=document.createElement('span');label.textContent=p.kind+' · '+p.tag+' · '+Math.round(p.gap_m)+' m from a sampled cell';
   L.marker([p.latitude,p.longitude],{icon,title:p.kind,alt:p.kind+' candidate'}).bindPopup(label).addTo(g);
  }
  if(sitesVisible)for(const [i,p] of (report?.next?.candidates||[]).entries()){
   const icon=L.divIcon({className:'survey-marker',html:String(i+1),iconSize:[24,24],iconAnchor:[12,12]});
   L.marker([p.latitude,p.longitude],{icon,title:'Survey site '+(i+1),alt:'Survey site '+(i+1)}).on('click',()=>{pendingEstimate.current++;setSelected(null);setEstimate(null);setTarget({...p,rank:i+1});}).addTo(g);
  }
  if(showChanges||isPlan)for(const p of report?.changes?.candidates||[]){
   L.circleMarker([p.latitude,p.longitude],{radius:9,color:'#a64715',weight:3,fillColor:'#ffcc79',fillOpacity:.6}).bindTooltip('Candidate change '+fmt(p.delta)+' lx').on('click',()=>{setTarget(p);setSelected(null);setEstimate(null);}).addTo(g);
  }
  if(target)L.circleMarker([target.latitude,target.longitude],{radius:12,color:'#8059b0',weight:3,fillOpacity:.2,interactive:false}).addTo(g);
 };drawRef.current=draw;
 useEffect(()=>{if(!hasMap)return;let stopped=false;let resize:ResizeObserver|undefined;async function init(){try{if(!window.L)await new Promise<void>((resolve,reject)=>{const script=document.createElement('script');script.src='/leaflet.js';script.onload=()=>resolve();script.onerror=()=>reject(Error('Map library could not load.'));document.head.appendChild(script);});if(stopped||!mapDiv.current)return;const L=window.L,m=L.map(mapDiv.current,{zoomControl:false,fadeAnimation:false,zoomAnimation:false,markerZoomAnimation:false}).setView(target?[target.latitude,target.longitude]:extent==='world'?[20,10]:[22.59,114.08],target?16:extent==='world'?2:10);L.control.zoom({position:'bottomright'}).addTo(m);addPreviewBasemap(L,m,setMapError);mapRef.current=m;const viewport=()=>setFieldViewport({zoom:m.getZoom(),bounds:m.getBounds().pad(.06)});m.on('moveend zoomend resize',viewport);viewport();layerRef.current=L.layerGroup().addTo(m);m.on('click',async(e:any)=>{const id=++pendingEstimate.current;try{setTarget(null);setSelected(null);setPicked({latitude:e.latlng.lat,longitude:e.latlng.wrap().lng});setEstimate({loading:true});const answer=await req('estimate',undefined,{...filterRef.current,lat:e.latlng.lat,lon:e.latlng.wrap().lng});if(id===pendingEstimate.current)setEstimate(answer);}catch(e:any){if(id===pendingEstimate.current)setError(e.message);}});resize=new ResizeObserver(()=>m.invalidateSize());resize.observe(mapDiv.current);m.invalidateSize();drawRef.current?.();setMapError('');setMapReady(n=>n+1);}catch(e:any){setMapError(e.message);}}init();return()=>{stopped=true;resize?.disconnect();mapRef.current?.remove();mapRef.current=null;layerRef.current=null;};},[hasMap]);
 useEffect(()=>{drawRef.current?.();},[data,surface,metric,mode,view,target,sitesVisible,showChanges,report,mapReady,currentKey,placePins,automaticValue]);
 useEffect(()=>{if(mode!=='estimated'||ambientMode){setSurface([]);return;}let cancelled=false;req('surface',undefined,{...filters,metric}).then(v=>{if(!cancelled)setSurface(v.cells);}).catch(e=>{if(!cancelled)setError(e.message);});return()=>{cancelled=true;};},[mode,data,metric]);
 const [skyTileError,setSkyTileError]=useState(false);
 useEffect(()=>{
  setSkyTileError(false);
  if((!showsSky&&!annualView)||!hasMap||!mapRef.current)return;
  const url='/api/skyglow/tiles/{z}/{x}/{y}.png'+(annualView?'?year='+radianceYear:'');
  const tiles=window.L.tileLayer(url,{opacity:nearbyField ? .28 : .67,maxZoom:19,attribution:annualView?'Source: <a href="https://eogdata.mines.edu/products/vnl/">EOG, Colorado School of Mines</a>':'Skyglow © <a href="https://doi.org/10.5880/GFZ.1.4.2016.001">Falchi et al.</a> · <a href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>'});
  tiles.on('tileerror',()=>setSkyTileError(true)).addTo(mapRef.current);
  return()=>{tiles.remove();};
 },[showsSky,annualView,radianceYear,hasMap,mapReady,!!nearbyField]);
 const fieldFocus=field?.sites.length?(field.block_example||field.sites[Math.floor(field.sites.length/2)]):null;
 const focusField=()=>{if(fieldFocus&&mapRef.current){clearPoint();setMode('estimated');setMetric('lux');setExtent('field');mapRef.current.setView([fieldFocus.latitude,fieldFocus.longitude],16);}};
 const directField=useRef(initialSlice.get('extent')==='field');
 useEffect(()=>{if(directField.current&&hasMap&&mapRef.current&&fieldFocus){directField.current=false;focusField();}},[hasMap,mapReady,fieldTileKey,fieldRange]);
 const frameAtlas=(area:string)=>{
  clearPoint();setExtent(area);
  mapRef.current?.setView(area==='world'?[20,10]:[22.59,114.08],area==='world'?2:10);
 };
 useEffect(()=>{
  let cancelled=false;officialRef.current?.remove();officialRef.current=null;setLayerError('');setSatelliteInfo(null);
  if(!hasMap||!mapRef.current||!officialLayer)return;
  const layer=(MAP_LAYERS as any)[officialLayer];
  if(layer.localRaster)return;
  if(layer.place){
   const ref=LIGHTING['sz-xichong'],place=[ref.location.latitude,ref.location.longitude];
   const content=document.createElement('div'),title=document.createElement('strong');
   title.textContent='Xichong Dark Sky Community';
   content.append(title);
   for(const row of ref.annual){
    const line=document.createElement('div');
    line.textContent=row.year+' · '+row.sky_mag_arcsec2+' '+ref.units;
    content.append(line);
   }
   const description=document.createElement('p');
   description.textContent='Clear, moonless nights. This pin marks the community. The report gives no instrument coordinates.';
   content.append(description);
   const link=document.createElement('a');link.href=ref.url;link.textContent='Shenzhen Meteorological Bureau ↗';
   link.target='_blank';link.rel='noreferrer';content.append(link);
   const marker=window.L.marker(place,{title:'Xichong community reference',alt:'Xichong community reference'});
   officialRef.current=marker.addTo(mapRef.current).bindPopup(content);
   mapRef.current.setView(place,12);marker.openPopup();
  }else if(layer.numeric){
   req('satellite',undefined,{date:officialDate}).then(context=>{if(cancelled)return;const frame=context[layer.phase];if(!frame)throw Error(context.message||'Numeric satellite data unavailable.');setSatelliteInfo({...frame,status:context.status,fetched_at:context.fetched_at});
    const features=frame.cells.filter((c:any)=>c.accepted).map((c:any)=>({type:'Feature',geometry:c.geometry,properties:c}));
    officialRef.current=window.L.geoJSON({type:'FeatureCollection',features},{style:(f:any)=>({color:'#485d51',weight:1,fillColor:color(f.properties.celsius,'temperature'),fillOpacity:.48}),onEachFeature:(f:any,l:any)=>l.bindPopup(`<strong>MODIS ${layer.phase} surface temperature</strong><br>${f.properties.celsius.toFixed(2)} °C · QC ${f.properties.qc}<br>Composite ${frame.period.start} – ${frame.period.end}<br>Clear-sky dates: ${(f.properties.clear_sky_dates||[]).join(', ')||'not supplied'}`),attribution:'NASA LP DAAC / ORNL DAAC · MOD11A2.061'}).addTo(mapRef.current);officialRef.current.eachLayer((p:any)=>p.bringToBack());
    if(!features.length)setLayerError('No satellite cells pass strict quality screening in this footprint and period. The numeric layer remains blank.');
   }).catch(e=>{if(!cancelled)setLayerError(e.message);});
  }else officialRef.current=window.L.tileLayer(`/api/tiles?source=${officialLayer}&date=${officialDate}&hour=${officialHour}&z={z}&x={x}&y={y}`,{opacity:.65,maxNativeZoom:layer.maxNativeZoom,maxZoom:19,attribution:layer.subdaily?'JMA Himawari-9 / NASA GIBS':'NASA GIBS / MODIS / VIIRS / SEDAC'}).on('tileerror',()=>setLayerError('Official imagery could not load for this date/connection. Blank pixels may also be no data or cloud cover.')).addTo(mapRef.current);
  return()=>{cancelled=true;officialRef.current?.remove();officialRef.current=null;};
 },[officialLayer,officialDate,officialHour,view,mapReady]);
 const showFile=(id:string)=>{setDataset(id);setDate('');setHourStart(0);setHourEnd(24);setView('map');setTarget(null);setSelected(null);setEstimate(null);};
 const analyzeCampaign=(id:string)=>work('campaign',async()=>{
  const result=await req('observations',undefined,{dataset:id,includeFlagged:true});
  const days=result.observations.map((r:any)=>new Date(Date.parse(r.timestamp)+8*3600000).toISOString().slice(0,10)).sort();
  setDate(days.at(-1)||'');setHourStart(0);setHourEnd(24);setDataset(id);setView('insights');
 });
 const focus=(p:any)=>{pendingEstimate.current++;setTarget(p);setSelected(null);setEstimate(null);mapRef.current?.setView([p.latitude,p.longitude],16);};
 const onPoint=(p:any)=>{setMode('measured');setTarget(p);setSelected(p);setEstimate(null);setDate('');setHourStart(0);setHourEnd(24);setDataset('');setFlagged(!p.usable);setView('map');};
 async function work(label:string,fn:()=>Promise<any>){setBusy(label);setError('');try{await fn();}catch(e:any){setError(e.message);}finally{setBusy('');}}
 const saveModel=()=>work('analysis',async()=>{await req('analyze',{filters,metric});await refresh();setNotice('Model run saved in your account.');});
 const submit=(e:React.FormEvent)=>{e.preventDefault();work('upload',async()=>{const r=await req('import',{name,csv,deviceId:device,utcOffset:offset,sourceType,calibrationId:calibration||null});setNotice(r.alreadyImported?'This exact dataset is already imported.':`Stored ${r.rows} source rows (${r.mapped} geotagged).`);setUpload(false);
 if(r.automatic){clearPoint();setDataset(r.id);setDate(r.automatic.default_date||'');setHourStart(r.automatic.hour_start??0);setHourEnd(r.automatic.hour_end??24);setFlagged(false);setMetric('lux');setMode('estimated');setExtent('campaign');setOfficialLayer('');setPlacePins(true);setView('map');setNotice(r.automatic.status==='pending'?'Drive stored. The server will retry its analysis automatically.':'Upload analyzed. Showing the drive and its available checkpoint candidates.');}
 else{setDataset('');setTab('campaigns');setView('datasets');await refresh();}});};
 const rows=data?.observations??[];
 const lastFitted=useRef('');
 useEffect(()=>{
  if(!hasMap||!dataset||target||extent==='field'||officialLayer==='xichong_sky'){lastFitted.current='';return;}
  const points=(data?.observations??[]).filter((r:any)=>r.dataset_ids?.includes(dataset));
  if(!points.length||!mapRef.current||lastFitted.current===dataset)return;
  mapRef.current.fitBounds(window.L.latLngBounds(points.map((r:any)=>[r.latitude,r.longitude])).pad(.15),{maxZoom:17});
  lastFitted.current=dataset;
 },[view,dataset,data,mapReady,target,officialLayer]);
 const planFitted=useRef('');
 useEffect(()=>{
  if(!isPlan){planFitted.current='';return;}
  const sites=report?.next?.candidates;
  if(!sites?.length||!mapRef.current||planFitted.current===queryKey)return;
  mapRef.current.fitBounds(window.L.latLngBounds(sites.map((p:any)=>[p.latitude,p.longitude])).pad(.25),{maxZoom:16});
  planFitted.current=queryKey;
 },[isPlan,report,mapReady,queryKey]);
 const nav=[['map','Observation map'],['insights','Recommendations'],['datasets','Data library']];
 const library=(section:string)=>{setTab(section);setView('datasets');};
 const setSection=(v:string)=>{clearPoint();setView(v);};
 useEffect(()=>{
  const path=isPlan?'/recommendations':view==='datasets'?(tab==='official'?'/official-data':'/data'):'/map';
  const q=new URLSearchParams();
  if(view==='datasets'&&tab==='official'&&sourceId)q.set('source',sourceId);
  if(hasMap&&planningLayers.length)q.set('context',planningLayers.join(','));
  if(hasMap&&fieldRange==='street')q.set('range','street');
  if(hasMap&&mode==='measured')q.set('display','points');
  if(hasMap&&['world','field'].includes(extent))q.set('extent',extent);
  if(hasMap&&['xichong_sky','skyglow','annual_viirs'].includes(officialLayer))q.set('layer',officialLayer);
  if(hasMap&&annualView)q.set('year',String(radianceYear));
  if(view==='datasets'&&tab==='readings')q.set('tab','readings');
  if(hasMap){if(dataset)q.set('campaign',dataset);if(date!=='2026-08-15')q.set('date',date);if(hourStart!==20)q.set('from',String(hourStart));if(hourEnd!==24)q.set('to',String(hourEnd));}
  const next=path+(q.size?'?'+q:'');if(location.pathname+location.search!==next)history.replaceState(null,'',next);
 },[view,tab,dataset,date,hourStart,hourEnd,sourceId,officialLayer,extent,radianceYear,mode,fieldRange,planningLayers]);
 const verifyQuery=new URLSearchParams({date,from:String(hourStart),to:String(hourEnd),range:fieldRange});
 if(dataset)verifyQuery.set('campaign',dataset);
 if(skySite){verifyQuery.set('lat',String(skySite.latitude));verifyQuery.set('lon',String(skySite.longitude));}
 const metricInfo=METRICS[metric as keyof typeof METRICS];
 return <div className="atlas">
 <header className="atlas-head"><a className="atlas-brand" href="/"><img src="/favicon.svg" width="39" height="36" alt=""/><b>Star <em>Gaze</em></b><small>Data Lab</small></a>
 <nav className="atlas-nav" aria-label="Main navigation"><a className="atlas-city" href="/city">City map</a>{nav.map(([key,title])=><button key={key} aria-current={view===key?'page':undefined} onClick={()=>setSection(key)}>{title}</button>)}</nav>
 <div className="atlas-account">{signedIn&&<><a href="/contributions">My contributions</a><a href="/account">Account</a></>}{signedIn?<button className="primary" onClick={()=>setUpload(true)}><Upload size={15}/>Upload data</button>:<a className="primary" href="/account">Sign in to upload</a>}</div></header>
 <main className="atlas-main"><div className="atlas-title"><h1>{nav.find(([key])=>key===view)?.[1]}</h1><span className="verification-entry">{hasMap&&files.some(f=>f.id===dataset&&f.source_type==='field_sensor')&&<a href={'/inspection?'+verifyQuery}>Inspection report</a>}{hasMap&&<a href={'/verify?'+verifyQuery}>{isPlan?'Review checkpoint return visits':'Verify a block'}</a>}<a href="/field-guide">Field guide</a></span></div>
 {error&&<p role="alert" className="message error">{error}</p>}{notice&&<p role="status" className="message success">{notice}</p>}
 {hasMap&&<>
 <div className="phone-map-tools"><button type="button" aria-expanded={mobileFilters} aria-controls="survey-filters" onClick={()=>setMobileFilters(!mobileFilters)}>Survey filters</button>{!isPlan&&<button type="button" onClick={()=>{layerHeading.current?.focus({preventScroll:true});layerHeading.current?.scrollIntoView({block:'start'});}}><Layers3 size={15}/>Map layers</button>}</div>
 <div id="survey-filters" className={'atlas-filters'+(mobileFilters?' phone-open':'')}>
  <label>Campaign<select aria-label="Campaign" value={dataset} onChange={e=>{clearPoint();setDataset(e.target.value);}}><option value="">All available campaigns</option>{files.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
  <label>Field date<input aria-label="Field date" type="date" value={date} onChange={e=>{clearPoint();setDate(e.target.value);}}/></label>
  <label>From · UTC+08<select value={hourStart} onChange={e=>{clearPoint();setHourStart(+e.target.value);}}>{Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label>
  <label>Until · UTC+08<select value={hourEnd} onChange={e=>{clearPoint();setHourEnd(+e.target.value);}}>{Array.from({length:24},(_,i)=>i+1).map(h=><option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}</select></label>
  <label>Measurement<select value={metric} onChange={e=>{clearPoint();setMetric(e.target.value);}}>{Object.entries(METRICS).map(([k,x])=><option key={k} value={k}>{x.label}</option>)}</select></label>
 </div>
<div className="map-layout"><section className="map-card"><div className="map-toolbar"><div className="segmented">{[['estimated',metric==='lux'?'Lighting gradient':'Estimated surface'],['measured','Raw readings']].map(([x,t])=><button key={x} className={mode===x?'chosen':''} aria-pressed={mode===x} onClick={()=>{clearPoint();setMode(x);}}>{t}</button>)}</div><div className="atlas-places"><button onClick={()=>frameAtlas('world')}>World</button><button onClick={()=>frameAtlas('shenzhen')}>Shenzhen</button><button disabled={!fieldFocus} onClick={focusField}>Street detail</button><button className="text-button fit" onClick={()=>{setExtent('survey');const points=isPlan?(report?.next.candidates??[]):(ambientMode&&field?.sites.length?field.sites:rows);if(points.length&&mapRef.current)mapRef.current.fitBounds(window.L.latLngBounds(points.map((r:any)=>[r.latitude,r.longitude])).pad(.15),{maxZoom:17});}}><Search size={14}/>{isPlan?'Fit survey sites':'Fit observations'}</button></div></div><div className="map-stage"><div className="map" ref={mapDiv}/>{skyTileError&&<div className="map-alert">Lighting tiles could not load.</div>}<div className="map-tag"><i/>{ambientMode?(nearbyField?'FIELD ILLUMINANCE':annualView?'SATELLITE RADIANCE':'LIGHTING MAP'):mode==='measured'?'STAR GAZE FIELD READINGS':'STAR GAZE FIELD ESTIMATES'}<span>{isPlan?'Purple numbers mark suggested visits':ambientMode?(nearbyField?'Click the gradient for lux and support':field?.sites.length?'Fit observations for the ground survey':'No field coverage in this slice'):mode==='estimated'?'30 m display grid':'Click a point to inspect'}</span></div>{nearbyField?<FieldLegend/>:showsSky||annualView?<SkyglowLegend year={annualView?radianceYear:undefined}/>:<div className="map-legend"><strong>{metricInfo.label}</strong><div className="legend-gradient"/><div className="legend-labels">{(metric==='lux'?['0.1','1','10','100','1,000 lx']:metric==='temperature'?['20','25','30','35','40 °C']:metric==='radiance'?['0','1','10','100+']:['0','25','50','75','100%']).map(x=><span key={x}>{x}</span>)}</div></div>}</div>{satelliteInfo&&<div className="context-note"><strong>Numeric {satelliteInfo.phase} surface temperature · {satelliteInfo.period.start} – {satelliteInfo.period.end}</strong><p>{satelliteInfo.summary.accepted} / {satelliteInfo.summary.total} cells pass strict QA; {satelliteInfo.summary.review} require review; {satelliteInfo.summary.missing} have no retrieval. {satelliteInfo.status.replaceAll('_',' ')}. Click a satellite cell for its clear-sky dates.</p><p>{satelliteInfo.note}</p><button className="secondary" onClick={()=>{const bounds=officialRef.current?.getBounds?.();if(bounds?.isValid())mapRef.current?.fitBounds(bounds.pad(.15));}}>Fit accepted satellite cells</button><p>Cell colors: 20 °C green · 25 °C light green · 30 °C yellow · 35 °C orange · 40 °C red.</p></div>}{officialLayer&&(MAP_LAYERS as any)[officialLayer]?.layer&&<div className="satellite-legend"><strong>{(MAP_LAYERS as any)[officialLayer].label} · official visualization</strong><img alt="NASA official layer color legend" src={officialLayer==='himawari'?'https://gibs.earthdata.nasa.gov/legends/Clean_Longwave_Infrared_Window_Band_H.svg':officialLayer==='heat_island_2013'?'https://gibs.earthdata.nasa.gov/legends/UHI_Urban-Rural_Summer_Night_Min_Land_Surface_Temp_Difference_2013_H.svg':officialLayer==='night_lights'?'https://gibs.earthdata.nasa.gov/legends/VIIRS_DayNightBand_At_Sensor_Radiance_H.svg':'https://gibs.earthdata.nasa.gov/legends/MODIS_Land_Surface_Temp_H.svg'}/></div>}<div className="map-footer"><span><i/>{rows.filter((r:any)=>r[metric]!=null).length} mapped readings · UTC+08:00</span><span>Basemap © OpenStreetMap</span></div>{mapError&&<p role="status" className="basemap-notice">{mapError}</p>}<div className="map-data">{ambientMode&&<a download href={'/api/lab?'+new URLSearchParams({...Object.fromEntries(Object.entries(filters).map(([k,v])=>[k,String(v)])),action:'field-grid'})}>Download field gradient (GeoJSON)</a>}<a download href="/downloads/StarGaze-lighting-data.zip">Download lighting datasets (ZIP)</a><a href="/official-data?source=world-skyglow">Global and Shenzhen map datasets</a><a href="/official-data?source=darkmap">VIIRS and DarkMap sources</a><a download href={'/api/lab?'+new URLSearchParams({action:'lighting-map',...Object.fromEntries(Object.entries(filters).map(([key,value])=>[key,String(value)]))})}>Download combined lighting data (GeoJSON)</a></div><DarkMapViewer/></section>
 <aside className="inspector atlas-inspector">
 {isPlan?<SiteList report={report} selected={target} onFocus={focus}/>:<>
 <div className="layer-panel-title"><h2 ref={layerHeading} tabIndex={-1}>Map layers</h2><button className="phone-map-return" onClick={()=>{mapDiv.current?.focus({preventScroll:true});mapDiv.current?.scrollIntoView({block:'center'});}}>View map ↑</button></div>{ambientMode&&<label className="range-control">Field coverage<select aria-label="Field coverage" value={fieldRange} onChange={e=>{clearPoint();setFieldRange(e.target.value);}}><option value="area">Outdoor area · streets and blocks</option><option value="street">Street survey only</option></select></label>}<label className="check-field"><input type="checkbox" checked={showSites} onChange={e=>setShowSites(e.target.checked)}/>Suggested survey sites</label><label className="check-field"><input type="checkbox" checked={showChanges} onChange={e=>setShowChanges(e.target.checked)}/>Candidate lighting changes</label>
 {showChanges&&report&&!report.changes.candidates.length&&<p className="field-help">{report.changes.status==='insufficient_data'?'More repeat visits are needed for a comparison.':'No shifts passed the change thresholds.'}</p>}
 <label className="check-field"><input type="checkbox" checked={flagged} onChange={e=>{clearPoint();setFlagged(e.target.checked);}}/>Show flagged readings</label><PlanningContext layers={planningLayers} onLayers={setPlanningLayers} map={mapReady?mapRef.current:null} date={date} point={skySite}/><div className="official-controls"><label>Official context overlay<select aria-label="Official context overlay" value={officialLayer} onChange={e=>selectOverlay(e.target.value)}><option value="">Ground measurements only</option>{Object.entries(MAP_LAYERS).map(([key,x]:any)=><option value={key} key={key}>{x.label}</option>)}</select></label>{officialLayer&&<>{!(MAP_LAYERS as any)[officialLayer].static&&<label>Satellite reference date<input aria-label="Satellite reference date" type="date" value={officialDate} disabled={(MAP_LAYERS as any)[officialLayer]?.static} onChange={e=>setOfficialDate(e.target.value)}/></label>}<span>{(MAP_LAYERS as any)[officialLayer].note} · {(MAP_LAYERS as any)[officialLayer].static?(annualView?radianceYear:((MAP_LAYERS as any)[officialLayer].period||'2013 historical reference')):officialDate}</span></>}{officialLayer==='himawari'&&<label>UTC hour<select value={officialHour} onChange={e=>setOfficialHour(Number(e.target.value))}>{Array.from({length:24},(_,h)=><option key={h} value={h}>{String(h).padStart(2,'0')}:00 UTC</option>)}</select></label>}{annualView&&<label>VIIRS year<select value={radianceYear} onChange={e=>setRadianceYear(Number(e.target.value))}>{Array.from({length:14},(_,i)=>2025-i).map(y=><option key={y}>{y}</option>)}</select></label>}<a className="text-button" href="/official-data?source=sz-light-atlas">Shenzhen–Wuhan light pollution atlas ↗</a></div>{layerError&&<p className="message error" role="alert">{layerError}</p>}
 {!ambientMode&&(showsSky||annualView)&&<div className="field-key"><strong>Field readings · {metricInfo.unit}</strong><div className="legend-gradient"/><small>{metric==='lux'?'0.1 · 1 · 10 · 100 · 1,000 lx':metricInfo.label}</small></div>}
 {nearbyField&&(showsSky||annualView)&&<div className="background-key"><SkyglowLegend year={annualView?radianceYear:undefined}/><small>Background beyond the field survey</small></div>}<p className="field-help">{tips[metric]}</p></>}
 {target?.reason&&<div className="point-card"><strong>Survey site {target.rank} · {target.reason}</strong><p>{target.latitude.toFixed(5)}, {target.longitude.toFixed(5)} · {target.nearest_m==null?'No ground reading in this window':fmt(target.nearest_m,0)+' m to nearest ground reading'}</p></div>}
 {target?.delta!=null&&<div className="point-card"><strong>Candidate lighting change</strong><p>{fmt(target.before)} → {fmt(target.after)} lx · {target.samplesA} / {target.samplesB} acquisition minutes</p></div>}
 {selected?<div className="inspection"><div className="eyebrow">MEASURED OBSERVATION</div><div className="reading-number">{fmt(selected[metric],3)}<small>{metricInfo.unit}</small></div><p className="field-help">{time(selected.timestamp)} · UTC+08</p><dl className="reading-details"><div><dt>Latitude</dt><dd>{selected.latitude.toFixed(6)}</dd></div><div><dt>Longitude</dt><dd>{selected.longitude.toFixed(6)}</dd></div><div><dt>Device</dt><dd>{selected.device_id}</dd></div></dl>{selected.spectrum.some((x:any)=>x!=null)&&<Spectrum values={selected.spectrum}/>}<div className="flag-list">{selected.ambient_status==='possible_transient'&&<span>Possible transient · excluded from ambient lux</span>}{selected.flags.map((f:string)=><span key={f}>{f.replaceAll('_',' ')}</span>)}</div></div>:estimate?<div className="inspection"><div className="eyebrow">LOCATION ESTIMATE</div>{estimate.loading?<p>Calculating…</p>:estimate.supported?<><div className="reading-number">{fmt(estimate.value,3)}<small>{metricInfo.unit}</small></div><p className="field-help">{estimate.support_class==='perimeter'?'Outdoor perimeter estimate · ':estimate.support_class==='frontage'?'Outdoor frontage estimate · ':''}{estimate.sites} sampling cells · nearest {fmt(estimate.nearest_m,0)} m</p><p className="small-warning">Neighbor spread ±{fmt(estimate.spread)}. This is not a confidence interval.</p></>:<p className="field-help">{estimate.reason}</p>}</div>:!isPlan&&!target&&<div className="inspect-empty"><Map size={25}/><strong>Inspect this location</strong><p>Click the map for the field estimate and satellite value. Switch to Raw readings to inspect a sensor record.</p></div>}
 {skyRead?.atmosphere&&<section className="sky-value"><strong>Regional atmosphere at the selected hour</strong><p>{skyRead.atmosphere.cloud_cover_pct??'—'}% cloud cover · {fmt(skyRead.atmosphere.visibility_m==null?null:skyRead.atmosphere.visibility_m/1000,2)} km visibility · {skyRead.atmosphere.aerosol_optical_depth_550nm??'—'} aerosol optical depth</p><small>ECMWF and CAMS archived forecasts · {skyRead.atmosphere.valid_hour_utc.slice(0,16).replace('T',' ')} UTC · Shenzhen reference {fmt(skyRead.atmosphere.reference_distance_m/1000,1)} km away</small></section>}
 {skyRead?.annual_radiance&&(showsSky||annualView)&&<RadianceHistory values={skyRead.annual_radiance} grid={skyRead.annual_grid}/>}
 {skySite&&(showsSky||annualView)&&<a className="text-button" href={'https://lightpollutionmap.app/?'+new URLSearchParams({lat:String(skySite.latitude),lng:String(skySite.longitude),zoom:'11'})} target="_blank" rel="noreferrer">Compare this location in DarkMap ↗</a>}
 {annualView&&skyRead&&<section className="sky-value"><strong>Annual VIIRS at this location · {radianceYear}</strong><p>{skyRead.annual_radiance?.[radianceYear]!=null?fmt(skyRead.annual_radiance[radianceYear],3)+' nW/cm²/sr · '+(skyRead.annual_grid==='shenzhen'?'15-arcsecond Shenzhen cell':'0.5° world overview'):'No annual value at this location.'}</p></section>}
 {showsSky&&skyRead&&<section className="sky-value"><strong>Historical skyglow at this location</strong>
 {skyRead.error?<p>Lookup unavailable.</p>:skyRead.sample?<><p>{fmt(skyRead.sample.millilux,3)} mlx · {fmt(skyRead.sample.lux,6)} lx</p><p>Modeled zenith brightness · {fmt(skyRead.sample.modeled_total_zenith_mag_arcsec2,2)} mag/arcsec²</p><small>{skyRead.sample.grid==='shenzhen'?'30-arcsecond regional cell':'0.1° world overview cell'} · 2014 inputs</small></>:<p>No atlas value at this location.</p>}</section>}
 </aside></div>
 {calcError&&overrides.scope===scope&&<button className="secondary" onClick={()=>{setOverrides({});setDates({});setBounds('');}}>Restore default survey area and dates</button>}
 {automaticValue&&<UploadReport value={automaticValue} visible={placePins} setVisible={setPlacePins} onLocate={(p:any)=>{setPlacePins(true);mapRef.current?.setView([p.latitude,p.longitude],18);mapDiv.current?.scrollIntoView({block:'center'});}} query={{campaign:dataset,date,from:String(hourStart),to:String(hourEnd),range:fieldRange}}/>}
 {placeError&&<p role="alert">{placeError}</p>}
 {metric==='lux'&&<FieldReport key={currentKey+revision} field={field} rows={rows}/>}
 <SurveySummary report={report} error={calcError} onLibrary={()=>library('official')}/>
 {isPlan?<AnalysisTools report={report} bounds={bounds} setBounds={setBounds} dates={dates} setDates={setDates} onRun={(input:any)=>{const query=Object.fromEntries(Object.entries(input).filter(([,v])=>!!v));setOverrides({scope,query});}} onFocus={focus} save={saveModel} signedIn={signedIn} saved={runs} onSaved={downloadSaved} legacyModel={legacyModel}/>:<div className="map-links"><button className="text-button" onClick={()=>setSection('insights')}>Explore recommendations →</button><button className="text-button" onClick={()=>library('readings')}>Search all readings →</button></div>}
 </>}
 {view==='datasets'&&<>
 <div className="library-tabs" aria-label="Library collections">{[['campaigns','Campaigns'],['readings','Readings'],['official','Government sources']].map(([key,title])=><button key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>{title}</button>)}</div>
 {tab==='campaigns'?<CampaignTable files={files} onMap={showFile} onAnalysis={analyzeCampaign}/>:tab==='readings'?<ReadingTable files={files} onPoint={onPoint}/>:<GovernmentPanel date={date} expanded={sourceId} setExpanded={setSourceId} onLayer={(key,d)=>{selectOverlay(key);if(key==='annual_viirs'){setRadianceYear(Number(d));setExtent('shenzhen');}else if(d&&key!=='himawari')setOfficialDate(d);clearPoint();setView('map');}}/>}
 </>}
 <footer className="atlas-footer"><span>{health?'Database connected':'Connecting to database'}{updated?' · '+updated.toLocaleTimeString():''}</span><button className="text-button" aria-label="Refresh data" onClick={refresh}><RefreshCw size={13}/>Refresh</button></footer></main>
 {upload&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setUpload(false);}}><section className="upload-modal" role="dialog" aria-modal="true" aria-labelledby="upload-title"><div className="modal-heading"><div><div className="eyebrow">CONTRIBUTE OBSERVATIONS</div><h2 id="upload-title">Add a dataset</h2></div><button className="icon-button" aria-label="Close upload" onClick={()=>setUpload(false)}><X size={20}/></button></div><form onSubmit={submit}><label className="dropzone"><Upload size={28}/><strong>{name||'Choose a CSV file'}</strong><span>Up to 1.5 MB / 5,000 rows. Original rows are preserved.</span><input type="file" accept=".csv,text/csv" required onChange={async e=>{const f=e.target.files?.[0];if(f){setName(f.name);setCsv(await f.text());}}}/></label><div className="form-grid"><label className="field-label">DEVICE / SOURCE ID<input value={device} onChange={e=>setDevice(e.target.value)} required/></label><label className="field-label">SOURCE TYPE<select value={sourceType} onChange={e=>setSourceType(e.target.value)}><option value="field_sensor">Field sensor</option><option value="public_reference">Public reference</option></select></label><label className="field-label">TIMESTAMP UTC OFFSET<select value={offset} onChange={e=>setOffset(+e.target.value)}>{Array.from({length:27},(_,i)=>i-12).map(x=><option key={x} value={x}>UTC{x>=0?'+':''}{x}</option>)}</select></label><label className="field-label">CALIBRATION REFERENCE<input placeholder="Optional · report ID" value={calibration} onChange={e=>setCalibration(e.target.value)}/></label></div><p className="field-help">This upload stays in your private workspace. Open My contributions to request publication after checking your file. A calibration reference records provenance; it does not automatically calibrate sensor values. Explicit timestamp offsets are respected.</p>{error&&<div className="message error" role="alert">{error}</div>}<div className="modal-actions"><button type="button" className="secondary" onClick={()=>setUpload(false)} disabled={!!busy}>Cancel</button><button type="submit" className="primary" disabled={!csv||!!busy}>{busy==='upload'?'Storing dataset…':'Import to database'}<ChevronRight size={15}/></button></div></form></section></div>}
 </div>;
}
function Spectrum({values}:{values:any[]}){const max=Math.max(...values.filter(x=>x!=null),1),colors=['#6950ab','#4b70c3','#4c9bc5','#61ad82','#a6bc4e','#d5ac4a','#d47a50','#b85c57'];return <div className="spectrum"><div className="eyebrow">VISIBLE CHANNEL COUNTS</div><div className="spectrum-bars">{values.map((x,i)=><div key={i}><span title={String(x)} style={{height:Math.max(2,(x??0)/max*58),background:colors[i]}}/><small>{[415,445,480,515,555,590,630,680][i]}</small></div>)}</div><p>Raw channel values · uncalibrated</p></div>;}
