import fs from 'node:fs/promises';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {analyzeUpload,savedUploadReport,trackSurveyImport,finishSurveyImport} from './upload-analysis.mjs';
import {prepareImport,sha256} from '../lib/ingestion.mjs';
import {callSupabaseBridge} from '../lib/supabase-transport.mjs';
import {referenceInputs,REFERENCE_OWNER} from '../lib/reference-data.mjs';
import {mergeObservations} from '../lib/observation-merge.mjs';
import {ENGINE_VERSION} from '../lib/science.mjs';
let db, mode;
const bridgeConfig=()=>({url:process.env.STAR_GAZE_BRIDGE_URL,privateJwk:process.env.STAR_GAZE_SIGNING_PRIVATE_JWK});
const call=(owner,action,data={})=>callSupabaseBridge(bridgeConfig(),owner,action,data);
export async function openMeasurements(dir){
 mode=process.env.STAR_GAZE_STORAGE||'embedded';
 if(mode==='supabase'&&process.env.STAR_GAZE_SUPABASE_SECRET){
  await rpc('select sg_snapshot($1) as value',['stargaze-public']);return;
 }
 if(mode==='supabase'){if(!bridgeConfig().privateJwk||bridgeConfig().url!=='https://mfpdzdginhpbuzzsxfpx.supabase.co/functions/v1/star-gaze-bridge')throw Error('Choose the Star Gaze project bridge.');await call('stargaze-public','snapshot');return;}
 if(mode!=='embedded')throw Error('Use embedded or supabase storage.');
 db=new PGlite(path.join(dir,'measurements'));await db.waitReady;
 if(!(await db.query("select to_regclass('public.sg_datasets') as name")).rows[0].name){
  await db.exec("DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; CREATE ROLE anon; CREATE ROLE authenticated; END IF; END $$;");
  await db.exec(await fs.readFile(new URL('./supabase/schema.sql',import.meta.url),'utf8'));
 }
 const inputs=referenceInputs(JSON.parse(await fs.readFile(new URL('./data/embedded-reference.json',import.meta.url),'utf8')),await fs.readFile(new URL('./data/reference.csv',import.meta.url),'utf8'));
 for(const input of inputs)await importCSV(REFERENCE_OWNER,input);
}
const endpoints={
 sg_snapshot:['p_owner'],sg_raw_dataset:['p_owner','p_id'],sg_commit_import:['p_owner','p_dataset','p_rows'],
 sg_save_run:['p_owner','p_run'],sg_register_device:['p_owner','p_device']
};
const signedBridge=()=>mode==='supabase'&&!process.env.STAR_GAZE_SUPABASE_SECRET;
async function rpc(sql,params){
 if(mode==='embedded')return (await db.query(sql,params)).rows[0].value;
 const name=sql.match(/^select (sg_[a-z_]+)\(/)?.[1],fields=endpoints[name];
 if(!fields)throw Error('Unknown database operation.');
 const args=Object.fromEntries(fields.map((key,i)=>[key,['p_dataset','p_rows','p_run','p_device'].includes(key)?JSON.parse(params[i]):params[i]]));
 const secret=process.env.STAR_GAZE_SUPABASE_SECRET;
 if(!secret.startsWith('sb_secret_'))throw Error('Configure a server secret from the Star Gaze project.');
 const r=await fetch('https://mfpdzdginhpbuzzsxfpx.supabase.co/rest/v1/rpc/'+name,{method:'POST',redirect:'error',headers:{apikey:secret,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error('Star Gaze database request failed (HTTP '+r.status+').');
 return r.json();
}
export const storageInfo=()=>({storage:mode==='embedded'?'PostgreSQL · this Mac (PGlite)':'PostgreSQL · Supabase',supabase:mode==='embedded'?'Mac database · independent demo data':'Star Gaze shared cloud database'});
export async function snapshot(owner){
 const result=!signedBridge()?await rpc('select sg_snapshot($1) as value',[owner]):await call(owner,'snapshot');
 if(mode==='supabase'&&result.observations.length>10000)throw Error('This selection exceeds the pilot observation limit.');
 return {...result,observations:mergeObservations(result.observations),runs:result.runs.map(r=>({...r,report_json:JSON.stringify(r.report_json),filters_json:JSON.stringify(r.filters_json)}))};
}
export async function listTestingSurveys(owner){
 if(mode!=='embedded')return (await snapshot(owner)).datasets.filter(d=>d.source_type==='field_sensor');
 const result=await db.query("SELECT id,owner_id,name,device_id,calibration_id,utc_offset,created_at,row_count,source_type FROM sg_datasets WHERE owner_id IN ($1,$2) AND status='ready' AND source_type='field_sensor' ORDER BY created_at DESC,id",[owner,REFERENCE_OWNER]);
 return result.rows;
}
export const rawDataset=(owner,id)=>!signedBridge()?rpc('select sg_raw_dataset($1,$2) as value',[owner,id]):call(owner,'raw',{id});
export async function importCSV(owner,input){
 const {dataset,rows}=await prepareImport(owner,input);
 if(dataset.source_type==='field_sensor')trackSurveyImport(owner,dataset.id);
 const result=signedBridge()?await call(owner,'import',{input}):await rpc('select sg_commit_import($1,$2::jsonb,$3::jsonb) as value',[owner,JSON.stringify(dataset),JSON.stringify(rows)]);
 try{
 let report=savedUploadReport(owner,result.id);
 if(!report){
  // On a retry, the stored source type is authoritative even if the request metadata changed.
  const scope=await snapshot(owner);
  const canonical=result.alreadyImported?scope.datasets.find(d=>d.id===result.id):dataset;
  if(canonical)report=analyzeUpload(owner,canonical,input.csv,scope);
 }
 finishSurveyImport(owner,result.id);
 return {...result,automatic:report?{version:report.version,default_date:report.default_date,hour_start:report.selection.hour_start,hour_end:report.selection.hour_end,candidates:report.places.candidates.length,status:'ready'}:null};
 }catch(error){if(dataset.source_type!=='field_sensor')throw error;console.error('Upload stored. Analysis queued for retry.');return {...result,automatic:{status:'pending'}};}
}
export async function saveRun(owner,filters,report,rows){
 const run={id:crypto.randomUUID(),engine_version:ENGINE_VERSION,data_version:await sha256(rows.map(r=>r.id).sort().join('|')),filters,report};
 return !signedBridge()?rpc('select sg_save_run($1,$2::jsonb) as value',[owner,JSON.stringify(run)]):call(owner,'save_run',{run});
}
export const registerDevice=(owner,device)=>!signedBridge()?rpc('select sg_register_device($1,$2::jsonb) as value',[owner,JSON.stringify(device)]):call(owner,'register_device',{device});
export const clearPublicCache=()=>{};
export async function closeMeasurements(){await db?.close();}
