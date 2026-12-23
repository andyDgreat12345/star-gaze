// Shared by the browser and the server. No database, network or node-only imports.
import {parseCSV, normalizeRow, summarize, anomalies, validateModel, ENGINE_VERSION, median} from './science.mjs';
import {fieldCell, screenField, fieldSites, validateField} from './field-gradient.mjs';
import {detectChanges} from './insights.mjs';

const rules = {
  missing_or_invalid_gps: ['exclude','Missing or invalid coordinates','Wait for a GPS fix. Check WGS84 latitude and longitude, including reversed columns.'],
  invalid_time: ['exclude','Invalid timestamp','Supply a real date and a time including seconds. Set the UTC offset for local times.'],
  invalid_lux: ['exclude','Illuminance outside range','Check the meter range and units. The accepted interval is 0–200,000 lx.'],
  missing_lux: ['exclude','Missing or nonnumeric lux','Inspect the original meter export. A blank value cannot substitute for a measured zero.'],
  poor_gps_geometry: ['exclude','Weak GPS geometry','HDOP exceeds 5. Repeat with a clearer view of the sky.'],
  stale_gps: ['exclude','Stale GPS fix','The last fix was over 2 seconds old. Synchronize the GPS receiver with the sensor.'],
  few_satellites: ['exclude','Too few satellites','Require at least four satellites and log a fresh fix.'],
  invalid_gps_diagnostics: ['exclude','Invalid GPS diagnostics','Check the reported HDOP, satellite count and fix age. A supplied value was malformed or impossible.'],
  possible_spectral_saturation: ['exclude','Spectral channel saturated','A channel reached 65,535 counts. Reduce gain or integration time and repeat.'],
  device_status_POSSIBLE_SATURATION: ['exclude','Device saturation warning','Check the gain and repeat before interpreting the brightness.'],
  sensor_failure: ['exclude','Sensor fault reported','Inspect the status column and test the sensor against a known reference before repeating.'],
  possible_transient: ['exclude','Possible passing light','One or two readings spiked between similar readings. Repeat while stationary to check whether the peak persists.'],
  duplicate: ['exclude','Duplicate observation','Only the first copy counts. Check the original record before merging exports.'],
  gps_spike: ['exclude','Isolated GPS excursion','Both adjacent fixes imply a speed above 55 m/s, while the surrounding positions agree. Verify against the route log.'],
  extra_fields: ['exclude','More fields than the header','Check quoting and delimiters. Shifted columns could assign numbers to the wrong sensors.'],
  short_record: ['review','Incomplete CSV record','The row ends early. Verify that omitted trailing fields were optional.'],
  clock_order: ['review','Clock moved backward','The timestamp predates the previous record. Check device time and file ordering.'],
  same_time: ['review','Different readings at the same time','Confirm the sampling interval, timestamp precision and device ID.'],
  gps_jump: ['review','Abrupt location change','The recorded jump exceeds 100 m and 55 m/s. Check the track and clock before accepting this position.'],
  fixed_lux: ['review','Unchanging lux while moving','At least ten identical readings span 60 m or more. Check for a stuck sensor or rounding.'],
  unusual_lux: ['review','Unusual local illuminance','Compare with nearby readings and revisit. A statistical outlier can be a real light source.'],
  invalid_temperature: ['review','Invalid temperature','Check the temperature channel and Celsius units. The accepted interval is −60 to 85 °C.'],
  invalid_humidity: ['review','Invalid humidity','Verify that relative humidity is between 0 and 100%.'],
  invalid_spectral_counts: ['review','Invalid spectral counts','Check the channel data before interpreting the spectrum.'],
  invalid_radiance: ['review','Invalid radiance','Verify the radiance channel and units.'],
  status_warning: ['review','Device status warning','Read the device status and verify the cause before interpreting this observation.'],
  calibration_undocumented: ['info','No calibration reference','Record the calibration certificate or an independent meter cross-check. Check absolute accuracy against an independent reference.'],
  gps_diagnostics_absent: ['info','GPS diagnostics unavailable','Include HDOP, fix age and satellite count to enable all GPS checks.'],
};

