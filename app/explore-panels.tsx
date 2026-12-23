'use client';
import {Fragment,useEffect,useState} from 'react';
import {ArrowUpRight,Download,Search} from 'lucide-react';
import darkMapCatalog from '../public/lighting/darkmap-sources.json';
import {DarkMapSources} from './darkmap-panel';
import {AtlasDownloads} from './skyglow-info';
import {SOURCES,MAP_LAYERS,LIGHTING} from '../lib/government.mjs';
const n=(x:any,d=1)=>x==null?'—':Number(x).toLocaleString(undefined,{maximumFractionDigits:d});
async function read(action:string,query:any={}){const r=await fetch('/api/lab?'+new URLSearchParams({action,...query}));const v:any=await r.json();if(!r.ok)throw Error(v.error||'Request failed.');return v;}
function download(name:string,data:any){const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();URL.revokeObjectURL(u);}
const layersFor:Record<string,string[]>={darkmap:['himawari'],modis:['surface_day','surface_night'],modis_numeric:['numeric_surface_day','numeric_surface_night'],viirs:['night_lights'],uhi2013:['heat_island_2013']};
type LightingId = keyof typeof LIGHTING;
function LightingDetails({id,onLocate}:{id:LightingId,onLocate:()=>void}){
 const source=LIGHTING[id];
 return <div className="lighting-detail">
  <p>{source.publisher} · {source.published_on}</p>
  {'indicators' in source&&<>
   <p>{source.producers.join(' · ')}</p>
   <ul>{source.indicators.map(label=><li key={label}>{label}</li>)}</ul>
   <a className="text-button" href={source.method_url} target="_blank" rel="noreferrer">Local measurement standard (PDF) ↗</a>
   <a className="text-button" href={source.access_url} target="_blank" rel="noreferrer">Shenzhen Open Data requests ↗</a>
  </>}
  {'location' in source&&<>
   <table><caption>Clear, moonless night-sky brightness</caption><thead><tr><th>Year</th><th>mag/arcsec²</th></tr></thead>
    <tbody>{source.annual.map(row=><tr key={row.year}><td>{row.year}</td><td>{row.sky_mag_arcsec2}</td></tr>)}</tbody></table>
   <button className="secondary" onClick={onLocate}>Locate Xichong on map →</button>
   <a className="text-button" href={source.location.source_url} target="_blank" rel="noreferrer">Community location source ↗</a>
  </>}
  {'districts' in source&&<>
   <table><caption>Citywide lighting by year</caption><thead><tr><th>Year</th><th>Road lamps</th><th>Lit road (km)</th><th>Electricity (kWh)</th><th>Capacity (kW)</th></tr></thead>
    <tbody>{source.annual.slice().reverse().map(row=><tr key={row.year}><td>{row.year}</td><td>{n(row.road_lamps,0)}</td><td>{n(row.lit_road_km,2)}</td><td>{n(row.electricity_kwh,0)}</td><td>{n(row.installed_kw,0)}</td></tr>)}</tbody></table>
   <table><caption>Road lamps by district · {source.district_year}</caption><thead><tr><th>District</th><th>Road lamps</th></tr></thead>
    <tbody>{source.districts.map(row=><tr key={row.district}><td>{row.district} · {row.name_zh}</td><td>{n(row.road_lamps,0)}</td></tr>)}</tbody></table>
  </>}
  <p>{source.analysis_use}</p>
  {'annual' in source&&<a className="text-button" download={id+'.json'} href={'/api/lab?action=lighting&id='+id}>Download figures and source (JSON)</a>}
 </div>;
}
export function GovernmentPanel({date,onLayer,expanded,setExpanded}:{date:string,onLayer:(key:string,d:string)=>void,expanded:string,setExpanded:(id:string)=>void}){
 const [chosen,setChosen]=useState(date||'2026-08-15'),[data,setData]=useState<any>(null),[error,setError]=useState(''),[search,setSearch]=useState('');
 useEffect(()=>{
  let active=true;setData(null);setError('');
  if(!chosen)return;
  const load=()=>read('government',{date:chosen}).then(value=>{if(active){setData(value);setError('');}}).catch(e=>{if(active)setError(e.message);});
  load();const timer=setInterval(()=>{if(document.visibilityState==='visible')load();},900000);
  return()=>{active=false;clearInterval(timer);};
 },[chosen]);
 const statuses:Record<string,string|undefined>={power:data?.power.status,hko:data?.hko.status,sz:data?.shenzhen.status,'sz-report':'Published bulletin',modis_numeric:'Numeric subset',modis:'Map layer',viirs:'Map layer',uhi2013:'Historical layer'};
 const words=search.trim().toLowerCase().split(/\s+/);
 const sources=SOURCES.filter((s:any)=>{
  const source=LIGHTING[s.id as LightingId];
  const terms=[s.name,s.title_zh,s.publisher,s.resolution,s.units,s.cadence,s.note,s.id==='darkmap'&&darkMapCatalog.catalog.map(product=>product.name+' '+product.detail).join(' '),source?.keywords?.join(' '),source&&'Shenzhen government lighting',source&&'indicators' in source&&source.indicators.join(' ')].join(' ').toLowerCase();
  return words.every(word=>terms.includes(word));
 });
 return <section className="catalog-panel"><div className="catalog-tools"><label className="searchbox"><Search size={16}/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search government sources" placeholder="Search source or measurement"/></label><label>Reference date <input type="date" value={chosen} onChange={e=>setChosen(e.target.value)}/></label></div>
 {error&&<p role="alert">{error}</p>}
 <div className="table-scroll"><table className="catalog-table source-catalog"><thead><tr><th>Source</th><th>Resolution</th><th>Availability</th><th>Details</th></tr></thead><tbody>
 {sources.map((s:any)=><Fragment key={s.id}><tr><td><strong>{s.name}</strong><small>{s.cadence}</small></td><td>{s.resolution}</td><td>{(s.availability||statuses[s.id]||(error?'Unavailable':chosen?'Checking':'Choose a date')).replaceAll('_',' ')}</td><td><button className="text-button" aria-label={'Inspect '+s.name} aria-expanded={expanded===s.id} onClick={()=>setExpanded(expanded===s.id?'':s.id)}>{expanded===s.id?'Close':'Inspect'}</button></td></tr>
 {expanded===s.id&&<tr className="source-detail"><td colSpan={4}><p>{s.note}</p><a target="_blank" rel="noreferrer" className="text-button" href={s.url}>Official source <ArrowUpRight size={13}/></a>
 {Object.hasOwn(LIGHTING,s.id)&&<LightingDetails id={s.id} onLocate={()=>onLayer('xichong_sky',chosen)}/>}
 {s.id==='darkmap'&&<DarkMapSources onYear={year=>onLayer('annual_viirs',String(year))}/>}
 {s.id==='population'&&<div className="atlas-downloads"><a href="/?extent=field&context=population,heat">Open the layered field map →</a><a download href="/lighting/shenzhen-survey-population-2020.tif">Download population GeoTIFF</a><a download href="/lighting/shenzhen-survey-population-2020.json">Cell values and source request</a></div>}
 {s.id==='world-skyglow'&&<><button className="secondary" onClick={()=>onLayer('skyglow',chosen)}>Show skyglow gradient on map →</button><AtlasDownloads/></>}
 {layersFor[s.id]?.map(key=><button key={key} disabled={!chosen} className="secondary" onClick={()=>onLayer(key,chosen)}>{(MAP_LAYERS as any)[key].label} →</button>)}
 {s.id==='modis_numeric'&&chosen&&<SatellitePanel date={chosen} onLayer={onLayer}/>}
 {s.id==='sz'&&data&&<p>{data.shenzhen.message} · {data.shenzhen.source.station}</p>}
 {s.id==='sz-report'&&data&&<table><caption>Citywide heat-island intensity</caption><thead><tr><th>Period</th><th>2025</th><th>2024</th></tr></thead><tbody>{data.municipal_bulletin.periods.map((r:any)=><tr key={r.period}><td>{r.period}</td><td>{r.year_2025.toFixed(2)} °C</td><td>{r.year_2024.toFixed(2)} °C</td></tr>)}</tbody></table>}
 {s.id==='power'&&data&&<><p>{data.power.hourly.length} hourly records at the Shenzhen regional reference point.</p><div className="weather-table"><table><thead><tr><th>UTC</th><th>Air °C</th><th>RH %</th></tr></thead><tbody>{data.power.hourly.map((r:any)=><tr key={r.timestamp}><td>{r.timestamp.slice(0,16).replace('T',' ')}</td><td>{n(r.temperature)}</td><td>{n(r.humidity)}</td></tr>)}</tbody></table></div></>}
 {s.id==='hko'&&data&&<><p>Hong Kong stations · observed {data.hko.observed_at}</p><div className="weather-table"><table><thead><tr><th>Station</th><th>Air °C</th></tr></thead><tbody>{data.hko.stations.map((r:any)=><tr key={r.name}><td>{r.name}</td><td>{n(r.temperature)}</td></tr>)}</tbody></table></div></>}
 </td></tr>}</Fragment>)}</tbody></table></div>{!sources.length&&<p className="empty-cell">No sources match this search.</p>}
 </section>;
}

