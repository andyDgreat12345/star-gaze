export function UploadReport({value,visible,setVisible,onLocate,query}:any){
 const {report,places}=value;
 if(!report)return null;
 const q=report.quality,source=places.source;
 const plan=(p:any)=>'/verify?'+new URLSearchParams({...query,plan:'1',autofill:'1',lat:String(p.latitude),lon:String(p.longitude)});
 return <section className="field-method auto-report" id="survey-automation">
 <h2>Automatic survey analysis</h2>
 <p>Across this upload, {q.eligible.toLocaleString()} usable light readings passed the screen. {q.transients} possible brief light spikes and {q.excluded} readings with acquisition or lux issues were excluded.</p>
 {report.default_date&&<details><summary>Saved results for {report.default_date} · {report.selection.hour_start}:00–{report.selection.hour_end}:00 UTC+08</summary><p>{report.selection.sites} sampled cells. Median outdoor illuminance {report.environment.lux.median?.toFixed(2)??'—'} lx · device temperature {report.environment.temperature.median?.toFixed(1)??'—'} °C · humidity {report.environment.humidity.median?.toFixed(1)??'—'}%.</p>
 <p>{report.changes.status==='screened'?report.changes.comparable_cells+' comparable 100 m cells, '+report.changes.candidates.length+' possible lighting changes.':'Insufficient repeat measurements for a change comparison.'} The saved check compares evening visits using the same device and calibration record.</p></details>}
 <h3>Mapped checkpoint candidates</h3>
 <p>{places.covered_sites} of {places.sites} sampled cells in this time window fall inside the installed street map. {places.matched_sites} have a nearby tagged feature. Distances run from the sampled cell to the mapped feature.</p>
 {places.candidates.length>0?<><label className="check-field"><input type="checkbox" checked={visible} onChange={e=>setVisible(e.target.checked)}/>Show checkpoint candidates on the map</label>
 <div className="table-scroll"><table><thead><tr>{['Mapped setting','Map evidence','Distance','Outdoor estimate','Field check'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{places.candidates.map((p:any)=><tr key={p.id}><th><button onClick={()=>onLocate(p)}>{p.kind}{p.name?' · '+p.name:''}</button></th><td><a href={'https://www.openstreetmap.org/'+p.osm} target="_blank" rel="noreferrer">{p.tag}</a></td><td>{Math.round(p.gap_m)} m</td><td>{p.prediction.supported?p.prediction.value.toFixed(2)+' lx':'Insufficient coverage'}</td><td><a href={plan(p)}>Plan nearby checks</a></td></tr>)}</tbody></table></div></>:<p>{places.sites===0?'No usable sampled cells in this selection.':places.covered_sites===0?'Street geometry is unavailable for this survey area.':'No qualifying mapped feature was close enough to the sampled cells.'}</p>}
 <small>{source.region} · {source.as_of?.slice(0,10)} · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors, ODbL</a> · <a href="/downloads/StarGaze-street-context.sqlite" download>Download street index</a>. Mapped walking areas indicate possible observation sites. Pedestrian counts require observations. Confirm access and a safe position before measuring.</small></section>;
}
