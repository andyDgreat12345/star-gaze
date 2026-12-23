// Numeric science pixels. GIBS visualization colors are never used here.
import saved from '../data/government/modis-shenzhen-aug2026.json' with {type:'json'};
import savedMeta from '../data/government/modis-shenzhen-aug2026.meta.json' with {type:'json'};
const R=6371007.181,DAY=86400000,rad=Math.PI/180;
export const SATELLITE_LAYERS={
 numeric_surface_day:{label:'Numeric MODIS surface temperature · day',numeric:true,phase:'day',unit:'°C',note:'Quality-screened 8-day composite · 1 km nominal surface temperature.'},
 numeric_surface_night:{label:'Numeric MODIS surface temperature · night',numeric:true,phase:'night',unit:'°C',note:'Quality-screened 8-day composite · 1 km nominal surface temperature.'}
};
export function calendarDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw Error('Choose a valid acquisition date.');
 const ms=Date.parse(value+'T00:00:00Z');if(!Number.isFinite(ms)||new Date(ms).toISOString().slice(0,10)!==value)throw Error('Choose a valid acquisition date.');return ms;
}
export function compositePeriod(date){
 const ms=calendarDate(date),year=date.slice(0,4),startYear=Date.parse(year+'-01-01T00:00:00Z'),doy=1+Math.floor((ms-startYear)/DAY),startDoy=1+8*Math.floor((doy-1)/8),start=startYear+(startDoy-1)*DAY;
 return {modis_date:`A${year}${String(startDoy).padStart(3,'0')}`,start:new Date(start).toISOString().slice(0,10),end:new Date(Math.min(start+7*DAY,Date.parse(year+'-12-31T00:00:00Z'))).toISOString().slice(0,10)};
}
const lonlat=(x,y)=>[x/(R*Math.cos(y/R))/rad,y/R/rad];
export function satelliteQA(qc,raw){
 if(!Number.isInteger(raw)||raw===0)return {accepted:false,status:'missing',reason:'No retrieved LST value.'};
 if(raw<7500||raw>65535||!Number.isInteger(qc)||qc<0||qc>255)return {accepted:false,status:'quality_rejected',reason:'Invalid raw value or missing quality flag.'};
 const mandatory=qc&3,data_quality=(qc>>2)&3,emissivity_error=(qc>>4)&3,lst_error=(qc>>6)&3;
 const accepted=mandatory===0&&data_quality===0&&emissivity_error===0&&lst_error===0;
 return {mandatory,data_quality,emissivity_error,lst_error,accepted,status:accepted?'accepted':'quality_rejected',reason:accepted?'All QC fields zero; reported LST error ≤1 K.':'Fails conservative screening of the composite QC fields.'};
}
function gridMetadata(data){
 const g={xllcorner:Number(data.xllcorner),yllcorner:Number(data.yllcorner),cellsize:Number(data.cellsize),nrows:Number(data.nrows),ncols:Number(data.ncols)};
 if(!Number.isFinite(g.xllcorner)||!Number.isFinite(g.yllcorner)||!(g.cellsize>0&&g.cellsize<2000)||!Number.isInteger(g.nrows)||!Number.isInteger(g.ncols)||g.nrows<1||g.ncols<1||g.nrows*g.ncols>1000)throw Error('Invalid satellite grid.');return g;
}
export function parseSatellite(data,date,phase='night'){
 if(!['day','night'].includes(phase))throw Error('Unknown satellite phase.');
 const period=compositePeriod(date),suffix=phase==='day'?'Day':'Night',g=gridMetadata(data),records=data.subset;
 if(!Array.isArray(records))throw Error('Missing numeric satellite records.');
 const record=band=>records.find(r=>r.modis_date===period.modis_date&&r.band===band);
 const lst=record(`LST_${suffix}_1km`),qc=record(`QC_${suffix}`),clear=record(`Clear_sky_${phase==='day'?'days':'nights'}`),view=record(`${suffix}_view_time`);
 if(!lst||!qc)throw Error('Matching LST and QC are required for the selected composite.');
 for(const r of [lst,qc,clear,view].filter(Boolean))if(r.calendar_date!==period.start||lst.tile!==r.tile||lst.proc_date!==r.proc_date)throw Error('Satellite LST and QA provenance do not match.');
 // For an all-band response, units and scale are described by the band catalog.
 // A single-band response must also declare the expected units/scale.
 if(data.band&&data.band!=='all'&&data.band!==`LST_${suffix}_1km`)throw Error('An all-band or matching LST response is required.');
 if(data.band===`LST_${suffix}_1km`&&(data.units!=='Kelvin'||Number(data.scale)!==0.02))throw Error('Unexpected satellite units or scale.');
 const count=g.nrows*g.ncols;for(const r of [lst,qc,clear,view].filter(Boolean))if(!Array.isArray(r.data)||r.data.length!==count)throw Error('Satellite band dimensions differ.');
 const cells=lst.data.map((raw,i)=>{
  const row=Math.floor(i/g.ncols),col=i%g.ncols,x=g.xllcorner+col*g.cellsize,y=g.yllcorner+(g.nrows-row-1)*g.cellsize,quality=satelliteQA(qc.data[i],raw),[longitude,latitude]=lonlat(x+g.cellsize/2,y+g.cellsize/2);
  const corners=[[x,y],[x+g.cellsize,y],[x+g.cellsize,y+g.cellsize],[x,y+g.cellsize],[x,y]].map(p=>lonlat(...p));
  const mask=clear?.data[i],clear_sky_dates=Number.isInteger(mask)&&mask>=0&&mask<=255?Array.from({length:8},(_,j)=>j).filter(j=>mask&(1<<j)).map(j=>new Date(calendarDate(period.start)+j*DAY).toISOString().slice(0,10)):null;
  return {id:`${period.modis_date}:${phase}:${row}:${col}`,row,col,latitude,longitude,celsius:quality.accepted?raw*.02-273.15:null,raw_celsius:raw>=7500&&raw<=65535?raw*.02-273.15:null,raw_lst:raw,qc:qc.data[i],...quality,clear_sky_dates,mean_view_local_solar_hour:Number.isInteger(view?.data[i])&&view.data[i]<=240?view.data[i]*.1:null,geometry:{type:'Polygon',coordinates:[corners]}};
 });
 const accepted=cells.filter(c=>c.accepted),values=accepted.map(c=>c.celsius).sort((a,b)=>a-b),middle=Math.floor(values.length/2);
 return {product:'MOD11A2.061',phase,period,grid:{...g,projection:'MODIS sinusoidal',sphere_radius_m:R,resolution:'1 km nominal; returned grid cell spacing '+g.cellsize.toFixed(2)+' m'},tile:lst.tile,processing_code:lst.proc_date,cells,summary:{total:count,accepted:accepted.length,review:cells.filter(c=>c.status==='quality_rejected').length,missing:cells.filter(c=>c.status==='missing').length,min_c:values[0]??null,max_c:values.at(-1)??null,median_c:values.length?(values.length%2?values[middle]:(values[middle-1]+values[middle])/2):null},quality_rule:'All four composite QC fields must be zero: mandatory good, good data quality, emissivity error ≤0.01, LST error ≤1 K. Fill pixels remain missing.',note:'Eight-day mean land-surface skin temperature, not air temperature or a same-hour ground measurement. Composite QC is not a guarantee for every contributing daily retrieval. Clear-sky dates identify the reported contributing days; no urban–rural heat-island difference is calculated.'};
}
export function satellitePixel(frame,latitude,longitude){
 const g=frame.grid,x=R*longitude*rad*Math.cos(latitude*rad),y=R*latitude*rad,col=Math.floor((x-g.xllcorner)/g.cellsize),row=g.nrows-1-Math.floor((y-g.yllcorner)/g.cellsize);
 return row>=0&&row<g.nrows&&col>=0&&col<g.ncols?frame.cells[row*g.ncols+col]:null;
}
export function satelliteCoverage(rows,context){
 const frame=context?.night;if(!frame)return {status:'unavailable',matched_sensor_rows:0,distinct_cells:0};
 let matched=0,contemporaneous=0;const ids=new Set();
 for(const r of rows){const time=Date.parse(r.timestamp),date=Number.isFinite(time)?new Date(time+8*3600000).toISOString().slice(0,10):null;if(!r.usable||!Number.isFinite(r.latitude)||!Number.isFinite(r.longitude)||!date||date<frame.period.start||date>frame.period.end)continue;const cell=satellitePixel(frame,r.latitude,r.longitude);if(cell?.accepted){matched++;ids.add(cell.id);if(cell.clear_sky_dates?.includes(date))contemporaneous++;}}
 return {status:context.status,period:frame.period,matched_sensor_rows:matched,distinct_cells:ids.size,rows_on_reported_clear_sky_dates:contemporaneous,note:'Spatial overlap with quality-screened nighttime composite cells only. Repeated ground rows do not become independent satellite observations. No device-temperature minus LST error or causal inference is computed.'};
}
const cache=new Map(),pending=new Map();
export async function satelliteContext(date='2026-08-15',fetchJSON=async url=>{const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('NASA subset unavailable.');return r.json();}){
 const period=compositePeriod(date),key=period.modis_date,old=cache.get(key);if(old?.expires>Date.now())return {...old.value,requested_date:date};if(pending.has(key))return {...await pending.get(key),requested_date:date};
 const run=(async()=>{
  const url=`https://modis.ornl.gov/rst/api/v1/MOD11A2/subset?latitude=22.574&longitude=114.025&startDate=${key}&endDate=${key}&kmAboveBelow=5&kmLeftRight=5`;
  const base={requested_date:date,source_url:url,docs_url:'https://modis.ornl.gov/data/modis_webservice.html',qa_url:'https://ladsweb.modaps.eosdis.nasa.gov/filespec/MODIS/61/MOD11A2',period,collection:'061',attribution:'NASA LP DAAC / ORNL DAAC · Wan, Z., Hook, S., Hulley, G. (2021), MOD11A2 V061, doi:10.5067/MODIS/MOD11A2.061',continuity_note:'Terra observations are scheduled to cease December 1, 2026. Historical MOD11A2 remains usable; a future feed needs a validated VIIRS successor.'};
  // Immutable, verified source snapshot is fast and deterministic for these historical periods.
  let raw,status,fetched_at;
  if(saved.subset.some(r=>r.modis_date===key)){raw=saved;status='saved_official_snapshot';fetched_at=savedMeta.fetched_at;}
  else {try{raw=await fetchJSON(url);status='live_fetch';fetched_at=new Date().toISOString();}catch{return {...base,status:'unavailable',day:null,night:null,message:'Numeric NASA LST/QA could not be retrieved for this period. No other date is substituted.'};}}
  try{const value={...base,status,fetched_at,day:parseSatellite(raw,date,'day'),night:parseSatellite(raw,date,'night')};cache.set(key,{value,expires:Date.now()+3600000});if(cache.size>20)cache.delete(cache.keys().next().value);return value;}catch{return {...base,status:'unavailable',day:null,night:null,message:'Matching numeric LST and QC did not pass source validation.'};}
 })();pending.set(key,run);try{return await run;}finally{pending.delete(key);}
}