const getMeta = d => ({
  id:d.id || 'survey',
  source_type:'field_sensor',
  device_id:String(d.device_id ?? d.deviceId ?? 'star-eye-legacy').trim(),
  utc_offset:Number(d.utc_offset ?? d.utcOffset ?? 8),
  calibration_id:String(d.calibration_id ?? d.calibrationId ?? '').trim()
});
const localStamp=(r,offset)=>new Date(Date.parse(r.timestamp)+offset*3600000).toISOString();
const seconds=(a,b)=>(Date.parse(b.timestamp)-Date.parse(a.timestamp))/1000;
const rad=Math.PI/180;
const wrap=lon=>((lon+540)%360)-180;
const meters=(a,b)=>Math.hypot(b.latitude-a.latitude,wrap(b.longitude-a.longitude)*Math.cos((a.latitude+b.latitude)*rad/2))*111195;
const selectEvenly=(items,max)=>items.length<=max?items:Array.from({length:max},(_,i)=>items[Math.round(i*(items.length-1)/(max-1))]);
const has=v=>v!=null&&String(v).trim()!=='';
const decimal=v=>has(v)&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(String(v).trim())&&Number.isFinite(Number(v));
const first=(r,keys)=>keys.map(k=>r[k]).find(has);
const latKeys=['latitude','lat'],lonKeys=['longitude','lon','lng'],timeKeys=['local_timestamp','timestamp','datetime'],luxKeys=['lux','illuminance_lux'];

