import {useEffect,useRef,useState} from 'react';
import {VerificationMap} from './verification-map';
import {VerificationPlan} from './verification-plan';
import {params,request,fmt,planFile,download,blindSheet,readFile} from './verification-common';
function EvidenceForms({detail,mutate,busy}:any){
 const [reference,setReference]=useState<File>(),[sensor,setSensor]=useState<File>(),[labels,setLabels]=useState<File>(),[independent,setIndependent]=useState(false),[parked,setParked]=useState(false),[offset,setOffset]=useState(8),[consent,setConsent]=useState(false);
 const [err,setErr]=useState('');
 async function send(action:string){
  try{
   setErr('');
   if(action==='reference')await mutate({action,csv:await readFile(reference),independent});
   if(action==='parked')await mutate({action,sensor_csv:await readFile(sensor),label_csv:await readFile(labels),utc_offset:offset,parked});
   if(action==='submit')await mutate({action,consent});
  }catch(e:any){setErr(e.message);}
 }
 return <section className="verify-section"><h2>Field evidence</h2>
 <details open><summary>Independent meter readings</summary><p>Use the blind sheet. Enter the actual coordinates and time with its UTC offset, meter ID, calibration reference, height, and orientation. Use <code>upward_horizontal</code> for a level, upward-facing meter. The import keeps mismatches for review.</p>
 <label>Reference CSV<input type="file" accept=".csv,text/csv" onChange={e=>setReference(e.target.files?.[0])}/></label>
 <label className="check-field"><input type="checkbox" checked={independent} onChange={e=>setIndependent(e.target.checked)}/>The values come from an independent reference meter.</label>
 <button disabled={!reference||!independent||busy} onClick={()=>send('reference')}>Import reference readings</button></details>
 <details><summary>Parked headlight test</summary><p>While parked, record a continuous sensor CSV with timestamp, GPS and lux. An observer records headlight-on and headlight-off intervals. Include at least two normal readings before and after each interval. Times in the label log need explicit UTC offsets.</p>
 <div className="verify-tools"><button onClick={()=>download('headlight-event-log.csv','start,end,state\n')}>Download event log template</button><button onClick={()=>download('parked-sensor-template.csv','timestamp,latitude,longitude,lux\n')}>Download sensor template</button></div>
 <div className="verify-inputs"><label>Parked sensor CSV<input type="file" accept=".csv" onChange={e=>setSensor(e.target.files?.[0])}/></label><label>Headlight event CSV<input type="file" accept=".csv" onChange={e=>setLabels(e.target.files?.[0])}/></label><label>Sensor UTC offset for unzoned times<input type="number" min="-12" max="14" value={offset} onChange={e=>setOffset(+e.target.value)}/></label></div>
 <label className="check-field"><input type="checkbox" checked={parked} onChange={e=>setParked(e.target.checked)}/>The vehicle was parked and the light states were logged independently.</label>
 <button disabled={!sensor||!labels||!parked||busy} onClick={()=>send('parked')}>Score headlight intervals</button></details>
 {!detail.can_submit&&<p>To share this report, submit its drive CSV from <a href="/contributions">My contributions</a>. Reopen the report after approval to submit it with the original frozen predictions.</p>}
 {detail.can_submit&&<details><summary>Publish a field report</summary><label className="check-field"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Submit the frozen block, coordinates, mounting notes and results for public review. Submission locks this version.</label><button disabled={!consent||busy} onClick={()=>send('submit')}>Submit report for review</button></details>}
 {err&&<p className="message error" role="alert">{err}</p>}</section>;
}
export function Verification({signedIn}:{signedIn:boolean}){
 const [id,setId]=useState(params.get('id')||'example'),[rehearse,setRehearse]=useState(false),[planning,setPlanning]=useState(params.get('plan')==='1'),[detail,setDetail]=useState<any>(null),[list,setList]=useState<any[]>([]),[selected,setSelected]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[rev,setRev]=useState(0);
 const sequence=useRef(0);
 useEffect(()=>{let active=true;request('/api/blocks').then(d=>{if(active)setList(d.list);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[rev]);
 useEffect(()=>{
  const ticket=++sequence.current;setError('');setDetail(null);setSelected('');
  if(planning)return;
  request('/api/blocks?'+new URLSearchParams({id,rehearsal:rehearse?'1':'0'})).then(d=>{if(sequence.current===ticket)setDetail(d);}).catch(e=>{if(sequence.current===ticket)setError(e.message);});
  return()=>{sequence.current++;};
 },[id,rehearse,rev,planning]);
 function choose(value:string){setPlanning(false);setId(value);setRehearse(false);history.replaceState(null,'','/verify?id='+encodeURIComponent(value));}
 async function mutate(input:any){
  setBusy(true);setError('');
  try{const next=await request('/api/blocks',{...input,id,version:detail.version});if(next.decided)choose('example');else setDetail(next);setRev(n=>n+1);}
  catch(e:any){setError(e.message);throw e;}finally{setBusy(false);}
 }
 const frozen=detail?.frozen,report=detail?.report,point=report?.points.find((c:any)=>c.id===selected),example=detail?.kind==='example_plan',sim=detail?.kind==='synthetic_rehearsal';
 return <div className="atlas"><header className="atlas-head"><a className="atlas-brand" href="/"><span>✳</span>Star Gaze <small>Data Lab</small></a><nav className="atlas-nav"><a className="atlas-city" href="/city">3D streets</a><a href="/?extent=field">Observation map</a><a href="/recommendations">Recommendations</a><a href="/data">Data library</a></nav><a href="/account">{signedIn?'Account':'Sign in'}</a></header>
 <main className="verify-main"><div className="verify-heading"><h1>Block verification</h1><div className="verify-tools"><a href="/downloads/StarGaze-block-field-kit.zip" download>Download field kit</a><a href="/field-guide#block-check">Field guide</a></div></div>
 <div className="verify-tools"><label>Block study<select aria-label="Block study" value={id} onChange={e=>choose(e.target.value)}><option value="example">Shenzhen example</option>{list.map(r=><option key={r.id} value={r.id}>{r.name} · {r.state}</option>)}</select></label><button onClick={()=>setPlanning(true)}>Plan a block check</button>{error&&<button onClick={()=>setRev(n=>n+1)}>Reload report</button>}</div>
 {error&&<p role="alert" className="message error">{error}</p>}
 {planning?<VerificationPlan signedIn={signedIn} cancel={()=>setPlanning(false)} save={(d:any)=>{choose(d.id);setRev(n=>n+1);}}/>:!detail?<p role="status">{error?'Report unavailable.':'Loading frozen predictions…'}</p>:<>
 <section className="verify-section"><div className="verify-heading"><div><h2>{frozen.name}</h2><p>{frozen.campaign.name} · {frozen.filters.date} · {frozen.filters.hourStart}:00–{frozen.filters.hourEnd}:00 UTC+08 · {frozen.radius_m} m radius</p></div>
 {example||sim?<button className="primary" onClick={()=>setRehearse(!sim)}>{sim?'Return to original predictions':'Reveal rehearsal readings'}</button>:<strong>{detail.state}</strong>}</div>
 {!example&&!sim&&<a href={'/inspection?'+new URLSearchParams({campaign:detail.public_campaign_id||frozen.campaign.id,study:detail.id,date:frozen.filters.date,from:String(frozen.filters.hourStart),to:String(frozen.filters.hourEnd),range:frozen.range})}>One-page inspection report</a>}
 {(example||sim)&&<a href={'/?extent=field&campaign='+frozen.campaign.id+'#survey-automation'}>Explore automatically matched sites from this drive</a>}
 {(example||sim)&&<p className={'verify-note '+(sim?'synthetic':'')} role="status">{sim?'Simulated rehearsal. Meter readings and headlight events are invented to demonstrate scoring.':'Historical Shenzhen drive. These five manually selected rehearsal checkpoints await independent reference readings.'} The checkpoint labels are proposed outdoor settings. Confirm each location in the field.</p>}
 <VerificationMap center={frozen.center} radius={frozen.radius_m} cells={frozen.cells} tolerance={frozen.matching.tolerance_lx} checkpoints={report.points} selected={selected} onChoose={setSelected}/>
 <div className="verify-key"><span className="verify-chip ok">Checked</span><span className="verify-chip discrepancy">Above revisit threshold</span><span className="verify-chip wait">Unverified</span><span className="verify-chip unsupported">No model support</span><span>Frozen outdoor lux · dark blue 0 · cyan 3 · pale green 10 · gold 100+</span></div>
 {point&&<p className="verify-note" role="status"><strong>{point.id} · {point.label}</strong> · {point.status} · {fmt(point.predicted_lx)} lx predicted · {fmt(point.reference_lx)} lx reference · {fmt(point.error_lx)} lx error</p>}
 <div className="verify-tools"><button onClick={()=>download('checkpoint-plan.json',JSON.stringify(planFile(frozen.name,frozen.center,frozen.radius_m,frozen.matching.tolerance_lx,frozen.checkpoints),null,2),'application/json')}>Download checkpoint plan</button><button onClick={()=>blindSheet(frozen.checkpoints)}>Download blind field sheet</button><button onClick={()=>download((sim?'SIMULATED-':'')+'block-report.json',JSON.stringify(detail,null,2),'application/json')}>Export frozen report</button>
 <button onClick={()=>download((sim?'SIMULATED-':'')+'checkpoint-results.geojson',JSON.stringify({type:'FeatureCollection',evidence:detail.kind,freeze_sha256:detail.digest,features:report.points.map((p:any)=>({type:'Feature',geometry:{type:'Point',coordinates:[p.longitude,p.latitude]},properties:{...p,evidence:detail.kind}}))}),'application/geo+json')}>Export checkpoint map</button></div>
 <details><summary>Prediction record and matching rules</summary>{detail.public_campaign_id&&<p><a href={'/?extent=field&campaign='+encodeURIComponent(detail.public_campaign_id)}>Open the released drive on the observation map</a></p>}<p>Frozen {frozen.frozen_at}. Model {frozen.method}. Campaign median baseline {fmt(frozen.baseline_lux)} lx. Reference readings must be within {frozen.matching.position_m} m and {frozen.matching.time_minutes} minutes of a local drive reading, with a level upward orientation and height within {frozen.matching.height_difference_m} m of the recorded mount.</p><p>{frozen.acquisition.mount_record} · {fmt(frozen.acquisition.mount_height_m)} m. Drive calibration: {frozen.campaign.calibration_ref||'undocumented'}.</p><p>Prediction SHA-256 <code>{detail.digest}</code><br/>Source CSV SHA-256 <code>{frozen.campaign.csv_sha256}</code></p></details></section>
 <section className="verify-section"><h2>{sim?'Rehearsal comparison':'Checkpoint comparison'}</h2><p>{report.overall.count} of {report.points.length} checkpoints have a matched reference. Error is predicted minus measured lux. Positive values indicate overestimation.</p>
 <div className="table-scroll"><table><thead><tr>{['Checkpoint','Map support','Predicted lx','Reference lx','Error lx','Status'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{report.points.map((p:any)=><tr key={p.id}><th><button onClick={()=>setSelected(p.id)}>{p.id} · {p.label}</button></th><td>{p.support}</td><td>{fmt(p.predicted_lx)}</td><td>{fmt(p.reference_lx)}</td><td>{fmt(p.error_lx)}</td><td>{p.status}</td></tr>)}</tbody></table></div>
 <h3>Error by map support</h3><div className="table-scroll"><table><thead><tr>{['Support','Checked sites','Mean absolute error (lx)','Mean signed error (lx)','Median baseline error (lx)'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{Object.entries({Overall:report.overall,...report.classes}).map(([k,v]:any)=><tr key={k}><th>{k}</th><td>{v.count}</td><td>{fmt(v.mae_lx)}</td><td>{fmt(v.bias_lx)}</td><td>{fmt(v.baseline_mae_lx)}</td></tr>)}</tbody></table></div>
 <p>Repeated readings count once per checkpoint using their median. {report.excluded} of {report.records} reference records missed a matching rule.</p>
 {!!detail.references.length&&<details><summary>Inspect reference records</summary><ul>{detail.references.map((r:any,i:number)=><li key={i}>{r.reading.checkpoint_id} · {fmt(r.reading.lux)} lx · {r.reading.timestamp||''} · {fmt(r.offset_m)} m · {fmt(r.time_gap_minutes)} min · {r.reasons.join(', ')||'Matched'}</li>)}</ul></details>}</section>
 <section className="verify-section" id="return-visits"><h2>Where to measure next</h2><p>Return-visit threshold fixed before reference import: {fmt(frozen.matching.tolerance_lx)} lx.</p><ol className="verify-visits">{report.visits.map((p:any)=><li key={p.id}><button onClick={()=>{setSelected(p.id);document.querySelector('.verify-map')?.scrollIntoView({block:'center'});}}>{p.id} · {p.label}</button><strong>{p.reason}</strong><span>{p.detail}</span></li>)}</ol></section>
 <section className="verify-section"><h2>{sim?'Simulated headlight test':'Parked headlight tests'}</h2>{!detail.lamps.length?<p>No labeled parked recording has been scored for this study.</p>:detail.lamps.map((l:any)=><div key={l.sensor_sha256}><h3>{l.label}</h3><p>{l.counts.detected} on intervals detected · {l.counts.missed} missed · {l.counts.false_alarm} off intervals with a false alarm · {l.counts.clear} clear · {l.counts.unscored} unscored</p><details><summary>Inspect event windows</summary><ul>{l.events.map((e:any)=><li key={e.start}>{e.start} – {e.end} · lights {e.state} · {e.samples} readings · {e.flagged} flagged · {e.outcome}</li>)}</ul></details></div>)}</section>
 {!!detail.files?.length&&<section className="verify-section"><details><summary>Original field files</summary><p>Available to the contributor and the reviewer handling the submission.</p><ul>{detail.files.map((file:any)=><li key={file.kind+file.sha}><a download href={'/api/blocks?'+new URLSearchParams({id,file:file.sha,kind:file.kind})}>{file.kind==='reference'?'Independent readings':file.kind==='trace'?'Parked sensor recording':'Headlight event log'} · {file.sha.slice(0,12)}</a></li>)}</ul></details></section>}
 {detail.can_edit&&<EvidenceForms detail={detail} busy={busy} mutate={mutate}/>}
 {detail.can_review&&<div className="verify-tools"><button disabled={busy} onClick={()=>mutate({action:'approve'}).catch(()=>{})}>Approve public report</button><button disabled={busy} onClick={()=>mutate({action:'decline'}).catch(()=>{})}>Return to contributor</button></div>}
 </>}</main></div>;
}
