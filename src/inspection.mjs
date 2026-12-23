import {readOwner} from './auth.mjs';
import {snapshot,rawDataset} from './repository.mjs';
import {streetCandidates,inspectionRoads} from './upload-analysis.mjs';
import {esc} from './forms.mjs';
import {blockReport,campaignRows} from '../lib/block-verification.mjs';
import {distance,filterRows,summarize} from '../lib/science.mjs';
import {fieldGrid,fieldSites,validateField} from '../lib/field-gradient.mjs';
import {PUBLIC_OWNER,REFERENCE_OWNER} from '../lib/reference-data.mjs';
import {bands,inspectionMap} from './inspection-map.mjs';

const fail=(msg,status=400)=>{throw Object.assign(Error(msg),{status});};
const num=(v,digits=2)=>v==null?'—':v.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});
const hour=v=>String(v).padStart(2,'0')+':00';
const publicSource=d=>[PUBLIC_OWNER,REFERENCE_OWNER].includes(d.owner_id);
export function inspectionSelection(q){
 const date=q.get('date')??'',range=q.get('range')??'area';
 if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))fail('Choose a valid survey date.');
 const hours=['from','to'].map((key,i)=>{const v=q.get(key)??String(i?24:0);if(!/^\d{1,2}$/.test(v)||Number(v)>(i?24:23))fail('Choose valid local hours.');return Number(v);});
 if(!['area','street'].includes(range))fail('Choose a valid coverage mode.');
 return {date,hourStart:hours[0],hourEnd:hours[1],utcOffset:8,range};
}
export function inspectionStudy(db,user,campaign,f,requested){
 // Default to the newest published block for a public survey. Private evidence requires a private survey or an explicit study link.
 const row=db.prepare(`SELECT b.name,b.frozen,b.refs,b.id,b.state FROM block_studies b
 LEFT JOIN reviews r ON b.owner=r.owner AND json_extract(b.frozen,'$.campaign.id')=r.id AND r.state='published'
 WHERE (json_extract(b.frozen,'$.campaign.id')=? OR r.public_id=?)
 AND json_extract(b.frozen,'$.filters.date')=? AND json_extract(b.frozen,'$.filters.hourStart')=?
 AND json_extract(b.frozen,'$.filters.hourEnd')=? AND json_extract(b.frozen,'$.range')=?
 AND (b.state='published' OR (b.owner=? AND ?=1) OR (b.state='pending' AND ?=1))
 AND (? IS NULL OR b.id=?) ORDER BY b.rowid DESC LIMIT 1`).get(
   campaign.id,campaign.id,f.date,f.hourStart,f.hourEnd,f.range,user?.userId??'',
   requested||!publicSource(campaign)?1:0,requested&&user?.reviewer?1:0,requested,requested);
 if(!row&&requested)fail('Matching field study unavailable.',404);
 if(!row)return null;
 return {...blockReport(JSON.parse(row.frozen),JSON.parse(row.refs)),name:row.name,id:row.id,state:row.state};
}
export function inspectionVisits(places,sites,study){
 if(study)return study.visits.slice(0,3).map(p=>({...p,title:p.label,reason:p.reason+'. '+p.detail,estimate:p.predicted_lx}));
 const visits=[],available=p=>visits.every(v=>v.id!==p.id&&distance(v,p)>35);
 function pick(pool,score,describe){
  const best=pool.filter(available).sort((a,b)=>score(b)-score(a)||String(a.id).localeCompare(String(b.id)))[0];
  if(best)visits.push({...best,title:best.name?best.name+' · '+best.kind:best.kind,estimate:best.prediction?.value,reason:describe(best)});
 }
 const candidates=places.candidates,modeled=candidates.filter(p=>p.prediction.supported);
 pick(candidates.filter(p=>!p.prediction.supported),p=>p.gap_m,()=> 'Outside model coverage. Take a meter reading and extend the drive around the site.');
 if(visits.length<3)pick(modeled,p=>p.prediction.spread,p=>'Nearby readings vary (weighted spread '+num(p.prediction.spread,1)+' lx). Repeat the pass and log passing vehicles.');
 if(visits.length<3)pick(modeled.filter(p=>/crossing|walkway|plaza/i.test(p.kind)),p=>-p.prediction.value,()=> 'Low estimated light on a walking route. Check with a level meter at the nearest accessible sidewalk.');
 if(visits.length<3)pick(modeled,p=>p.prediction.value,()=> 'Brightest remaining mapped candidate. Check whether the reading persists on a second pass.');
 const ranked=[...sites].sort((a,b)=>b.value-a.value||a.key.localeCompare(b.key));
 for(const s of ranked){
  if(visits.length===3)break;
  if(!available(s))continue;
  visits.push({...s,id:s.key,title:'Route checkpoint',estimate:null,reason:'A sampled cell recorded '+num(s.value,1)+' lx. Repeat the outdoor reading at the same time and orientation.'});
 }
 return visits;
}
export async function inspectionPage(db,user,url){
 const f=inspectionSelection(url.searchParams),owner=readOwner(user),campaignId=url.searchParams.get('campaign');
 const d=(await snapshot(owner)).datasets.find(d=>d.id===campaignId&&d.source_type==='field_sensor');
 if(!d)fail('Field survey unavailable. Select a field campaign on the observation map.',404);
 const raw=await rawDataset(owner,d.id);if(!raw?.raw_csv)fail('Source CSV unavailable.',404);
 const rows=campaignRows(d,raw.raw_csv),selected=filterRows(rows,f),eligible=selected.filter(r=>r.ambient_status==='eligible');
 const sites=fieldSites(eligible),wide=f.range==='area',grid=fieldGrid(sites,wide),validation=validateField(sites,wide);
 const places=streetCandidates(sites,wide),study=inspectionStudy(db,user,d,f,url.searchParams.get('study')),visits=inspectionVisits(places,sites,study);
 const map=inspectionMap(sites,grid,visits,places.covered_sites?inspectionRoads():[]);
 const sample=summarize(eligible,'lux'),metric=(label,value,unit)=>'<div><dt>'+label+'</dt><dd>'+value+'<small>'+unit+'</small></dd></div>';
 const excluded=rows.filter(r=>r.ambient_status==='acquisition_excluded').length,transient=rows.filter(r=>r.ambient_status==='possible_transient').length;
 const isShenzhen=sites.length>0&&places.covered_sites===sites.length;
 const mapLink='/?'+new URLSearchParams({campaign:d.id,date:f.date,from:String(f.hourStart),to:String(f.hourEnd),range:f.range,extent:'field'});
 const status=!publicSource(d)||study&&study.state!=='published'?'Private working copy':'Public survey';
 const note=study?'<a href="/verify?id='+esc(study.id)+'">'+esc(study.name)+'</a> · '+num(study.overall.count,0)+' matched checkpoint'+(study.overall.count===1?'':'s')+(study.overall.count?' · mean absolute error '+num(study.overall.mae_lx)+' lx.':' · awaiting comparable readings.'):'No matching published meter checkpoints for this selection. Independent accuracy is unverified.';
 const title=isShenzhen?'Shenzhen lighting inspection':'Outdoor lighting inspection';
 const travel=visits.map((p,i)=>'<li><span class="number">'+(i+1)+'</span><div><h3>'+esc(p.title)+'</h3><span class="coord">'+p.latitude.toFixed(5)+', '+p.longitude.toFixed(5)+'</span></div><div class="action"><p>'+esc(p.reason)+'</p>'+(p.estimate!=null?'<small>Outdoor estimate '+num(p.estimate)+' lx</small>':'')+'</div></li>').join('');
 const calibration=d.calibration_id?'Calibration record '+esc(d.calibration_id):'Sensor calibration undocumented';
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Star Gaze</title><link rel="stylesheet" href="/inspection.css"><script defer src="/inspection-print.js"></script></head><body>
 <nav><a href="${esc(mapLink)}">← Observation map</a><button id="print-report">Print / Save PDF</button></nav>
 <main><header><div class="mast"><b>STAR GAZE</b><span>DATA LAB</span><em>${status}</em></div><h1>${title}</h1><p class="dek">${f.date?esc(f.date):'All survey dates'} &nbsp;·&nbsp; ${hour(f.hourStart)}–${hour(f.hourEnd)} UTC+08 &nbsp;·&nbsp; ${wide?'Street and surrounding outdoor areas':'Street coverage'}</p></header>
 <dl class="metrics">${metric('Eligible readings',num(eligible.length,0),'')}${metric('Sampled 20 m cells',num(sites.length,0),'')}${metric('Median illuminance',num(sample.median),' lx')}${metric('Estimated 20 m cells',num(grid.length,0),'')}</dl>
 <section class="mid"><figure><h2>Outdoor illuminance</h2>${map}<figcaption><div class="legend">${bands.map((b,i)=>'<span><i class="band b'+i+'" style="background:'+b[1]+'"></i>'+b[2]+'</span>').join('')} <b>lx</b></div><div class="map-key">● Sampled cell &nbsp; ① Proposed visit &nbsp; Blank areas lack model support.</div></figcaption></figure>
 <aside><h2>Inspection findings</h2><h3>Route measurements</h3><p>${eligible.length?'Screened readings ranged from '+num(sample.min)+' to '+num(sample.max)+' lx during the selected hours.':'No usable outdoor lux readings in this selection.'}</p><h3>Quality screen</h3><p>Of ${num(rows.length,0)} unique readings in the file, the screen excluded ${num(transient,0)} possible brief spikes and ${num(excluded,0)} with acquisition or lux issues.</p><h3>Same-drive model check</h3><p>${validation.tested?'Holding out 100 m blocks gave '+num(validation.mae_lux)+' lx mean absolute error across '+validation.tested+' of '+sites.length+' cells. A constant median gave '+num(validation.median_baseline_mae_lux)+' lx on those cells.':'Too few supported holdout predictions to report an error.'}</p><h3>Independent meter check</h3><p>${note}</p></aside></section>
 <section class="fieldwork"><h2>Where to measure next</h2><p class="field-note">${study?'Return visits from the linked field study.':'Proposed outdoor checks for the next survey.'} Record time, meter height and orientation at each stop.</p>${travel?'<ol>'+travel+'</ol>':'<p>No supported field visits can be proposed from this selection.</p>'}</section>
 <footer><p><strong>Field source</strong> ${esc(d.name)} · ${calibration}.</p><p>Surface estimates use distance-weighted 20 m cell medians in log-lux space. ${places.covered_sites?'Street context © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · '+esc(places.source.as_of.slice(0,10))+'.':''} Coordinates WGS84.</p></footer></main></body></html>`;
}