// parseCSV pads short rows and ignores extra columns. Count fields before it
// does so, with the same quoted-field and blank-record semantics. Bound both
// dimensions before expanding a sparse malformed file into row objects.
function widths(text){
  const result=[];
  let width=1,quoted=false,start=true,content=false;
  function finish(){
    if(content)result.push(width);
    if(result.length>5001)throw Error('Maximum 5,000 rows per upload.');
    width=1;start=true;content=false;
  }
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'&&text[i+1]==='"'){i++;content=true;}
      else if(c==='"')quoted=false;
      else if(c.trim())content=true;
    }else if(c==='"'&&start){quoted=true;start=false;}
    else if(c===','){if(++width>256)throw Error('Maximum 256 CSV columns.');start=true;}
    else if(c==='\r'||c==='\n')finish();
    else{if(c.trim())content=true;start=false;}
  }
  finish();return result;
}
function checkedRows(csv,d){
  if(typeof csv!=='string'||csv.length>2000000||new TextEncoder().encode(csv).length>2000000)throw Error('Choose a CSV file up to 2 MB.');
  if(!Number.isFinite(d.utc_offset)||d.utc_offset< -12||d.utc_offset>14)throw Error('UTC offset must be between −12 and +14 hours.');
  const columns=widths(csv.replace(/^\uFEFF/,''));
  const raw=parseCSV(csv);
  if(raw.length>5000)throw Error('Maximum 5,000 rows per upload.');
  for(const ks of [timeKeys,latKeys,lonKeys,luxKeys]){
    if(!ks.some(k=>Object.hasOwn(raw[0],k)))throw Error('Missing column. Use '+ks.join(' or ')+'.');
  }
  const seen=new Map(), originals=[], sources=[];
  let lastTime=null;
  for(const [i,input] of raw.entries()){
    const r=normalizeRow(input,{utcOffset:d.utc_offset,calibrationId:d.calibration_id});
    r.id=input._row;r.device_id=d.device_id;r.dataset_ids=[d.id];
    const flags=new Set(r.flags.filter(f=>Object.hasOwn(rules,f)));
    if(columns[i+1]>columns[0])flags.add('extra_fields');
    if(columns[i+1]<columns[0])flags.add('short_record');
    if(!decimal(first(input,latKeys))||!decimal(first(input,lonKeys)))flags.add('missing_or_invalid_gps');
    if(flags.has('missing_or_invalid_gps')){r.latitude=null;r.longitude=null;}
    if(!decimal(input.lux??input.illuminance_lux)||r.lux===null&&!flags.has('invalid_lux')){
      flags.add('missing_lux');r.lux=null;
    }
    const clock=first(input,timeKeys);
    if(!r.timestamp||/[T ](?:2[4-9]|[3-9]\d):/.test(clock??'')){flags.add('invalid_time');r.timestamp=null;}
    r.mapped=!!(r.timestamp&&r.latitude!==null);
    if(r.timestamp&&lastTime&&r.timestamp<lastTime)flags.add('clock_order');
    if(r.timestamp)lastTime=r.timestamp;
    const status=String(input.status||'').trim().toUpperCase();
    if(status&&status!=='OK'){
      if(status.includes('SATURAT')||status==='OVERFLOW')flags.add('device_status_POSSIBLE_SATURATION');
      else if(/(?:^|[_ -])(?:FAIL(?:ED|URE)?|ERROR|FAULT|BROKEN|INVALID)(?:[_ -]|$)/.test(status))flags.add('sensor_failure');
      else flags.add('status_warning');
    }
    const diag=['gps_hdop','gps_satellites','gps_fix_age_ms'];
    if(diag.some(k=>!has(input[k])))flags.add('gps_diagnostics_absent');
    if(diag.some(k=>has(input[k])&&(!decimal(input[k])||Number(input[k])<0))||
       (r.satellites!==null&&!Number.isInteger(r.satellites)))flags.add('invalid_gps_diagnostics');
    for(const [key,rawValue] of [['temperature',input.temperature_c??input.temperature],['humidity',input.humidity_percent??input.humidity]]){
      if(has(rawValue)&&!decimal(rawValue)){flags.add('invalid_'+key);r[key]=null;}
      if(!has(rawValue))r[key]=null;
    }
    r.spectrum.forEach((v,i)=>{
      const rawValue=input['f'+(i+1)+'_'+[415,445,480,515,555,590,630,680][i]+'nm'];
      if(has(rawValue)&&!decimal(rawValue))flags.add('invalid_spectral_counts');
    });
    r.flags=flags;
    r.usable=r.usable&&![...flags].some(f=>rules[f][0]==='exclude');
    // Same acquisition identity as mergeObservations. Different warnings on
    // copies cannot restore a saturated reading. Distinct invalid records
    // must not collapse solely because all coordinates normalized to null.
    const key=JSON.stringify([r.timestamp,r.latitude,r.longitude,r.lux,r.temperature,r.humidity,r.radiance,r.altitude,r.spectrum,r.hdop,r.fix_age_ms,r.satellites,
      !r.mapped||r.lux===null?[first(input,timeKeys),first(input,latKeys),first(input,lonKeys),first(input,luxKeys)]:null]);
    const old=seen.get(key);
    if(old){
      old.usable=old.usable&&r.usable;
      for(const code of flags)if(code!=='clock_order')old.flags.add(code);
      r.duplicateOf=old.id;r.flags.add('duplicate');
    }else{seen.set(key,r);originals.push(r);}
    sources.push(r);
  }
  originals.sort((a,b)=>String(a.timestamp).localeCompare(String(b.timestamp)));
  for(let i=1;i<originals.length;i++){
    const a=originals[i-1],b=originals[i];
    if(a.timestamp&&a.timestamp===b.timestamp){a.flags.add('same_time');b.flags.add('same_time');}
  }
  const fixes=originals.filter(r=>r.mapped&&r.usable);
  function jump(a,b){
    const dt=seconds(a,b);
    return dt>0&&dt<=120&&meters(a,b)>Math.max(100,55*dt);
  }
  for(let i=1;i<fixes.length;i++){
    const a=fixes[i-1],b=fixes[i],c=fixes[i+1];
    if(!a.usable||!jump(a,b))continue;
    if(c&&jump(b,c)&&meters(a,c)<60){b.flags.add('gps_spike');b.usable=false;}
    else b.flags.add('gps_jump');
  }
  const unique=screenField(originals,[d],d.id);
  const eligible=unique.filter(r=>r.ambient_status==='eligible');
  for(const r of unique)if(r.ambient_status==='possible_transient')r.flags.add('possible_transient');
  for(let i=0;i<eligible.length;){
    let j=i+1;
    while(j<eligible.length&&eligible[j].lux===eligible[i].lux&&seconds(eligible[j-1],eligible[j])<=10)j++;
    if(j-i>=10&&meters(eligible[i],eligible[j-1])>=60)for(let k=i;k<j;k++)eligible[k].flags.add('fixed_lux');
    i=j;
  }
  return {eligible,unique,sources};
}

