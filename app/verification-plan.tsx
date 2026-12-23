import {useEffect,useRef,useState} from 'react';
import {VerificationMap} from './verification-map';
import {params,seed,kinds,request,blindSheet,planFile,readPlan,readFile,download} from './verification-common';
const fallback={latitude:22.60156,longitude:114.00949};
function initialCenter(){
 if(!params.has('lat')||!params.has('lon'))return null;
 const latitude=Number(params.get('lat')),longitude=Number(params.get('lon'));
 return Number.isFinite(latitude)&&Math.abs(latitude)<=85&&Number.isFinite(longitude)&&Math.abs(longitude)<=180?{latitude,longitude}:null;
}
export function VerificationPlan({signedIn,save,cancel}:any){
 const restored=useRef<any>(null);
 if(restored.current===null){try{restored.current=JSON.parse(sessionStorage.getItem('block-signin-draft')||'{}');}catch{restored.current={};}}
 const draft=restored.current;
 const [files,setFiles]=useState<any[]>([]),[dataset,setDataset]=useState(draft.dataset||params.get('campaign')||seed),[date,setDate]=useState(draft.date||params.get('date')||''),[start,setStart]=useState(draft.start??+(params.get('from')||0)),[end,setEnd]=useState(draft.end??+(params.get('to')||24));
 const [route,setRoute]=useState<any[]>([]),[center,setCenter]=useState(draft.center||initialCenter()||fallback),[radius,setRadius]=useState(draft.radius||250),[range,setRange]=useState(draft.range||(params.get('range')==='street'?'street':'area'));
 const [name,setName]=useState(draft.name||''),[tol,setTol]=useState(draft.tol||'2'),[height,setHeight]=useState(draft.height||''),[mount,setMount]=useState(draft.mount||''),[points,setPoints]=useState<any[]>(draft.points||[]);
 const [tool,setTool]=useState('checkpoint'),[kind,setKind]=useState(kinds[0]),[label,setLabel]=useState(''),[selected,setSelected]=useState(''),[err,setErr]=useState(''),[busy,setBusy]=useState(false);
 const [lat,setLat]=useState(''),[lon,setLon]=useState(''),[loadingPlan,setLoadingPlan]=useState(false),centerChosen=useRef(!!draft.center||!!initialCenter()),serial=useRef(draft.serial||1),initial=useRef(true),pending=useRef({key:'',inputs:''});
 useEffect(()=>{let active=true;request('/api/lab?action=datasets').then(d=>{if(active)setFiles(d.datasets.filter((f:any)=>f.source_type==='field_sensor'));}).catch(e=>{if(active)setErr(e.message);});return()=>{active=false;};},[]);
 useEffect(()=>{
  let active=true;setRoute([]);
  request('/api/lab?'+new URLSearchParams({action:'survey-track',dataset})).then(d=>{
   if(!active)return;
   const readings=d.observations;
   if(!readings.length){setErr('This campaign has no usable lux readings.');return;}
   setErr('');
   const localDate=new Date(Date.parse(readings[readings.length-1].timestamp)+8*3600000).toISOString().slice(0,10);
   if(!initial.current||(!params.get('date')&&!draft.date))setDate(localDate);
   if(!centerChosen.current)setCenter(dataset===seed?fallback:readings[Math.floor(readings.length/2)]);
   initial.current=false;setRoute(readings);
  }).catch(e=>{if(active)setErr(e.message);});return()=>{active=false;};
 },[dataset]);
 const [suggestions,setSuggestions]=useState<any[]>([]),[lookup,setLookup]=useState(''),autoAdd=useRef(params.get('autofill')==='1'&&!draft.points?.length);
 const addPlaces=(items:any[])=>{setPoints(old=>{
  const ids=new Set(old.map(p=>p.id));return [...old,...items.filter(p=>!ids.has(p.id)).map(({id,kind,label,latitude,longitude})=>({id,kind,label:label.slice(0,80),latitude,longitude}))].slice(0,40);
 });};
 useEffect(()=>{
  setSuggestions([]);setLookup('');if(!date||radius<50||radius>1000)return;
  const abort=new AbortController();
  const q=new URLSearchParams({action:'survey-report',dataset,date,hourStart:String(start),hourEnd:String(end),range,lat:String(center.latitude),lon:String(center.longitude),radius:String(radius)});
  const timer=setTimeout(()=>fetch('/api/lab?'+q,{signal:abort.signal}).then(async r=>{if(!r.ok)throw Error();return r.json();})
   .then(d=>{if(abort.signal.aborted)return;const candidates=d.places?.candidates||[];setSuggestions(candidates);setLookup(candidates.length?'':'No nearby tagged sites in this block and time window.');
    if(autoAdd.current&&candidates.length){autoAdd.current=false;addPlaces(candidates);if(!name)setName('Outdoor checkpoint survey');}})
   .catch(()=>{if(!abort.signal.aborted)setLookup('Mapped checkpoint lookup unavailable.');}),200);
  return()=>{clearTimeout(timer);abort.abort();};
 },[dataset,date,start,end,range,center.latitude,center.longitude,radius]);
 const add=(p:any)=>{
  if(!Number.isFinite(p.latitude)||!Number.isFinite(p.longitude)||Math.abs(p.latitude)>85||Math.abs(p.longitude)>180){setErr('Enter valid WGS84 coordinates.');return;}
  setErr('');if(tool==='center'){centerChosen.current=true;setCenter(p);setTool('checkpoint');return;}
  centerChosen.current=true;let id='P'+serial.current++;while(points.some(p=>p.id===id))id='P'+serial.current++;setPoints(old=>[...old,{id,label:label.trim()||kind+' '+id,kind,...p}]);setSelected(id);setLabel('');
 };
 async function loadPlan(file?:File){
  if(!file)return;setLoadingPlan(true);
  try{const p=readPlan(await readFile(file));centerChosen.current=true;setPoints(p.checkpoints);setCenter(p.center);setRadius(p.radius_m);setName(p.name);setTol(String(p.tolerance_lx));setSelected('');setErr('');}
  catch(e:any){setErr(e.message);}finally{setLoadingPlan(false);}
 }
 const scoped=route.filter(r=>{const local=new Date(Date.parse(r.timestamp)+8*3600000),h=local.getUTCHours();return local.toISOString().slice(0,10)===date&&(start<=end?h>=start&&h<end:h>=start||h<end);});
 async function freeze(){
  setBusy(true);setErr('');
  const plan={dataset,name,date,hourStart:start,hourEnd:end,center:{latitude:center.latitude,longitude:center.longitude},range,radius_m:radius,tolerance_lx:tol,mount_height_m:height,mount_record:mount,checkpoints:points};
  if(pending.current.inputs!==JSON.stringify(plan))pending.current={inputs:JSON.stringify(plan),key:crypto.randomUUID()};
  try{const d=await request('/api/blocks',{action:'freeze',request_key:pending.current.key,plan});sessionStorage.removeItem('block-signin-draft');save(d);}catch(e:any){setErr(e.message);}finally{setBusy(false);}
 }
 return <section className="verify-section"><div className="verify-heading"><h2>Plan a block check</h2><button onClick={()=>{sessionStorage.removeItem('block-signin-draft');cancel();}}>Close plan</button></div>
 <p>Choose a survey and preselect outdoor checkpoints before entering any reference values. Map dots show usable drive readings.</p>
 <label>Open a saved checkpoint plan<input type="file" accept=".json" disabled={loadingPlan} onChange={e=>loadPlan(e.target.files?.[0])}/></label>
 <fieldset className="verify-controlset" disabled={loadingPlan}><div className="verify-inputs">
 <label>Block name<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. North entrance and plaza"/></label>
 <label>Field campaign<select value={dataset} onChange={e=>setDataset(e.target.value)}>{files.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
 <label>Survey date · UTC+08<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
 <label>Start hour · UTC+08<input type="number" min="0" max="23" value={start} onChange={e=>setStart(+e.target.value)}/></label>
 <label>End hour · UTC+08<input type="number" min="0" max="24" value={end} onChange={e=>setEnd(+e.target.value)}/></label>
 <label>Block radius (m)<input type="number" min="50" max="1000" value={radius} onChange={e=>setRadius(+e.target.value)}/></label>
 <label>Prediction coverage<select value={range} onChange={e=>setRange(e.target.value)}><option value="area">Outdoor area</option><option value="street">Street survey only</option></select></label>
 <label>Return-visit threshold (lx)<input type="number" min=".01" step="any" value={tol} onChange={e=>setTol(e.target.value)}/></label>
 <label>Drive sensor height (m)<input type="number" min=".05" max="10" step="any" value={height} onChange={e=>setHeight(e.target.value)}/></label>
 <label>Level, upward mount record<input value={mount} onChange={e=>setMount(e.target.value)} placeholder="Mount position and how level was checked"/></label></div>
 <div className="verify-tools"><label>Map click<select value={tool} onChange={e=>setTool(e.target.value)}><option value="checkpoint">Place checkpoint</option><option value="center">Set block center</option></select></label>
 <label>Outdoor setting<select value={kind} onChange={e=>setKind(e.target.value)}>{kinds.map(k=><option key={k}>{k}</option>)}</select></label>
 <label>Location label<input value={label} onChange={e=>setLabel(e.target.value)} placeholder="e.g. West walkway"/></label></div>
 <div className="verify-tools">{suggestions.length>0&&<button disabled={suggestions.every(p=>points.some(c=>c.id===p.id))} onClick={()=>addPlaces(suggestions)}>Add mapped checkpoints ({suggestions.length})</button>}{lookup&&<span>{lookup}</span>}</div>
 <VerificationMap center={center} radius={Math.max(50,Math.min(1000,radius))} route={scoped} checkpoints={points} selected={selected} onChoose={setSelected} onPlace={add}/>
 <details><summary>Enter coordinates manually</summary><div className="verify-tools"><label>Latitude<input value={lat} onChange={e=>setLat(e.target.value)}/></label><label>Longitude<input value={lon} onChange={e=>setLon(e.target.value)}/></label><button onClick={()=>add({latitude:lat.trim()?Number(lat):NaN,longitude:lon.trim()?Number(lon):NaN})}>Use coordinates</button></div></details>
 <ul className="verify-draft-points">{points.map(p=><li key={p.id}>{p.id} · {p.label} · {p.latitude.toFixed(5)}, {p.longitude.toFixed(5)} <button onClick={()=>setPoints(points.filter(c=>c.id!==p.id))}>Remove {p.id}</button></li>)}</ul>
 <p>{points.length} planned checkpoints · {scoped.length} usable readings in the selected window. The blind field sheet omits all predictions.</p>
 <div className="verify-tools"><button disabled={!points.length} onClick={()=>download('checkpoint-plan.json',JSON.stringify(planFile(name,center,radius,tol,points),null,2),'application/json')}>Save checkpoint plan</button><button disabled={!points.length} onClick={()=>blindSheet(points)}>Download blind field sheet</button>{signedIn?<button className="primary" disabled={busy||!points.length||!scoped.length} onClick={freeze}>Freeze predictions</button>:<a href="/account?next=block" onClick={()=>sessionStorage.setItem('block-signin-draft',JSON.stringify({dataset,date,start,end,center,radius,range,name,tol,height,mount,points,serial:serial.current}))}>Sign in to save a frozen study</a>}</div>
 </fieldset>{err&&<p className="message error" role="alert">{err}</p>}</section>;
}