function SatellitePanel({date,onLayer}:{date:string,onLayer:(key:string,date:string)=>void}){
 const [data,setData]=useState<any>(null),[error,setError]=useState('');
 useEffect(()=>{let cancelled=false;setData(null);setError('');read('satellite',{date}).then(v=>{if(!cancelled)setData(v);}).catch(e=>{if(!cancelled)setError(e.message);});return()=>{cancelled=true;};},[date]);
 return <section className="white-panel"><h2>Numeric satellite surface temperature</h2><p>NASA / ORNL MOD11A2 Collection 6.1 · 1 km nominal · eight-day composites. These are numeric science pixels with quality flags.</p>{error&&<p className="message error" role="alert">{error}</p>}{!data&&!error&&<p role="status">Loading the matching LST and quality data…</p>}{data&&<><span className="status-tag">{data.status.replaceAll('_',' ')}</span><p>Selected date {date} falls in {data.period.start} – {data.period.end}. {data.message||'Source retrieved '+data.fetched_at+'.'}</p>{data.night&&<><div className="insight-grid">{['day','night'].map(phase=>{const f=data[phase];return <div key={phase}><h3>{phase==='day'?'Daytime':'Nighttime'} composite</h3><p><strong>{f.summary.accepted} / {f.summary.total}</strong> cells pass strict QA. {f.summary.review} require review; {f.summary.missing} have no retrieval.</p><p>Accepted range: {n(f.summary.min_c,2)} – {n(f.summary.max_c,2)} °C.</p><button className="secondary" onClick={()=>onLayer('numeric_surface_'+phase,date)}>Show {phase} numeric cells on map</button></div>;})}</div><p>{data.night.quality_rule}</p><p>{data.night.note}</p><h3>Accepted nighttime cells</h3><div className="table-scroll weather-table"><table><thead><tr><th>PIXEL · ROW/COL</th><th>SURFACE °C</th><th>QC</th><th>REPORTED CLEAR-SKY DATES</th></tr></thead><tbody>{data.night.cells.filter((c:any)=>c.accepted).map((c:any)=><tr key={c.id}><td>{c.row}, {c.col}</td><td>{n(c.celsius,2)}</td><td>{c.qc}</td><td>{c.clear_sky_dates?.join(', ')||'Not supplied'}</td></tr>)}</tbody></table></div><button className="secondary" onClick={()=>download('stargaze-numeric-satellite-'+data.period.start+'.json',data)}><Download size={14}/>Download numeric cells and QA</button></>}<p className="field-help">{data.continuity_note}</p><a className="text-button" href={data.docs_url} target="_blank" rel="noreferrer">NASA / ORNL API documentation<ArrowUpRight size={14}/></a><p className="field-help">{data.attribution}</p></>}</section>;
}