function routeSites(rows){
  const states=new Map();
  let segment=0,prev=null,previousKey='';
  for(const r of rows){
    const key=fieldCell(r);
    if(prev){
      const dt=seconds(prev,r);
      if(dt>20||dt<=0||meters(prev,r)>Math.min(90,35*dt+8))segment++;
    }
    if(!states.has(key))states.set(key,{timestamp:r.timestamp,segment});
    // A revisit to an already aggregated cell breaks the drawable run.
    else if(previousKey!==key)segment++;
    prev=r;previousKey=key;
  }
  return fieldSites(rows).map(site=>({...site,...states.get(site.key)}));
}

// A non-destructive second reading of the evidence. Each prediction is trained
// without the entire held-out block, including the target sensor reading.
function reviewEvidence(result,predictions){
 const review={version:'spatial-residual-v1',status:result.status,compared:predictions.length,threshold_log:null,cases:[],examples:[],
  method:'On withheld 100 m blocks, compare log(1 + lux) with ridge and local distance-weighted predictions. Review a reading only when both errors have the same sign, each differs by at least 1 lx, and the smaller log error exceeds both log(3) and its median plus 3.5 scaled median absolute deviations.',
  limits:'Review prompts only. Real lighting changes can produce large errors. The model neither removes rows nor certifies measurement accuracy.'};
 if(result.status!=='evaluated'||!predictions.length)return review;
 const residuals=predictions.map(p=>{
  const a=Math.log1p(p.actual),r=a-Math.log1p(p.ridge),local=a-Math.log1p(p.local);
  return {...p,gap:Math.min(Math.abs(r),Math.abs(local)),agree:r*local>0};
 });
 const med=median(residuals.map(p=>p.gap));
 const mad=median(residuals.map(p=>Math.abs(p.gap-med)));
 review.threshold_log=Math.max(Math.log(3),med+3.5*1.4826*mad);
 const candidates=residuals.filter(p=>p.agree).sort((a,b)=>b.gap-a.gap||a.row-b.row);
 review.examples=candidates.slice(0,5).map(({agree,...p})=>({...p,direction:p.actual>p.local?'brighter':'dimmer'}));
 review.cases=residuals.filter(p=>p.agree&&p.gap>review.threshold_log&&Math.min(Math.abs(p.actual-p.local),Math.abs(p.actual-p.ridge))>=1)
  .sort((a,b)=>b.gap-a.gap||a.row-b.row).map(({agree,...p})=>({...p,direction:p.actual>p.local?'brighter':'dimmer'}));
 return review;
}
function validation(rows,sites){
  // The comparison uses pairwise distances. Bound that work even on the
  // largest upload and disclose the deterministic chronological subsample.
  const input=selectEvenly(rows,900);
  const predictions=[];
  const compared=validateModel(input,p=>predictions.push(p));
  const surface=validateField(selectEvenly(sites,1200),true);
  const sampled=input.length!==rows.length;
  return {
    status:compared.status,review:reviewEvidence(compared,predictions),eligible:rows.length,evaluated_rows:input.length,sampled,
    method:'Four-fold, 100 m spatial holdout. IDW and ridge use the same supported targets.'+
      (sampled?' Uses 900 evenly spaced observations in time order.':''),
    reason:compared.reason??(compared.status==='limited_coverage'?'Too few held-out locations had nearby support.':compared.limits),
    blocks:compared.blocks,tested:compared.tested??0,coverage:compared.coverage??null,
    idw_mae_lux:compared.idw_mae_lux??null,ridge_mae_lux:compared.ridge_mae_lux??null,
    recommended:compared.status==='evaluated'?compared.recommended:null,
    surface:{...surface,available_sites:sites.length,sampled:sites.length>surface.sites,method:'Separate four-fold holdout on the outdoor map, using 20 m cell medians.'}
  };
}

