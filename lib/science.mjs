export const ENGINE_VERSION = 'stargaze-1.1.0';
export const METRICS = {
  lux: {label:'Illuminance',unit:'lx',digits:3},
  blue_share: {label:'Blue channel share · uncalibrated',unit:'%',digits:1},
  temperature: {label:'Temperature',unit:'°C',digits:1},
  humidity: {label:'Relative humidity',unit:'%',digits:1},
  radiance: {label:'Satellite radiance',unit:'nW/cm²/sr',digits:2},
};
const num = x => x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x);
export function parseCSV(text) {
  text=String(text).replace(/^\uFEFF/,'');
  const rows=[]; let row=[],field='',quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(quoted){ if(c==='"'&&text[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c; }
    else if(c==='"'&&!field)quoted=true;
    else if(c===','){row.push(field);field='';}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(x=>x.trim()))rows.push(row);row=[];field='';}
    else field+=c;
  }
  if(quoted)throw Error('Unclosed quoted CSV field.');
  row.push(field);if(row.some(x=>x.trim()))rows.push(row);
  if(rows.length<2)throw Error('The CSV needs a header and at least one data row.');
  const headers=rows.shift().map(x=>x.trim().toLowerCase().replace(/\s+/g,'_'));
  if(new Set(headers).size!==headers.length)throw Error('Duplicate CSV column names.');
  return rows.map((r,i)=>({...Object.fromEntries(headers.map((h,j)=>[h,r[j]??''])),_row:i+2}));
}
export function timestampISO(value, offset=8) {
  if(!value)return null;
  const s=String(value).trim().replace(' ','T');
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$/.test(s))return null;
  const [year,month,day]=s.slice(0,10).split('-').map(Number);
  if(month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate())return null;
  const suffix= /(?:Z|[+-]\d{2}:\d{2})$/.test(s)?'':`${offset<0?'-':'+'}${String(Math.floor(Math.abs(offset))).padStart(2,'0')}:${String(Math.round(Math.abs(offset)%1*60)).padStart(2,'0')}`;
  const d=new Date(s+suffix);return Number.isFinite(+d)?d.toISOString():null;
}
const excludedAcquisitionFlags=new Set(['poor_gps_geometry','stale_gps','few_satellites','possible_spectral_saturation','device_status_POSSIBLE_SATURATION']);
export const passesAcquisitionQC=flags=>!flags.some(flag=>excludedAcquisitionFlags.has(flag));
export function normalizeRow(raw, meta={}) {
  const first=(...keys)=>{for(const k of keys)if(raw[k]!=null&&raw[k]!=='')return raw[k];return null;};
  const flags=[];
  const latitude=num(first('latitude','lat')),longitude=num(first('longitude','lon','lng'));
  const validCoordinates=latitude!==null&&longitude!==null&&Math.abs(latitude)<=90&&Math.abs(longitude)<=180&&!(latitude===0&&longitude===0);
  if(!validCoordinates)flags.push('missing_or_invalid_gps');
  const timestamp=timestampISO(first('local_timestamp','timestamp','datetime'),meta.utcOffset??8);
  if(!timestamp)flags.push('invalid_time');
  const hdop=num(raw.gps_hdop),fix_age_ms=num(raw.gps_fix_age_ms),satellites=num(raw.gps_satellites);
  if(hdop!==null&&hdop>5)flags.push('poor_gps_geometry');
  if(fix_age_ms!==null&&fix_age_ms>2000)flags.push('stale_gps');
  if(satellites!==null&&satellites<4)flags.push('few_satellites');
  const readMetric=(v,min,max,label)=>{const n=num(v);if(n!==null&&(n<min||n>max)){flags.push('invalid_'+label);return null;}return n;};
  const lux=readMetric(raw.lux??raw.illuminance_lux,0,200000,'lux');
  const temperature=readMetric(raw.temperature_c??raw.temperature,-60,85,'temperature');
  const humidity=readMetric(raw.humidity_percent??raw.humidity,0,100,'humidity');
  const radiance=readMetric(raw.radiance_nw_cm2_sr??raw.radiance,0,1e8,'radiance');
  const spectrum=[415,445,480,515,555,590,630,680].map((nm,i)=>num(raw[`f${i+1}_${nm}nm`]));
  if(spectrum.some(x=>x!==null&&x<0))flags.push('invalid_spectral_counts');
  if(spectrum.some(x=>x!==null&&x>=65535))flags.push('possible_spectral_saturation');
  if(!meta.calibrationId)flags.push('calibration_undocumented');
  if(raw.status&&raw.status!=='OK')flags.push('device_status_'+String(raw.status).slice(0,30));
  const sum=spectrum.every(x=>x!==null&&x>=0)?spectrum.reduce((a,b)=>a+b,0):0;
  const blue_share=sum>0?100*(spectrum[0]+spectrum[1]+spectrum[2])/sum:null;
  const mapped=validCoordinates&&!!timestamp;
  const usable=mapped&&passesAcquisitionQC(flags);
  return {timestamp,latitude:validCoordinates?latitude:null,longitude:validCoordinates?longitude:null,lux,temperature,humidity,radiance,blue_share,spectrum,hdop,fix_age_ms,satellites,altitude:num(raw.gps_altitude_m??raw.altitude),flags,mapped,usable,raw};
}
export function fingerprint(row,device='unspecified') {
  // Device identity + original acquisition fields. Excludes filename and derived QC.
  const { _row,...raw }=row.raw;
  return JSON.stringify([device,row.timestamp,row.latitude,row.longitude,...['lux','temperature','humidity','radiance'].map(k=>row[k]),row.altitude,row.spectrum,row.hdop,row.fix_age_ms,row.satellites,row.raw.status??null]);
}
export const median = a => {if(!a.length)return null;const s=[...a].sort((x,y)=>x-y);const m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;};
export function distance(a,b) {
  const rad=Math.PI/180,dy=(a.latitude-b.latitude)*111195,dx=(a.longitude-b.longitude)*111195*Math.cos((a.latitude+b.latitude)/2*rad);return Math.hypot(dx,dy);
}
export function filterRows(rows,f={}) {
  const offset=Number(f.utcOffset??8),start=Number(f.hourStart??0),end=Number(f.hourEnd??24);
  return rows.filter(r=>{
    if(!r.mapped||(!f.includeFlagged&&!r.usable))return false;
    if(f.dataset&&r.dataset_id!==f.dataset&&!(r.dataset_ids??[]).includes(f.dataset))return false;
    const local=new Date(+new Date(r.timestamp)+offset*3600000),date=local.toISOString().slice(0,10),hour=local.getUTCHours()+local.getUTCMinutes()/60;
    return (!f.date||date===f.date)&&(start<=end?hour>=start&&hour<end:hour>=start||hour<end);
  });
}
export function summarize(rows,metric='lux') {
  const vals=rows.map(r=>r[metric]).filter(Number.isFinite);
  return {count:vals.length,min:vals.length?Math.min(...vals):null,max:vals.length?Math.max(...vals):null,median:median(vals),mean:vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null};
}
export function siteKey(r,meters=20) {
  return `${Math.floor(r.latitude*111195/meters)},${Math.floor(r.longitude*111195*Math.cos(r.latitude*Math.PI/180)/meters)}`;
}
export function estimateAt(rows,point,metric='lux',radius=120) {
  const nearby=rows.filter(r=>Number.isFinite(r[metric])&&r.usable).map(r=>({r,d:distance(r,point)})).filter(x=>x.d<=radius).sort((a,b)=>a.d-b.d);
  const sites=new Map();
  for(const x of nearby){const k=siteKey(x.r);if(!sites.has(k))sites.set(k,[]);sites.get(k).push(x);}
  if(sites.size<3||!nearby.length||nearby[0].d>60)return {supported:false,reason:'Needs three distinct 20 m sampling cells within 120 m, and a sample within 60 m.',sites:sites.size};
  const supports=[...sites.values()].map(g=>({value:median(g.map(x=>x.r[metric])),d:median(g.map(x=>x.d))}));
  const weights=supports.map(x=>1/Math.max(x.d,5)**2),sw=weights.reduce((a,b)=>a+b,0),value=supports.reduce((s,x,i)=>s+x.value*weights[i],0)/sw;
  const spread=Math.sqrt(supports.reduce((s,x,i)=>s+weights[i]*(x.value-value)**2,0)/sw);
  return {supported:true,value,spread,sites:supports.length,samples:nearby.length,nearest_m:nearby[0].d,method:'IDW · 20 m site aggregation',support:'local estimate; spread is not a confidence interval'};
}
export function gridSurface(rows,metric='lux') {
  const candidates=new Map();
  // Candidate grid cells stay close to observations; no city-wide extrapolation.
  for(const r of rows.filter(r=>r.usable&&Number.isFinite(r[metric]))) {
    const latStep=30/111195,lonStep=30/(111195*Math.cos(r.latitude*Math.PI/180));
    const iy=Math.floor(r.latitude/latStep),ix=Math.floor(r.longitude/lonStep);
    for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
      const p={latitude:(iy+y+.5)*latStep,longitude:(ix+x+.5)*lonStep};candidates.set(`${iy+y},${ix+x}`,p);
    }
    if(candidates.size>2500)break;
  }
  return [...candidates.values()].map(p=>({...p,...estimateAt(rows,p,metric)})).filter(p=>p.supported);
}
export function anomalies(rows,metric='lux') {
  const buckets=new Map();
  for(const r of rows.filter(r=>r.usable&&Number.isFinite(r[metric]))) {
    const local=new Date(+new Date(r.timestamp)+8*3600000);
    const k=siteKey(r,100)+'-'+local.toISOString().slice(0,10)+'-'+Math.floor(local.getUTCHours()/2);if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(r);
  }
  const found=[];
  for(const group of buckets.values()){
    if(group.length<8)continue;
    const transform=x=>metric==='lux'?Math.log1p(x):x;
    const m=median(group.map(r=>transform(r[metric]))),mad=median(group.map(r=>Math.abs(transform(r[metric])-m)));
    if(!mad||mad<.01)continue;
    for(const r of group){const score=Math.abs(transform(r[metric])-m)/(1.4826*mad);if(score>4)found.push({id:r.id,timestamp:r.timestamp,latitude:r.latitude,longitude:r.longitude,value:r[metric],score,reason:'Unusual within this 100 m / 2 hour bucket; inspect before interpreting.'});}
  }
  return found.sort((a,b)=>b.score-a.score).slice(0,30);
}
function features(r,c) {
  const x=(r.longitude-c.lon)*102,y=(r.latitude-c.lat)*111,t=new Date(r.timestamp),h=(t.getUTCHours()+8+t.getUTCMinutes()/60)*Math.PI/12;
  return [1,x,y,x*x,y*y,x*y,Math.sin(h),Math.cos(h),((r.temperature??c.temp)-c.temp)/10,((r.humidity??c.hum)-c.hum)/30];
}
function solve(A,b) {
  A=A.map((r,i)=>[...r,b[i]]);const n=b.length;
  for(let i=0;i<n;i++){let p=i;for(let j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[p][i]))p=j;[A[i],A[p]]=[A[p],A[i]];if(Math.abs(A[i][i])<1e-10)return null;const d=A[i][i];for(let k=i;k<=n;k++)A[i][k]/=d;for(let j=0;j<n;j++)if(j!==i){const f=A[j][i];for(let k=i;k<=n;k++)A[j][k]-=f*A[i][k];}}
  return A.map(r=>r[n]);
}
export function trainRidge(rows) {
  if(rows.length<30)return null;
  const c={lat:median(rows.map(r=>r.latitude)),lon:median(rows.map(r=>r.longitude)),temp:median(rows.map(r=>r.temperature).filter(Number.isFinite))??25,hum:median(rows.map(r=>r.humidity).filter(Number.isFinite))??50};
  const n=10,A=Array.from({length:n},()=>Array(n).fill(0)),b=Array(n).fill(0),density=new Map();
  for(const r of rows){const k=siteKey(r,20);density.set(k,(density.get(k)??0)+1);}
  for(const r of rows){const f=features(r,c),target=Math.log1p(r.lux),w=1/density.get(siteKey(r,20));for(let i=0;i<n;i++){b[i]+=w*f[i]*target;for(let j=0;j<n;j++)A[i][j]+=w*f[i]*f[j];}}
  for(let i=1;i<n;i++)A[i][i]+=2;
  const coefficients=solve(A,b);return coefficients?{type:'ridge-log-lux-v1',center:c,coefficients,training_rows:rows.length}:null;
}
export function predictRidge(model,row){return Math.max(0,Math.expm1(Math.min(14,features(row,model.center).reduce((s,v,i)=>s+v*model.coefficients[i],0))));}
export function validateModel(rows,observe=null) {
  const eligible=rows.filter(r=>r.usable&&Number.isFinite(r.lux));
  const blocks=new Map();for(const r of eligible){const k=siteKey(r,100);if(!blocks.has(k))blocks.set(k,blocks.size%4);}
  if(blocks.size<8||eligible.length<80)return {status:'insufficient_data',reason:'Needs at least 80 usable lux observations across eight 100 m spatial blocks.',eligible:eligible.length,blocks:blocks.size,engine:ENGINE_VERSION};
  let errors=[];
  for(let fold=0;fold<4;fold++){
    const train=eligible.filter(r=>blocks.get(siteKey(r,100))!==fold),test=eligible.filter(r=>blocks.get(siteKey(r,100))===fold),model=trainRidge(train);
    if(!model)continue;
    // Only evaluate both models on the same geographically supported targets.
    for(const r of test){
      const baseline=estimateAt(train,r,'lux');
      if(baseline.supported){
        // Target-site weather is withheld too: fill context from training sites only.
        const temp=estimateAt(train,r,'temperature'),hum=estimateAt(train,r,'humidity');
        const input={...r,temperature:temp.supported?temp.value:model.center.temp,humidity:hum.supported?hum.value:model.center.hum};
        const fitted=predictRidge(model,input);
        errors.push({baseline:Math.abs(baseline.value-r.lux),ridge:Math.abs(fitted-r.lux)});
        if(typeof observe==='function')observe({row:r.id,fold,actual:r.lux,ridge:fitted,local:baseline.value,neighbors:baseline.sites});
      }
    }
  }
  const n=errors.length,baseline=n?errors.reduce((s,e)=>s+e.baseline,0)/n:null,ridge=n?errors.reduce((s,e)=>s+e.ridge,0)/n:null;
  const adequate=n>=40&&n/eligible.length>=.2;
  return {status:adequate?'evaluated':'limited_coverage',engine:ENGINE_VERSION,method:'4-fold spatial block holdout (100 m); shared supported targets',eligible:eligible.length,tested:n,coverage:n/eligible.length,blocks:blocks.size,idw_mae_lux:baseline,ridge_mae_lux:ridge,recommended:adequate&&ridge<baseline*.9?'ridge_candidate':'idw_baseline',model:trainRidge(eligible),limits:'Same-campaign spatial validation only. Not proof of future-night performance or a calibrated uncertainty interval.'};
}
