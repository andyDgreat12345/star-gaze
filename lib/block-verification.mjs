import {createHash} from 'node:crypto';
import {distance,filterRows,median,normalizeRow,parseCSV,timestampISO} from './science.mjs';
import {fieldSites,fieldIndex,fieldGrid,screenField,FIELD_METHOD} from './field-gradient.mjs';
import {mergeObservations} from './observation-merge.mjs';

export const hash=value=>createHash('sha256').update(value).digest('hex');
export const referenceColumns=['checkpoint_id','timestamp','latitude','longitude','lux','meter_id','calibration_ref','height_m','orientation'];
export const checkpointKinds=['Road edge','Entrance','Pedestrian plaza','Residential street','Pedestrian walkway','Pedestrian crossing','Street vicinity','Other outdoor location'];
export function textValue(value,name,max=120){
 if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw Error('Enter a valid '+name+' (up to '+max+' characters).');
 return value.trim();
}
function number(value,name,min,max){
 if(!['number','string'].includes(typeof value)||String(value).trim()===''||!Number.isFinite(Number(value))||Number(value)<min||Number(value)>max)throw Error('Invalid '+name+'.');
 return Number(value);
}
function point(p){return {latitude:number(p.latitude,'latitude',-85,85),longitude:number(p.longitude,'longitude',-180,180)};}
function absoluteTime(text){
 if(typeof text!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(text)||!timestampISO(text))throw Error('Use a timestamp with seconds and a time zone.');
 return timestampISO(text);
}
export function campaignRows(dataset,csv){
 if(dataset.source_type!=='field_sensor')throw Error('Choose a field sensor campaign.');
 const parsed=parseCSV(csv).map(raw=>({...normalizeRow(raw,{utcOffset:dataset.utc_offset,calibrationId:dataset.calibration_id}),device_id:dataset.device_id,dataset_ids:[dataset.id]}));
 return screenField(mergeObservations(parsed),[dataset],dataset.id);
}
export function freezeBlock(dataset,csv,input,now=new Date().toISOString()){
 const center=point(input.center),radius=number(input.radius_m,'block radius in metres',50,1000);
 const date=textValue(input.date,'survey date',10);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!timestampISO(date+'T00:00:00Z'))throw Error('Choose a valid survey date.');
 const start=number(input.hourStart??0,'start hour',0,23),end=number(input.hourEnd??24,'end hour',0,24);
 if(start===end)throw Error('Choose a nonempty time window.');
 const range=input.range??'area';if(!['street','area'].includes(range))throw Error('Unknown coverage mode.');
 const filters={date,hourStart:start,hourEnd:end,utcOffset:8,includeFlagged:false};
 const eligible=filterRows(campaignRows(dataset,csv),filters).filter(r=>r.ambient_status==='eligible');
 const sites=fieldSites(eligible),local=sites.filter(s=>distance(s,center)<=radius+242);
 if(!local.length)throw Error('This block has no field support for the selected date and hours.');
 const index=fieldIndex(local,range==='area'),ids=new Set();
 if(!Array.isArray(input.checkpoints)||input.checkpoints.length<1||input.checkpoints.length>40)throw Error('Place between 1 and 40 outdoor checkpoints.');
 const checkpoints=input.checkpoints.map(p=>{
  const id=textValue(p.id,'checkpoint ID',32);
  if(!/^[A-Za-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Checkpoint IDs must be unique letters, numbers, dashes or underscores.');
  ids.add(id);const location=point(p);
  if(distance(location,center)>radius)throw Error(id+' lies outside the selected block.');
  if(!checkpointKinds.includes(p.kind))throw Error('Choose an outdoor site type for '+id+'.');
  const prediction=index.estimate(location);
  const reach=prediction.support_class==='street'?120:240;
  const passTimes=[...new Set(eligible.filter(r=>distance(location,r)<=reach).map(r=>Date.parse(r.timestamp)))].sort((a,b)=>a-b);
  return {id,label:textValue(p.label,'checkpoint label',80),kind:p.kind,...location,prediction,pass_times_utc:passTimes.map(t=>new Date(t).toISOString())};
 });
 const coordinates=new Set(checkpoints.map(p=>[p.latitude.toFixed(5),p.longitude.toFixed(5)].join(',')));
 if(coordinates.size!==checkpoints.length)throw Error('Choose distinct checkpoint locations.');
 const cells=fieldGrid(local,range==='area').filter(f=>distance(f.properties,center)<=radius);
 const frozen={schema:1,method:FIELD_METHOD,frozen_at:now,name:textValue(input.name,'block name',100),center,radius_m:radius,range,filters,
  campaign:{id:dataset.id,name:dataset.name,device_id:dataset.device_id,calibration_ref:dataset.calibration_id??null,csv_sha256:hash(csv),source_utc_offset:dataset.utc_offset},
  acquisition:{mount_height_m:number(input.mount_height_m,'survey mounting height',.05,10),mount_orientation:'upward_horizontal',mount_record:textValue(input.mount_record,'mounting record',180)},
  matching:{position_m:15,time_minutes:15,height_difference_m:.25,tolerance_lx:number(input.tolerance_lx,'revisit tolerance in lux',.01,200000)},
  baseline_lux:median(sites.map(s=>s.value)),checkpoints,cells};
 return {frozen,digest:hash(JSON.stringify(frozen))};
}

function parseColumns(csv,columns){
 const rows=parseCSV(csv);
 if(!columns.every(c=>Object.hasOwn(rows[0],c)))throw Error('Required CSV columns: '+columns.join(', '));
 if(rows.length>5000)throw Error('Use at most 5,000 rows per import.');
 return rows;
}
export function importReferences(frozen,csv,existing=[]){
 const known=new Map(frozen.checkpoints.map(c=>[c.id,c])),records=new Map(existing.map(r=>[r.key,r]));
 for(const r of parseColumns(csv,referenceColumns)){
  try{
   const c=known.get(r.checkpoint_id.trim());if(!c)throw Error('Unknown checkpoint ID.');
   const record={checkpoint_id:c.id,timestamp:absoluteTime(r.timestamp.trim()),...point(r),lux:number(r.lux,'lux',0,200000),meter_id:textValue(r.meter_id,'reference meter ID'),calibration_ref:textValue(r.calibration_ref,'calibration reference'),height_m:number(r.height_m,'meter height',.05,10),orientation:textValue(r.orientation,'orientation')};
   if(record.meter_id.toLowerCase()===frozen.campaign.device_id.toLowerCase())throw Error('The reference meter must be independent of the survey device.');
   const key=JSON.stringify([c.id,record.timestamp,record.meter_id]);
   const previous=records.get(key);
   if(previous&&JSON.stringify(previous.reading)!==JSON.stringify(record))throw Error('A conflicting observation exists for this checkpoint, meter and timestamp.');
   if(previous)continue;
   const offset=distance(c,record);
   const timeGap=c.pass_times_utc.reduce((m,v)=>Math.min(m,Math.abs(Date.parse(v)-Date.parse(record.timestamp))/60000),Infinity);
   const reasons=[];
   if(offset>frozen.matching.position_m)reasons.push('Outside checkpoint radius');
   if(timeGap>frozen.matching.time_minutes)reasons.push('Outside local drive time');
   if(record.orientation.toLowerCase()!=='upward_horizontal')reasons.push('Orientation differs');
   if(Math.abs(record.height_m-frozen.acquisition.mount_height_m)>frozen.matching.height_difference_m)reasons.push('Meter height differs');
   if(!c.prediction.supported)reasons.push('No frozen prediction');
   records.set(key,{key,reading:record,offset_m:offset,time_gap_minutes:Number.isFinite(timeGap)?timeGap:null,reasons});
  }catch(e){throw Error('Reference row '+r._row+'. '+e.message);}
 }
 if(records.size>10000)throw Error('This block already contains the maximum number of reference records.');
 return [...records.values()];
}
function stats(checkpoints){
 const n=checkpoints.length;
 return {count:n,mae_lx:n?checkpoints.reduce((s,c)=>s+Math.abs(c.error_lx),0)/n:null,bias_lx:n?checkpoints.reduce((s,c)=>s+c.error_lx,0)/n:null,baseline_mae_lx:n?checkpoints.reduce((s,c)=>s+c.baseline_absolute_error_lx,0)/n:null};
}
export function blockReport(frozen,records){
 const points=frozen.checkpoints.map(c=>{
  const all=records.filter(r=>r.reading.checkpoint_id===c.id),matching=all.filter(r=>!r.reasons.length);
  const ref=median(matching.map(r=>r.reading.lux)),pred=c.prediction;
  return {id:c.id,label:c.label,kind:c.kind,latitude:c.latitude,longitude:c.longitude,support:pred.support_class??'unsupported',predicted_lx:pred.value??null,reference_lx:ref,error_lx:ref===null?null:pred.value-ref,baseline_absolute_error_lx:ref===null?null:Math.abs(frozen.baseline_lux-ref),accepted:matching.length,excluded:all.length-matching.length,status:!pred.supported?'No model support':ref!==null?'Checked':all.length?'Needs comparable reading':'Unverified'};
 });
 const checked=points.filter(c=>c.error_lx!==null);
 const classes=Object.fromEntries(['street','frontage','perimeter'].map(k=>[k,stats(checked.filter(p=>p.support===k))]));
 const visits=points.map(p=>{
  const error=p.error_lx===null?0:Math.abs(p.error_lx),tol=frozen.matching.tolerance_lx;
  if(p.error_lx!==null&&error>tol)return {...p,priority:1,reason:'Repeat large discrepancy',detail:'Absolute error exceeds the frozen '+tol+' lx tolerance.'};
  if(p.status==='Needs comparable reading')return {...p,priority:2,reason:'Repeat reference measurement',detail:'The previous reference missed a matching rule.'};
  if(p.status==='No model support')return {...p,priority:3,reason:'Extend the drive',detail:'Collect ground readings around this checkpoint.'};
  if(p.status==='Unverified')return {...p,priority:4,reason:'Collect first reference',detail:classes[p.support]?.mae_lx>tol?'Other checked sites with this support have large errors.':'This prediction still needs an independent reading.'};
  return {...p,priority:5,reason:'Routine repeat',detail:'Current matched error is within the chosen tolerance.'};
 }).sort((a,b)=>a.priority-b.priority||(a.priority===4?(classes[b.support]?.mae_lx??0)-(classes[a.support]?.mae_lx??0):Math.abs(b.error_lx??0)-Math.abs(a.error_lx??0))||a.id.localeCompare(b.id));
 return {points,overall:stats(checked),classes,visits,records:records.length,excluded:records.filter(r=>r.reasons.length).length,error_definition:'Prediction minus independent reference; each checked site contributes one median.'};
}
export function parkedTest(sensorCSV,labelCSV,offset=8){
 offset=number(offset,'sensor UTC offset',-12,14);
 const source={id:'parked',source_type:'field_sensor',device_id:'parked-test',utc_offset:offset};
 const rows=campaignRows(source,sensorCSV).filter(r=>r.usable&&Number.isFinite(r.lux)).sort((a,b)=>Date.parse(a.timestamp)-Date.parse(b.timestamp));
 if(!rows.length)throw Error('The parked test needs timestamped usable lux and GPS readings.');
 const labels=parseColumns(labelCSV,['start','end','state']).map(r=>{
  const start=absoluteTime(r.start),end=absoluteTime(r.end),state=r.state.trim().toLowerCase();
  if(!['on','off'].includes(state)||end<=start)throw Error('Invalid headlight interval on row '+r._row+'.');
  return {start,end,state};
 }).sort((a,b)=>a.start.localeCompare(b.start));
 if(!labels.some(l=>l.state==='on')||!labels.some(l=>l.state==='off'))throw Error('Label both headlight-on and headlight-off windows.');
 for(let i=1;i<labels.length;i++)if(labels[i].start<labels[i-1].end)throw Error('Headlight windows overlap.');
 const times=rows.map(r=>Date.parse(r.timestamp));
 const events=labels.map(l=>{
  const a=Date.parse(l.start),b=Date.parse(l.end);
  function lowerBound(t){let lo=0,hi=times.length;while(lo<hi){const mid=(lo+hi)>>>1;if(times[mid]<t)lo=mid+1;else hi=mid;}return lo;}
  const first=lowerBound(a),end=lowerBound(b),slice=rows.slice(first,end);
  const observed=slice.map(r=>Date.parse(r.timestamp));
  const context=times.slice(Math.max(0,first-2),end+2);
  const covered=observed.length>0&&first>=2&&end+2<=times.length&&observed[0]-a<=6000&&b-observed.at(-1)<=6000&&context.every((t,i)=>!i||(t>context[i-1]&&t-context[i-1]<=6000));
  const flagged=slice.filter(r=>r.ambient_status==='possible_transient').length;
  return {...l,samples:slice.length,flagged,median_lx:median(slice.map(r=>r.lux)),outcome:!covered?'unscored':l.state==='on'?(flagged?'detected':'missed'):(flagged?'false_alarm':'clear')};
 });
 let j=0;
 const labeled=rows.filter((r,i)=>{
  while(j<labels.length&&times[i]>=Date.parse(labels[j].end))j++;
  return j<labels.length&&times[i]>=Date.parse(labels[j].start);
 });
 if(!labeled.length)throw Error('No sensor readings overlap the labeled intervals.');
 const center={latitude:median(labeled.map(r=>r.latitude)),longitude:median(labeled.map(r=>r.longitude))};
 if(labeled.some(r=>distance(r,center)>15))throw Error('The labeled track moves beyond 15 m. Use a parked recording.');
 const counts=Object.fromEntries(['detected','missed','false_alarm','clear','unscored'].map(k=>[k,events.filter(e=>e.outcome===k).length]));
 return {unit:'labeled interval',sensor_sha256:hash(sensorCSV),labels_sha256:hash(labelCSV),events,counts,parked_center:center};
}