function repeatCheck(rows,d,previous){
  const before=previous?getMeta(previous.dataset??{}):d;
  const missing=reason=>({status:'insufficient_data',reason,comparable_cells:0,candidates:[],dateA:null,dateB:null});
  if(!rows.length)return missing('No eligible measurements to compare.');
  if(before.device_id!==d.device_id)return missing('Select a previous survey with the same device ID.');
  if(before.calibration_id!==d.calibration_id)return missing('Select a previous survey with the same calibration reference.');
  const prior=previous?checkedRows(previous.csv,before).eligible:rows;
  const day=r=>localStamp(r,d.utc_offset).slice(0,10);
  const window=r=>Math.floor(Number(localStamp(r,d.utc_offset).slice(11,13))/2)*2;
  const dateB=day(rows.at(-1)),dateA=prior.map(day).filter(t=>t<dateB).at(-1);
  if(!dateA)return {...missing('Repeat the same 100 m area on an earlier or later date, with the same device and at least three distinct minutes per visit.'),dateB};
  const earlier=prior.filter(r=>day(r)===dateA),later=rows.filter(r=>day(r)===dateB);
  const earlierWindows=new Set(earlier.map(window));
  const windows=[...new Set(later.map(window))].filter(h=>earlierWindows.has(h));
  if(!windows.length)return {...missing('The dates lack a shared two-hour local time window.'),dateA,dateB};
  // Compare one matched window; select the one with the greatest repeat
  // coverage, independently of the size or direction of the observed shift.
  const visits=[...earlier,...later];
  const matched=windows.map(h=>{
    const result=detectChanges(visits,{dateA,dateB,filters:{utcOffset:d.utc_offset,hourStart:h,hourEnd:h+2}});
    const a=earlier.filter(r=>window(r)===h),b=later.filter(r=>window(r)===h);
    return {...result,hourStart:h,hourEnd:h+2,utcOffset:d.utc_offset,
      previous_start:a[0].timestamp,previous_end:a.at(-1).timestamp,
      current_start:b[0].timestamp,current_end:b.at(-1).timestamp};
  }).sort((a,b)=>b.comparable_cells-a.comparable_cells||b.hourStart-a.hourStart);
  return {...matched[0],limits:'Screening only. Verify device identity, calibration, mounting and weather before interpreting differences.'};
}

