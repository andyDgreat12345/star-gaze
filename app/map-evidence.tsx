import {Download,ArrowRight,MapPin} from 'lucide-react';
const num=(v:any,d=1)=>v==null?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:d});
function exportJSON(name:string,data:any){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
 const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),500);
}

export function SurveySummary({report,error,onLibrary}:any){
 if(!report)return <p className="calc-status" role={error?'alert':'status'}>{error||'Checking survey coverage and environmental context…'}</p>;
 const m=report.measurability,e=report.environment;
 return <section className="survey-summary" aria-label="Survey results">
  <div className="metric-band">{[
   ['Usable lux readings',num(m.usable_in_slice,0),''],
   ['Median illuminance',num(e.lux.median,2),'lx'],
   ['Device temperature',num(e.temperature.median),'°C'],
   ['Relative humidity',num(e.humidity.median),'%'],
   ['Raw blue share',num(e.blue_share.median),'%']
  ].map(([label,value,unit])=><div key={label}><span>{label}</span><strong>{value} <small>{unit}</small></strong></div>)}</div>
  <details className="fold"><summary>Measurement quality and environmental context</summary>
   <div className="fold-body"><p>{m.usable_in_slice} usable lux readings occupy {m.distinct_20m_sites} sampling cells in this time window. Across the selected campaigns, {m.geotagged} of {m.total} unique readings have usable location and time. Calibration is undocumented for {report.quality.uncalibrated}.</p>
    <div className="flag-list">{Object.entries(report.quality.flags).map(([flag,n]:any)=><span key={flag}>{flag.replaceAll('_',' ')} · {n}</span>)}</div>
    {report.context&&<p>NASA POWER matched {report.context.matched_sensor_rows} readings to {report.context.matched_hours} distinct regional weather hours. Median regional air temperature was {num(report.context.median_regional_c)} °C.</p>}
    {report.satellite&&<p>Nighttime MODIS surface temperature overlaps {report.satellite.distinct_cells??0} quality-screened cells along this survey. {report.satellite.rows_on_reported_clear_sky_dates??0} readings coincide with a reported clear-sky date.</p>}
    <p>{report.environment.note}</p><button className="text-button" onClick={onLibrary}>Inspect government sources <ArrowRight size={13}/></button>
   </div></details>
 </section>;
}

export function SiteList({report,selected,onFocus}:any){
 if(!report)return <p className="calc-status">Ranking sites…</p>;
 return <div className="site-list"><h2>Next survey sites <small>{report.next.candidates.length}</small></h2><p className="field-help">Ranked for the selected date and hours using ground coverage across accessible campaigns.</p>
 <ol>{report.next.candidates.map((p:any,i:number)=><li key={p.latitude+','+p.longitude}><button aria-pressed={selected?.latitude===p.latitude&&selected?.longitude===p.longitude} onClick={()=>onFocus({...p,rank:i+1})}><b>{i+1}</b><span><strong>{p.reason}</strong><small>{p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</small></span><em>{p.nearest_m==null?'No sample':num(p.nearest_m,0)+' m'}</em></button></li>)}</ol></div>;
}
export function AnalysisTools({report,bounds,setBounds,dates,setDates,onRun,onFocus,save,signedIn,saved,onSaved,legacyModel}:any){
 if(!report)return null;
 const c=report.changes,v=report.validation,plan=report.next;
 return <section className="analysis-tools">
  <div className="comparison-summary"><div><h2>Changes between visits</h2><p>{c.status==='insufficient_data'?'Insufficient repeat measurements':c.candidates.length+' candidate changes'} · {c.comparable_cells??0} comparable cells</p></div><button className="secondary" onClick={()=>exportJSON('stargaze-fieldwork-plan.json',{...plan,inputs:report.inputs,generated_at:report.generated_at})}><Download size={14}/>Download fieldwork plan</button></div>
  <details className="fold"><summary>Compare dates and adjust the survey area</summary><div className="fold-body">
   <p>{c.reason}</p>
   <div className="compact-controls"><label>Earlier date<input type="date" value={dates.a??c.dateA??''} onChange={e=>setDates({...dates,a:e.target.value})}/></label>
   <label>Later date<input type="date" value={dates.b??c.dateB??''} onChange={e=>setDates({...dates,b:e.target.value})}/></label>
   <label>Survey bounds · south, west, north, east<input value={bounds} placeholder={plan.bounds.map((n:number)=>n.toFixed(5)).join(', ')} onChange={e=>setBounds(e.target.value)}/></label>
   <button className="secondary" onClick={()=>onRun({dateA:dates.a??c.dateA,dateB:dates.b??c.dateB,bounds})}>Recalculate</button></div>
   {c.candidates.map((p:any)=><button className="text-button" key={p.key} onClick={()=>onFocus(p)}><MapPin size={14}/>{p.latitude.toFixed(5)}, {p.longitude.toFixed(5)} · {num(p.delta)} lx</button>)}
  </div></details>
  <details className="fold" open={legacyModel||undefined}><summary>Analysis methods and model results</summary><div className="fold-body">
   <p>Usable nearby sites support the distance-weighted map estimate. A point needs three occupied 20 m cells within 120 m, including a measurement within 60 m.</p>
   {v?.status==='evaluated'?<p><strong>Spatial model check.</strong> On {v.tested} held-out lux targets, mean absolute error was {num(v.idw_mae_lux,2)} lx for the legacy IDW benchmark and {num(v.ridge_mae_lux,2)} lx for experimental ridge regression.</p>:<p>{v?.reason||'This selection has no spatial model evaluation.'}</p>}
   <p>{plan.method}</p><p>{plan.limits}</p><button className="secondary" onClick={()=>exportJSON('stargaze-evidence-report.json',report)}><Download size={14}/>Export report</button>
   {signedIn&&<button className="secondary" onClick={save}>Save model run</button>}
   {saved?.length>0&&<ul>{saved.map((r:any)=><li key={r.id}><button className="text-button" onClick={()=>onSaved(r)}>Download saved run · {r.created_at.slice(0,16).replace('T',' ')}</button></li>)}</ul>}
  </div></details>
 </section>;
}
export function downloadSaved(run:any){exportJSON('stargaze-model-'+run.id+'.json',{...run,report:JSON.parse(run.report_json)});}
