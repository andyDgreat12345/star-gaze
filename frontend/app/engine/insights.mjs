import {median,distance,siteKey,filterRows,estimateAt,summarize,anomalies,validateModel,ENGINE_VERSION} from './science.mjs';
import {fieldCell,fieldSites,fieldIndex} from './field-gradient.mjs';
export const INSIGHT_VERSION='stargaze-insights-1.1.0';
const surveyDay=(r,offset)=>new Date(+new Date(r.timestamp)+offset*3600000).toISOString().slice(0,10);
const valid=r=>r.mapped&&r.usable&&Number.isFinite(r.lux)&&(!r.ambient_status||r.ambient_status==='eligible');
const clamp=x=>Math.max(0,Math.min(1,x));
function bounds(rows){
 const points=rows.filter(r=>r.mapped);if(!points.length)return [22.567,114.018,22.581,114.032];
 const lat=median(points.map(r=>r.latitude)),lon=median(points.map(r=>r.longitude));
 // A bounded, explicit local study window prevents recommending the whole city.
 return [lat-.007,lon-.008,lat+.007,lon+.008];
}
export function recommendNext(all,options={}){
 const b=options.bounds??bounds(all),[south,west,north,east]=b.map(Number),step=Number(options.step??150);
 if(!b.every(Number.isFinite)||south>=north||west>=east||south< -85||north>85||west< -180||east>180||step<100||step>1000)throw Error('Invalid survey bounds or grid size.');
 const latStep=step/111195,lonStep=step/(111195*Math.cos((north+south)/2*Math.PI/180));
 const ny=Math.ceil((north-south)/latStep),nx=Math.ceil((east-west)/lonStep);
 if(nx*ny>900)throw Error('Choose a smaller survey window (maximum 900 candidate cells).');
 const rows=filterRows(all,{...options.filters,includeFlagged:false}).filter(valid),referenceTime=options.now?+new Date(options.now):Date.now();
 const field=fieldIndex(fieldSites(rows.map(r=>r.ambient_status?r:{...r,ambient_status:'eligible'})));
 const candidates=[];
 for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
  const p={latitude:south+(y+.5)*latStep,longitude:west+(x+.5)*lonStep};if(p.latitude>north||p.longitude>east)continue;
  const nearest=rows.map(r=>({r,d:distance(r,p)})).sort((a,b)=>a.d-b.d).slice(0,40);
  const d=nearest[0]?.d??null,local=nearest.filter(v=>v.d<=120),cells=new Set(local.map(v=>fieldCell(v.r))).size;
  const last=local.length?Math.max(...local.map(v=>+new Date(v.r.timestamp))):null;
  const days=last===null?null:Math.max(0,(referenceTime-last)/86400000),stale=days===null?1:clamp(days/30);
  const estimate=field.estimate(p),spread=estimate.supported?clamp(estimate.spread/Math.max(estimate.value,1)):1;
  const reason=d===null||d>120?'Coverage gap':days>30?'Repeat stale coverage':!estimate.supported?'Weak local support':'Check spatial variation';
  candidates.push({...p,reason,nearest_m:d,last_measured:last?new Date(last).toISOString():null,days_since:days,support_cells:cells,_age:stale,_spread:spread,_weak:cells<3?1:0});
 }
 const chosen=[],remaining=[...candidates];
 // Greedy coverage gain: a proposed visit reduces the value of nearby later
 // proposals. Smooth distance scoring avoids every large gap saturating at100.
 while(chosen.length<10&&remaining.length){
  let best=null,bestIndex=-1;
  remaining.forEach((p,i)=>{
   const planned=chosen.length?Math.min(...chosen.map(q=>distance(p,q))):Infinity;
   if(planned<step*1.4)return;
   const gain=Math.min(p.nearest_m??Infinity,planned),gap=Number.isFinite(gain)?gain/(gain+200):1;
   const score=100*(.55*gap+.2*p._age+.15*p._spread+.1*p._weak);
   if(!best||score>best._score){best={...p,score:Math.round(score),_score:score};bestIndex=i;}
  });
  if(!best)break;chosen.push(best);remaining.splice(bestIndex,1);
 }
 return {bounds:b,step_m:step,candidates:chosen.map(({_age,_spread,_weak,_score,...p})=>p),evaluated:rows.length,method:'55% new spatial coverage + 20% age + 15% local spread + 10% weak support; later choices account for earlier planned visits',limits:'Planning score, not confidence. Check roads, water, access and permission before visiting. Satellite coverage does not count as a ground measurement. Ages use acquisition time, not upload time.'};
}
export function detectChanges(all,options={}){
 const offset=Number(options.filters?.utcOffset??8);
 const matchedWindow=filterRows(all,{...options.filters,date:'',includeFlagged:false}).filter(valid);
 const dates=[...new Set(matchedWindow.map(r=>surveyDay(r,offset)))].sort(),dateA=options.dateA??dates.at(-2),dateB=options.dateB??dates.at(-1);
 if(!dateA||!dateB||dateA>=dateB)return {status:'insufficient_data',dateA,dateB,dates,comparable_cells:0,reason:'Choose an earlier and a later date with repeat measurements in this time window.',candidates:[]};
 const groups=new Map();
 for(const r of matchedWindow){
  const d=surveyDay(r,offset);if(d!==dateA&&d!==dateB)continue;
  const k=siteKey(r,100)+'|'+r.device_id;if(!groups.has(k))groups.set(k,{a:[],b:[]});groups.get(k)[d===dateA?'a':'b'].push(r);
 }
 const comparable=[];
 for(const [key,g] of groups){
  // One value per acquisition minute; bursts do not count as independent repeats.
  const collapse=a=>{const m=new Map();for(const r of a){const k=r.timestamp.slice(0,16);if(!m.has(k))m.set(k,[]);m.get(k).push(r.lux);}return [...m.values()].map(median);};
  const a=collapse(g.a),b=collapse(g.b);if(a.length<3||b.length<3)continue;
  const before=median(a),after=median(b),delta=after-before,relative=before>0?delta/before:null;
  comparable.push({key,latitude:median(g.a.map(r=>r.latitude)),longitude:median(g.a.map(r=>r.longitude)),before,after,delta,percent:relative===null?null:100*relative,samplesA:a.length,samplesB:b.length,flag:Math.abs(delta)>=1&&(relative===null||Math.abs(relative)>=.25)});
 }
 return {status:comparable.length?'screened':'insufficient_data',dateA,dateB,dates,comparable_cells:comparable.length,candidates:comparable.filter(c=>c.flag).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)).slice(0,20),reason:comparable.length?'Candidate shifts exceed both 1 lx and 25%; these are screening thresholds, not statistical significance.':'No matched 100 m/device cells have three acquisition minutes on each date in this clock window.',limits:'Compare the same mounting/calibration and weather before accepting a change. The pilot has no verified mounting history; candidates require review.'};
}
export function makeInsights(observations,options={}){
 const dataset=options.filters?.dataset;
 const all=dataset?observations.filter(r=>r.dataset_id===dataset||r.dataset_ids?.includes(dataset)):observations;
 const rows=filterRows(all,options.filters??{}),usable=rows.filter(valid),flags={};for(const r of all)for(const f of r.flags??[])flags[f]=(flags[f]??0)+1;
 const calibrated=all.filter(r=>r.mapped&&!r.flags?.includes('calibration_undocumented')).length;
 return {version:INSIGHT_VERSION,engine:ENGINE_VERSION,generated_at:new Date().toISOString(),
  measurability:{total:all.length,geotagged:all.filter(r=>r.mapped).length,usable_in_slice:usable.length,distinct_20m_sites:new Set(usable.map(r=>fieldCell(r))).size,calibration_documented:calibrated,can_estimate:usable.length>=3&&new Set(usable.map(r=>fieldCell(r))).size>=3,limits:['Lux is upward-facing illuminance, not sky brightness magnitude.','Device temperature is not shielded reference air temperature.','Raw blue-channel share is uncalibrated; no health dose is inferred.','A map grid is a display resolution, not verified measurement accuracy.','Coordinates are treated as WGS84; verify the GPS export reference system before combining city layers.']},
  quality:{flags,uncalibrated:all.filter(r=>r.flags?.includes('calibration_undocumented')).length,missing_location_time:all.filter(r=>!r.mapped).length},
  environment:{lux:summarize(usable,'lux'),temperature:summarize(rows.filter(r=>r.usable),'temperature'),humidity:summarize(rows.filter(r=>r.usable),'humidity'),blue_share:summarize(rows.filter(r=>r.usable),'blue_share'),anomalies:anomalies(rows,'lux'),note:'Measured distributions describe this sampled route/time. Satellite radiance, surface temperature and regional air temperature retain their own units and footprints.'},
  changes:detectChanges(all,options),next:recommendNext(observations,{...options,bounds:options.bounds??bounds(all),filters:{...options.filters,dataset:''}}),validation:options.model?validateModel(rows):null};
}
