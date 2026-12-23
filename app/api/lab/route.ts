const env=process.env;
import {satelliteContext,satelliteCoverage} from '../../../lib/satellite.mjs';
import {shenzhenContext} from '../../../lib/shenzhen.mjs';

import {analyzeUpload,savedUploadReport,streetCandidates} from '../../../src/upload-analysis.mjs';
import {getChatGPTUser} from '../../../src/auth.mjs';
import {snapshot,rawDataset,storageInfo,registerDevice,importCSV,saveRun,clearPublicCache} from '../../../src/repository.mjs';
import {filterRows,summarize,anomalies,validateModel,estimateAt,gridSurface,ENGINE_VERSION,METRICS} from '../../../lib/science.mjs';
import {FIELD_METHOD,screenField,fieldSites,fieldIndex,fieldGrid,validateField} from '../../../lib/field-gradient.mjs';
import {searchRecords} from '../../../lib/record-search.mjs';
import {makeInsights} from '../../../lib/insights.mjs';
import {PUBLIC_OWNER,REFERENCE_OWNER,referenceInputs} from '../../../lib/reference-data.mjs';
import {readOwner,canPublish} from '../../../src/auth.mjs';
import {governmentContext,compareWeather,LIGHTING} from '../../../lib/government.mjs';
import referenceCSV from '../../../data/reference.csv?raw';
import embedded from '../../../data/embedded-reference.json';
import darkmapMetadata from '../../../public/lighting/darkmap-sources.json';
import {surveyAtmosphere} from '../../../lib/survey-atmosphere.mjs';
import skyglowMetadata from '../../../public/lighting/atlas.json';
export const dynamic='force-dynamic';
const json=(v:any,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
const fieldCache=new Map<string,{time:number,field:any}>();
const insightCache=new Map<string,{expires:number,value:any}>();
function filters(url:URL){const f:any=Object.fromEntries(url.searchParams);f.utcOffset=Number(f.utcOffset??8);f.hourStart=Number(f.hourStart??0);f.hourEnd=Number(f.hourEnd??24);f.includeFlagged=f.includeFlagged==='true';if(!Number.isFinite(f.utcOffset)||f.utcOffset< -12||f.utcOffset>14||!Number.isFinite(f.hourStart)||f.hourStart<0||f.hourStart>24||!Number.isFinite(f.hourEnd)||f.hourEnd<0||f.hourEnd>24)throw Error('Invalid time filters.');if(f.date&&!/^\d{4}-\d{2}-\d{2}$/.test(f.date))throw Error('Invalid date.');return f;}
export async function GET(request:Request,skyglow:{sample:(lat:number,lon:number)=>any,radiances:(lat:number,lon:number)=>any,radianceGrid:(lat:number,lon:number)=>string|null}){
 const user=await getChatGPTUser(),owner=readOwner(user),url=new URL(request.url),action=url.searchParams.get('action')??'observations';
 try{
  if(action==='skyglow'){
   const a=url.searchParams.get('lat'),b=url.searchParams.get('lon'),lat=Number(a),lon=Number(b);
   if(!a?.trim()||!b?.trim()||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return json({error:'Invalid geographic coordinates.'},400);
   const longitude=lon===180?-180:lon;
   return json({sample:skyglow.sample(lat,longitude),annual_grid:skyglow.radianceGrid(lat,longitude),annual_radiance:skyglow.radiances(lat,longitude),metadata:'/lighting/atlas.json',annual_metadata:'/lighting/darkmap-sources.json',atmosphere:surveyAtmosphere(lat,longitude,url.searchParams.get('at'))});
  }
  if(action==='lighting'){
   const id=url.searchParams.get('id');
   if(!id)return json(LIGHTING);
   return Object.hasOwn(LIGHTING,id)?json(LIGHTING[id as keyof typeof LIGHTING]):json({error:'Unknown lighting source.'},404);
  }
  if(action==='government'){const date=url.searchParams.get('date')||'2026-08-15';const [government,shenzhen]=await Promise.all([governmentContext(date),shenzhenContext(date,env.STAR_GAZE_SHENZHEN_APP_KEY)]);return json({...government,shenzhen});}
  if(action==='satellite')return json(await satelliteContext(url.searchParams.get('date')||'2026-08-15'));
  if(!['health','raw','datasets','runs','snapshot','observations','surface','estimate','insights','records','lighting-map','field-grid','survey-report','survey-track'].includes(action))return json({error:'Unknown action.'},400);
  if(action==='raw'){
   const row=await rawDataset(owner,url.searchParams.get('id')??'');if(!row)return json({error:'Dataset not found.'},404);
   return new Response(row.raw_csv,{headers:{'Content-Type':'text/csv;charset=utf-8','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(row.name),'Cache-Control':'no-store'}});
  }
  const snap=await snapshot(owner),health={database:'connected',engine:ENGINE_VERSION,...storageInfo(),user:user?.displayName??'Public visitor',signedIn:!!user,canPublish:canPublish(user),access:user?'Private workspace + published reference data':'Public reference data · read only'};
  if(action==='health')return json(health);
  if(action==='datasets')return json({datasets:snap.datasets});
  if(action==='records')return json(searchRecords(snap,url.searchParams));
  if(action==='runs')return json({runs:snap.runs});
  const f=filters(url),all=screenField(snap.observations,snap.datasets,f.dataset),rows=filterRows(all,f),metric=url.searchParams.get('metric')??'lux';if(!Object.hasOwn(METRICS,metric))return json({error:'Unknown metric.'},400);
  const wide=f.range!=='street';
  if(action==='survey-track'){
   if(!snap.datasets.some((d:any)=>d.id===f.dataset))return json({error:'Campaign unavailable.'},404);
   return json({observations:rows.filter((r:any)=>r.ambient_status==='eligible').map(({timestamp,latitude,longitude}:any)=>({timestamp,latitude,longitude}))});
  }
  if(action==='survey-report'){
   const campaign=snap.datasets.find((d:any)=>d.id===f.dataset);
   if(!campaign)return json({error:'Campaign unavailable.'},404);
   if(campaign.source_type!=='field_sensor')return json({report:null,places:null});
   let report=savedUploadReport(owner,campaign.id);
   if(!report){const raw=await rawDataset(owner,campaign.id);report=analyzeUpload(campaign.owner_id,campaign,raw.raw_csv,campaign.owner_id===owner?snap:await snapshot(campaign.owner_id));}
   let block;
   if(url.searchParams.has('radius')){
    const coordinates=['lat','lon','radius'].map(k=>url.searchParams.get(k));
    const [latitude,longitude,radius]=coordinates.map(Number);
    if(!coordinates.every(v=>v?.trim())||![latitude,longitude,radius].every(Number.isFinite)||Math.abs(latitude)>85||Math.abs(longitude)>180||radius<50||radius>1000)return json({error:'Invalid block area.'},400);
    block={latitude,longitude,radius};
   }
   const defaultSlice=!block&&f.date===report.default_date&&f.hourStart===report.selection.hour_start&&f.hourEnd===report.selection.hour_end&&f.utcOffset===8&&wide;
   const places=defaultSlice?report.places:streetCandidates(fieldSites(rows),wide,block);
   return json({...(block?{}:{report}),places,selection:{date:f.date??null,hourStart:f.hourStart,hourEnd:f.hourEnd}});
  }
  const sitesForSlice=()=>{
   if(f.dataset&&f.date&&f.utcOffset===8){
    const cached=savedUploadReport(owner,f.dataset);
    if(cached&&cached.default_date===f.date&&f.hourStart===cached.selection.hour_start&&f.hourEnd===cached.selection.hour_end)return cached.surface.sampled_cells;
   }
   return fieldSites(rows);
  };
  if(action==='field-grid'){
   const features=fieldGrid(sitesForSlice(),wide);
   return new Response(JSON.stringify({type:'FeatureCollection',name:'Star Gaze ambient field illuminance',method:FIELD_METHOD,unit:'lux',range:wide?'outdoor_area':'street',interpretation:'Estimated outdoor context from the surveyed route. Indoor illuminance requires an indoor reading.',grid_spacing_m:20,selection:f,features}),{headers:{'Content-Type':'application/geo+json','Content-Disposition':'attachment; filename="star-gaze-field-gradient.geojson"','Cache-Control':'private, no-store'}});
  }
  if(action==='lighting-map'){
   if(f.dataset&&!snap.datasets.some((d:any)=>d.id===f.dataset))return json({error:'Campaign unavailable.'},404);
   const features=rows.filter((r:any)=>r.lux!=null).map((r:any)=>({
    type:'Feature',geometry:{type:'Point',coordinates:[r.longitude,r.latitude]},
    properties:{observed_at:r.timestamp,device_id:r.device_id,campaign_ids:r.dataset_ids||[r.dataset_id],
     regional_atmosphere:surveyAtmosphere(r.latitude,r.longitude,r.timestamp),field_lux:r.lux,ambient_status:r.ambient_status,device_temperature_c:r.temperature,device_humidity_pct:r.humidity,raw_blue_share_pct:r.blue_share,usable:r.usable,flags:r.flags,skyglow:skyglow.sample(r.latitude,r.longitude),annual_grid:skyglow.radianceGrid(r.latitude,r.longitude),annual_radiance_nw_cm2_sr:skyglow.radiances(r.latitude,r.longitude)}
   }));
   const result={type:'FeatureCollection',name:'Star Gaze lighting comparison',selection:{date:f.date||null,hour_start:f.hourStart,hour_end:f.hourEnd,utc_offset:f.utcOffset,include_flagged:f.includeFlagged},
    campaigns:snap.datasets.filter((d:any)=>!f.dataset||f.dataset===d.id).map((d:any)=>({id:d.id,name:d.name})),
    atmosphere:{source:'/lighting/shenzhen-atmosphere.json',providers:['ECMWF IFS','Copernicus CAMS','Open-Meteo'],method:'Archived regional forecast at the same UTC hour for readings within 10 km of the Shenzhen reference (22.57 N, 114.02 E). The distance field refers to the requested reference position. Provider grid centers are in the source file.'},atlas:skyglowMetadata,darkmap:darkmapMetadata,shenzhen:LIGHTING,annual_satellite:{source:darkmapMetadata.annual_radiance.producer,quantity:'Annual average masked satellite radiance',unit:darkmapMetadata.annual_radiance.unit,url:'https://eogdata.mines.edu/products/vnl/'},
    join:'Historical skyglow and field readings share a geographic location. Their dates and light sources differ. Shenzhen report totals apply to their stated administrative areas.',features};
   return new Response(JSON.stringify(result),{headers:{'Content-Type':'application/geo+json','Content-Disposition':'attachment; filename="star-gaze-lighting.geojson"','Cache-Control':'private, no-store'}});
  }
  if(action==='insights'){
   const revision=snap.datasets.map((dataset:any)=>dataset.id).sort().join(',');
   const key=owner+'|'+revision+'|'+url.searchParams.toString(),cached=insightCache.get(key);if(cached&&cached.expires>Date.now())return json(cached.value);
   const bounds=url.searchParams.get('bounds')?.split(',').map(Number);if(bounds&&bounds.length!==4)throw Error('Survey bounds need south,west,north,east.');
   const options={filters:f,bounds,dateA:url.searchParams.get('dateA')||undefined,dateB:url.searchParams.get('dateB')||undefined,model:rows.length<=1000};
   const campaigns=snap.datasets.filter((d:any)=>!f.dataset||d.id===f.dataset);
   if(f.dataset&&!campaigns.length)return json({error:'Campaign unavailable.'},404);
   const result:any=makeInsights(all,options);
   result.inputs={date:f.date||null,hour_start:f.hourStart,hour_end:f.hourEnd,utc_offset:f.utcOffset,include_flagged:f.includeFlagged,
    campaigns:campaigns.map((d:any)=>({id:d.id,name:d.name,source_rows:d.row_count,geotagged_rows:d.mapped_count}))};
   if(f.date){
    const [weather,satellite]=await Promise.all([governmentContext(f.date),satelliteContext(f.date)]);
    result.context=compareWeather(rows,weather);
    result.satellite=satelliteCoverage(rows,satellite);
    result.official={regional_weather_url:weather.power.source_url,municipal_bulletin:weather.municipal_bulletin,
     satellite_product:'MOD11A2.061',satellite_url:satellite.source_url,satellite_status:satellite.status,night_cells:satellite.night?.summary??null};
   }
   if(insightCache.size>30)insightCache.clear();insightCache.set(key,{expires:Date.now()+60000,value:result});return json(result);
  }
  if(action==='surface'&&metric==='lux')return json({metric,engine:FIELD_METHOD,cells:fieldGrid(sitesForSlice(),wide).map(f=>({...f.properties,value:f.properties.estimated_lux,supported:true,sites:f.properties.support_cells}))});
  if(action==='surface')return json({cells:gridSurface(rows,metric),metric,engine:ENGINE_VERSION});
  if(action==='estimate'){
   const lat=Number(url.searchParams.get('lat')),lon=Number(url.searchParams.get('lon'));if(!url.searchParams.has('lat')||!url.searchParams.has('lon')||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)throw Error('Invalid query coordinates.');
   return json(metric==='lux'?fieldIndex(sitesForSlice(),wide).estimate({latitude:lat,longitude:lon}):estimateAt(rows,{latitude:lat,longitude:lon},metric));
  }
  let field;
  if(action==='snapshot'&&metric==='lux'){
   const key=JSON.stringify([owner,snap.datasets.map((d:any)=>d.id).sort(),f.dataset,f.date,f.hourStart,f.hourEnd,f.utcOffset,wide]);
   const cached=fieldCache.get(key);
   if(cached&&Date.now()-cached.time<60000){field=cached.field;}else{
   const sites=sitesForSlice(),scope=filterRows(all,{...f,includeFlagged:true});
   const counts:Record<string,number>={street:0,frontage:0,perimeter:0};const interior:any[]=[];
   for(const f of fieldGrid(sites,wide)){const p=f.properties;counts[p.support_class]++;if(p.support_class==='perimeter')interior.push(p);}
   const blockIndex=fieldIndex(sites,true);
   interior.sort((a,b)=>b.nearest_m-a.nearest_m);
   const example=interior.find(p=>[-1,0,1].every(x=>[-1,0,1].every(y=>blockIndex.estimate({latitude:p.latitude+y*12/111195,longitude:p.longitude+x*12/(111195*Math.cos(p.latitude*Math.PI/180))}).support_class==='perimeter')))||interior[0]||null;
   field={method:FIELD_METHOD,wide,sites,grid_counts:counts,block_example:example,eligible:scope.filter(r=>r.ambient_status==='eligible').length,transients:scope.filter(r=>r.ambient_status==='possible_transient').length,acquisition_excluded:scope.filter(r=>r.ambient_status==='acquisition_excluded').length,validation:validateField(sites,wide)};
   if(fieldCache.size>=20)fieldCache.delete(fieldCache.keys().next().value!);fieldCache.set(key,{time:Date.now(),field});}
  }
  return json({field,observations:rows,summary:summarize(rows.filter((r:any)=>r.usable),metric),quality:{unique:all.length,mapped:all.filter((r:any)=>r.mapped).length,usable:all.filter((r:any)=>r.usable).length,unmapped:all.filter((r:any)=>!r.mapped).length,flagged:all.filter((r:any)=>r.flags.some((f:string)=>f!=='calibration_undocumented')).length,uncalibrated:all.filter((r:any)=>r.flags.includes('calibration_undocumented')).length},engine:ENGINE_VERSION,...(action==='snapshot'?{datasets:snap.datasets,runs:snap.runs,health}:{})});
 }catch(e:any){console.error('StarGaze read failed:',e?.message??'Unknown error');return json({error:e.message??'Could not read lab data.'},400);}
}
export async function POST(request:Request){
 const user=await getChatGPTUser();if(!user)return json({error:'Sign in to upload into your private workspace. Public browsing needs no account.'},401);
 const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return json({error:'Cross-origin writes are not allowed.'},403);
 try{
  if(Number(request.headers.get('content-length')??0)>2_000_000)return json({error:'Upload too large.'},413);
  const text=await request.text();if(new TextEncoder().encode(text).length>2_000_000)return json({error:'Upload too large.'},413);
  const body=JSON.parse(text),action=body.action;
  if(action==='import')return json(await importCSV(user.userId,body),201);
  if(action==='reference'){const results=[];for(const input of referenceInputs(embedded,referenceCSV))results.push(await importCSV(user.userId,input));return json({results},201);}
  if(action==='analyze'){
   const all=(await snapshot(user.userId)).observations,f=body.filters??{},rows=filterRows(all,f),metric=body.metric??'lux';if(!Object.hasOwn(METRICS,metric))throw Error('Unknown metric.');
   const report={metric,filters:f,validation:validateModel(rows),anomalies:anomalies(rows,metric),summary:summarize(rows.filter((r:any)=>r.usable),metric),generated_at:new Date().toISOString(),spectral_note:'Blue channel share is a raw-count proxy, not calibrated spectral irradiance or health risk.',model_usage:'This saved run compares the legacy IDW baseline with experimental ridge regression. The live ambient lux surface reports its own screened spatial holdout in Field coverage and quality.'};
   return json({...await saveRun(user.userId,f,report,rows),report});
  }
  if(action==='device'){
   const name=String(body.name??'').trim();if(!name||name.length>100)throw Error('Device name is required.');return json(await registerDevice(user.userId,{id:crypto.randomUUID(),name,mounting:String(body.mounting??'undocumented').slice(0,200)}),201);
  }
  return json({error:'Unknown action.'},400);
 }catch(e:any){return json({error:e.message??'Could not process this request.'},e.status??400);}
}