const directions=['north','east','south','west'];
const moves=[[1,0],[0,1],[-1,0],[0,-1]];
function recommendations(sites,exceptions,options){
  const results={
    method:'Planning points use 35% new distance coverage, 15% age, 25% variation within 240 m, 10% weak support and 15% for a mapped checkpoint or statistical recheck. Scores prioritize visits and do not estimate accuracy.',
    limits:'Planning priorities only. Check street access and safe placement in person. A candidate is not a measured location or a confidence estimate.',
    candidates:[],reason:''
  };
  if(!sites.length){results.reason='Resolve the excluded records or collect a valid time, GPS fix and lux reading before choosing a test area.';return results;}
  const step=sites.length<3?50:150;
  const candidates=[];
  const requestedTime=typeof options.now==='number'?options.now:Date.parse(options.now??'');
  const now=Number.isFinite(requestedTime)?requestedTime:Date.parse(sites.at(-1).timestamp);
  const supplied=options.places?.candidates??options.places;
  const mapped=Array.isArray(supplied)?supplied.slice(0,24):[];
  for(const p of mapped){
    if(!Number.isFinite(p?.latitude)||!Number.isFinite(p?.longitude)||Math.abs(p.latitude)>85||Math.abs(p.longitude)>180)continue;
    candidates.push({latitude:p.latitude,longitude:p.longitude,label:String(p.name||p.label||p.kind||'Mapped checkpoint').slice(0,100),kind:'checkpoint'});
  }
  for(const e of exceptions.slice(0,10)){
    candidates.push({latitude:e.latitude,longitude:e.longitude,label:'Recheck reading '+e.id,kind:'recheck'});
  }
  for(const anchor of selectEvenly(sites,28)){
    if(Math.abs(anchor.latitude)>85)continue;
    const i=sites.indexOf(anchor);
    for(let j=0;j<moves.length;j++){
      const [dy,dx]=moves[j],latitude=anchor.latitude+dy*step/111195;
      if(Math.abs(latitude)>85)continue;
      const longitude=wrap(anchor.longitude+dx*step/(111195*Math.cos(anchor.latitude*rad)));
      candidates.push({latitude,longitude,label:step+' m '+directions[j]+' of site '+(i+1),kind:'gap',anchor:i+1});
    }
  }
  const scored=[];
  for(const p of candidates){
    let nearest=Infinity,last=-Infinity,count=0,n=0,mean=0,m2=0;
    for(const s of sites){
      const d=meters(p,s);nearest=Math.min(nearest,d);
      if(d<=120){count++;last=Math.max(last,Date.parse(s.last_timestamp??s.timestamp));}
      // Use log illuminance to reduce leverage of extreme brightness.
      if(d<=240){
        const v=Math.log1p(s.value),delta=v-mean;
        mean+=delta/(++n);m2+=delta*(v-mean);
      }
    }
    if((p.kind==='checkpoint'&&nearest>50)||(p.kind==='gap'&&nearest<step*.45))continue;
    const age=Number.isFinite(last)?Math.min(1,Math.max(0,(now-last)/(30*86400000))):1;
    const spread=n>=3?Math.min(1,Math.sqrt(Math.max(0,m2/n))/Math.log(5)):0;
    const reason=p.kind==='recheck'?'Unusual reading':p.kind==='checkpoint'?'Mapped checkpoint':
      nearest>120?'Coverage gap':count<3?'Weak local support':age===1?'Older coverage':'Check local variation';
    const gap=Math.round(nearest);
    const action=p.kind==='recheck'?'Repeat this unusual lux reading with a stationary meter. Log passing vehicles and compare with adjacent sites.':
      p.kind==='checkpoint'?'Check the mapped feature on foot and compare with the closest sampled cell, '+gap+' m away.':
      'The nearest sampled cell is '+gap+' m away. '+(count<3?'Collect at least three nearby readings in distinct 20 m cells.':'Repeat at a comparable hour, then compare against the '+count+' nearby cells.');
    scored.push({...p,reason,action,nearest_m:nearest,support_cells:count,last_measured:Number.isFinite(last)?new Date(last).toISOString():null,
      context:.15*age+.25*spread+.10*(count<3?1:0)+.15*(p.kind==='gap'?0:1)});
  }
  // Reserve one feasible slot per type before filling the remaining places.
  // This preserves a practical retest even when all gaps outrank rechecks.
  const selected=results.candidates;
  const categories=new Set(scored.map(p=>p.kind));
  while(selected.length<8){
    let best=null,priority=-1;
    // Preserve mapped alternatives, when several features are
    // available. Fill any unused slots with the best remaining prospects.
    const wantsMapped=categories.size===0&&selected.filter(p=>p.kind==='checkpoint').length<3;
    const canMap=wantsMapped&&scored.some(p=>p.kind==='checkpoint'&&selected.every(q=>meters(q,p)>=step*.8));
    const newAnchor=sites.length>8&&selected.some(c=>c.kind==='gap');
    const hasUnvisited=newAnchor&&scored.some(p=>p.kind==='gap'&&selected.every(q=>q.anchor!==p.anchor&&meters(q,p)>=step*.8));
    for(const p of scored){
      if(categories.size&&!categories.has(p.kind))continue;
      if(canMap&&p.kind!=='checkpoint')continue;
      if(hasUnvisited&&p.kind==='gap'&&selected.some(q=>q.anchor===p.anchor))continue;
      const spacing=selected.reduce((v,q)=>Math.min(v,meters(q,p)),Infinity);
      if(spacing<step*.8)continue;
      const gain=Math.min(spacing,p.nearest_m);
      const score=p.context+.35*gain/(gain+step);
      if(score>priority+1e-9){priority=score;best=p;}
    }
    if(!best){if(categories.size){categories.clear();continue;}break;}
    const {context,...fields}=best;
    categories.delete(best.kind);selected.push({...fields,score:Math.round(100*priority)});
  }
  selected.sort((a,b)=>b.score-a.score).forEach((c,i)=>c.rank=i+1);
  results.method+=' The shortlist reserves space for up to three mapped checkpoints and a statistical recheck when available. Age is relative to '+(Number.isFinite(requestedTime)?'the supplied evaluation time.':'the latest eligible measurement.');
  results.reason=!selected.length?'No suitable nearby survey areas were found.':sites.length<3?
    'Sparse coverage. Start by collecting more distinct samples near the existing readings.':'Check these areas against the ground survey and verify public access.';
  return results;
}

