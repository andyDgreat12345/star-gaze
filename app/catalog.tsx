import {useEffect,useState} from 'react';
import {ArrowDownToLine,Search} from 'lucide-react';

const fmt=(v:any,d=1)=>v==null?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:d});
const names=(f:any)=>[f.name,f.device_id,f.source_type,f.notes,f.owner_id==='stargaze-reference'?'published reference':'private upload'].join(' ').toLowerCase();
export function CampaignTable({files,onMap,onAnalysis}:any) {
 const [query,setQuery]=useState('');
 const found=files.filter((f:any)=>query.toLowerCase().trim().split(/\s+/).every(word=>names(f).includes(word)));
 return <section className="catalog-panel">
  <div className="catalog-tools"><label className="searchbox"><Search size={16}/><input aria-label="Search campaigns" type="search" placeholder="Search campaigns or devices" value={query} onChange={e=>setQuery(e.target.value)}/></label><span>{found.length} campaigns</span></div>
  <div className="table-scroll"><table className="catalog-table"><thead><tr><th>Campaign</th><th>Access</th><th>Source rows</th><th>Geotagged</th><th>Review flags</th><th>Actions</th></tr></thead>
  <tbody>{found.map((f:any)=><tr key={f.id}><td><strong>{f.name}</strong><small>{f.device_id} · UTC{f.utc_offset>=0?'+':''}{f.utc_offset}</small></td>
  <td>{f.owner_id==='stargaze-reference'?'Published reference':'Private upload'}</td><td>{fmt(f.row_count,0)}</td><td>{fmt(f.mapped_count,0)}</td><td>{fmt(f.flagged_count,0)}</td>
  <td><div className="row-actions"><button onClick={()=>onMap(f.id)}>View map</button><button onClick={()=>onAnalysis(f.id)}>Recommendations</button><a href={'/api/lab?action=raw&id='+f.id} aria-label={'Download '+f.name}><ArrowDownToLine size={15}/></a>{f.owner_id!=='stargaze-reference'&&<a href={'/contributions#d-'+f.id}>Publication</a>}</div></td></tr>)}</tbody></table></div>
  {!found.length&&<p className="empty-cell">No campaigns match this search.</p>}
 </section>;
}

export function ReadingTable({files,onPoint}:any) {
 const [q,setQ]=useState(''),[quality,setQuality]=useState('all'),[dataset,setDataset]=useState(''),[page,setPage]=useState(1),[data,setData]=useState<any>(null),[error,setError]=useState('');
 const revision=files.map((f:any)=>f.id).join(',');
 useEffect(()=>{
  const controller=new AbortController();
  setData(null);setError('');
  const timer=setTimeout(async()=>{
   try{
    const result=await fetch('/api/lab?'+new URLSearchParams({action:'records',q,quality,dataset,page:String(page)}),{signal:controller.signal});
    const json=await result.json();if(!result.ok)throw Error(json.error||'Could not read observations.');
    if(!controller.signal.aborted)setData(json);
   }catch(e:any){if(!controller.signal.aborted)setError(e.message);}
  },150);
  return()=>{clearTimeout(timer);controller.abort();};
 },[q,quality,dataset,page,revision]);
 return <section className="catalog-panel">
  <div className="catalog-tools">
  <label className="searchbox"><Search size={16}/><input type="search" aria-label="Search readings" placeholder="Search device, date, coordinates or flag" value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/></label>
  <select aria-label="Filter readings by campaign" value={dataset} onChange={e=>{setDataset(e.target.value);setPage(1);}}><option value="">All campaigns</option>{files.map((f:any)=><option key={f.id} value={f.id}>{f.name}</option>)}</select>
  <select aria-label="Filter readings by quality" value={quality} onChange={e=>{setQuality(e.target.value);setPage(1);}}>{[['all','All readings'],['usable','Usable'],['excluded','Excluded from estimates'],['unmapped','Missing location or time']].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></div>
  {error?<p role="alert">{error}</p>:!data?<p className="empty-cell" role="status">Searching readings…</p>:<>
  <div className="table-scroll"><table className="catalog-table"><thead><tr><th>Local time · UTC+08</th><th>Location</th><th>Lux</th><th>Device °C</th><th>RH %</th><th>Quality</th></tr></thead>
  <tbody>{data.records.map((r:any)=><tr key={r.id}><td>{r.timestamp?new Date(Date.parse(r.timestamp)+8*3600000).toISOString().slice(0,19).replace('T',' '):'Missing time'}<small>{r.device_id}</small></td><td>{r.mapped?<button className="text-button" onClick={()=>onPoint(r)}>{r.latitude.toFixed(5)}, {r.longitude.toFixed(5)}</button>:'Unavailable'}</td><td>{fmt(r.lux,3)}</td><td>{fmt(r.temperature)}</td><td>{fmt(r.humidity)}</td><td><details><summary>{r.usable?'Usable':'Excluded'}</summary><small>{r.flags.map((f:string)=>f.replaceAll('_',' ')).join(' · ')||'No flags'}</small></details></td></tr>)}</tbody></table></div>
  {!data.total&&<p className="empty-cell">No readings match these filters.</p>}
  <div className="paging"><span>{fmt(data.total,0)} matching readings</span><button className="secondary" disabled={data.page<=1} onClick={()=>setPage(data.page-1)}>Previous</button><span>{data.page} / {data.pages}</span><button className="secondary" disabled={data.page>=data.pages} onClick={()=>setPage(data.page+1)}>Next</button></div></>}
 </section>;
}