// Returns JSON-compatible data. Every record has exactly one disposition;
// flags can overlap, so issue counts must never be summed as excluded rows.
export function auditField(csv,dataset={},options={}){
  const d=getMeta(dataset);
  const {unique,eligible,sources}=checkedRows(csv,d);
  // The existing anomaly detector uses UTC+08 acquisition buckets. Offset
  // timestamps for bucketing only and restore the real UTC values in output.
  const adjusted=d.utc_offset===8?eligible:eligible.map(r=>({...r,timestamp:localStamp(r,d.utc_offset-8)}));
  const unusual=anomalies(adjusted,'lux').map(a=>({...a,timestamp:sources[a.id-2].timestamp}));
  const shifted=new Set(unusual.map(o=>o.id));
  const dispositions=new Map();
  for(const r of unique){
    if(shifted.has(r.id))r.flags.add('unusual_lux');
    dispositions.set(r.id,r.ambient_status==='eligible'?'eligible':r.ambient_status==='possible_transient'?'transient':'excluded');
  }
  const flags=new Map();
  let review=0;
  const rows=sources.map(r=>{
    const codes=[...r.flags];
    for(const code of codes)flags.set(code,(flags.get(code)??0)+1);
    const status=dispositions.get(r.id)??'duplicate';
    if(status==='eligible'&&codes.some(c=>rules[c][0]==='review'))review++;
    return {row:r.id,timestamp:r.timestamp,latitude:r.latitude,longitude:r.longitude,lux:r.lux,status,flags:codes,duplicateOf:r.duplicateOf??null};
  });
  const issues=[...flags].map(([code,count])=>{
    const [severity,label,action]=rules[code];
    return {code,count,severity,label,action};
  });
  const severityOrder={exclude:0,review:1,info:2};
  issues.sort((a,b)=>severityOrder[a.severity]-severityOrder[b.severity]||b.count-a.count||a.code.localeCompare(b.code));
  const sites=routeSites(eligible);
  const transients=unique.filter(r=>r.ambient_status==='possible_transient').length;
  const quality={total:sources.length,unique:unique.length,mapped:sources.filter(r=>r.mapped).length,eligible:eligible.length,
    duplicates:sources.length-unique.length,excluded:unique.length-eligible.length-transients,transients,
    calibrated:!!d.calibration_id,review,sites:sites.length};
  quality.assessment=eligible.length?eligible.length+' of '+quality.total+' rows support the survey across '+sites.length+' sampled '+(sites.length===1?'cell.':'cells.')+
    (review?' Review '+review+' retained '+(review===1?'observation.':'observations.'):'')+
    (d.calibration_id?' A calibration reference was supplied. Independent verification is still needed.':' No calibration reference was supplied.'):
    'No usable light measurements. Review the source records before testing this area again.';
  // Repeated visits count once for spatial support and use their most
  // recent timestamp for age, while route order stays at the first visit.
  const latest=new Map(eligible.map(r=>[fieldCell(r),r.timestamp]));
  for(const s of sites)s.last_timestamp=latest.get(s.key);
  return {version:'field-audit-1',engine:ENGINE_VERSION,quality,issues,rows,sites,
    environment:{lux:summarize(eligible,'lux'),temperature:summarize(eligible,'temperature'),humidity:summarize(eligible,'humidity')},
    anomalies:unusual,validation:validation(eligible,sites),changes:repeatCheck(eligible,d,options.previous),
    next:recommendations(sites,unusual,options)};
}
