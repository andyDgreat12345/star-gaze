import {randomUUID} from 'node:crypto';
import bundled from '../data/block-example.json' with {type:'json'};
import {freezeBlock,importReferences,blockReport,parkedTest,referenceColumns,hash} from '../lib/block-verification.mjs';
import {rawDataset,snapshot} from './repository.mjs';
import {REFERENCE_OWNER,PUBLIC_OWNER} from '../lib/reference-data.mjs';
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
export function initBlocks(db){
 db.exec(`CREATE TABLE IF NOT EXISTS block_studies(
 id TEXT PRIMARY KEY,owner TEXT NOT NULL,request_key TEXT NOT NULL,request_hash TEXT NOT NULL,
 name TEXT NOT NULL,source_public INTEGER NOT NULL,frozen TEXT NOT NULL,digest TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'private',refs TEXT NOT NULL DEFAULT '[]',lamps TEXT NOT NULL DEFAULT '[]',
 imports TEXT NOT NULL DEFAULT '[]',version INTEGER NOT NULL DEFAULT 1,UNIQUE(owner,request_key));
 CREATE TABLE IF NOT EXISTS block_evidence_files(
 study_id TEXT NOT NULL REFERENCES block_studies(id),kind TEXT NOT NULL,sha TEXT NOT NULL,body TEXT NOT NULL,
 PRIMARY KEY(study_id,kind,sha));`);
}
function saveEvidence(db,studyId,files,update){
 db.exec('BEGIN IMMEDIATE');
 try{
  const insert=db.prepare('INSERT OR IGNORE INTO block_evidence_files(study_id,kind,sha,body) VALUES(?,?,?,?)');
  for(const [kind,body] of files)insert.run(studyId,kind,hash(body),body);
  update();
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
function readStudy(db,row,user,url){
 const result=detail(row,user);
 const privileged=!!user&&(row.owner===user.userId||(user.reviewer&&row.state==='pending'));
 if(url.searchParams.has('file')){
  if(!privileged)fail('Evidence file unavailable.',404);
  const file=db.prepare('SELECT body,kind,sha FROM block_evidence_files WHERE study_id=? AND kind=? AND sha=?')
   .get(row.id,url.searchParams.get('kind'),url.searchParams.get('file'));
  if(!file)fail('Evidence file unavailable.',404);
  return new Response(file.body,{headers:{'Content-Type':'text/csv; charset=utf-8','Cache-Control':'private, no-store',
   'Content-Disposition':'attachment; filename="'+file.kind+'-'+file.sha.slice(0,12)+'.csv"'}});
 }
 if(privileged)result.files=db.prepare('SELECT kind,sha FROM block_evidence_files WHERE study_id=? ORDER BY rowid').all(row.id);
 return json(result);
}
function example(simulated){
 const {frozen,digest}=bundled;
 let refs=[],lamps=[];
 if(simulated){
  const values=[1.5,1.8,.5];
  const records=frozen.checkpoints.slice(0,3).map((c,i)=>[c.id,c.pass_times_utc[Math.floor(c.pass_times_utc.length/2)],c.latitude,c.longitude,values[i],'SIMULATED-METER','SIMULATED-CAL',1.5,'upward_horizontal']);
  refs=importReferences(frozen,[referenceColumns,...records].map(r=>r.join(',')).join('\n'));
  const start=Date.UTC(2026,7,15,13),at=i=>new Date(start+i*2000).toISOString();
  const series=[1,1,1,12,1,1,1,1,9,9,9,9,1,1,1,12,1,1,1,1];
  const csv='timestamp,latitude,longitude,lux\n'+series.map((v,i)=>[at(i),22.60156,114.00949,v].join(',')).join('\n');
  const windows='start,end,state\n'+[[2,3,'off'],[3,4,'on'],[4,8,'off'],[8,12,'on'],[12,18,'off']].map(([a,b,s])=>[at(a),at(b),s].join(',')).join('\n');
  lamps=[{...parkedTest(csv,windows),label:'Simulated parked test'}];
 }
 return {id:'example',state:'example',kind:simulated?'synthetic_rehearsal':'example_plan',frozen,digest,report:blockReport(frozen,refs),references:refs,lamps,imports:[],can_edit:false};
}
function detail(row,user){
 const frozen=JSON.parse(row.frozen),refs=JSON.parse(row.refs);
 const owner=!!user&&row.owner===user.userId,review=!!user?.reviewer&&row.state==='pending';
 if(!owner&&!review&&row.state!=='published')fail('Block report unavailable.',404);
 return {id:row.id,frozen,digest:row.digest,state:row.state,version:row.version,kind:'field_study',can_edit:owner&&row.state==='private',can_submit:owner&&!!row.public_campaign_id,public_campaign_id:row.public_campaign_id,can_review:review,report:blockReport(frozen,refs),
  references:owner||review?refs:refs.map(r=>({reading:{checkpoint_id:r.reading.checkpoint_id,lux:r.reading.lux},reasons:r.reasons,offset_m:r.offset_m,time_gap_minutes:r.time_gap_minutes})),lamps:JSON.parse(row.lamps),imports:JSON.parse(row.imports)};
}
function withRelease(db,row){
 if(!row)return row;
 const id=JSON.parse(row.frozen).campaign.id;
 const release=row.source_public?id:db.prepare("SELECT public_id FROM reviews WHERE owner=? AND id=? AND state='published'").get(row.owner,id)?.public_id;
 return {...row,public_campaign_id:release??null};
}
const one=(db,id)=>withRelease(db,db.prepare('SELECT * FROM block_studies WHERE id=?').get(id))||fail('Block report unavailable.',404);
export async function blockRoute(db,user,url,post,body){
 try{
  if(!post){
   const id=url.searchParams.get('id');
   if(id==='example')return json(example(url.searchParams.get('rehearsal')==='1'));
   if(id)return readStudy(db,one(db,id),user,url);
   const list=db.prepare("SELECT id,name,state FROM block_studies WHERE state='published' OR owner=? OR (?=1 AND state='pending') ORDER BY rowid DESC").all(user?.userId??'',user?.reviewer?1:0);
   return json({list});
  }
  if(!user)fail('Sign in to save a field study.',401);
  const data=JSON.parse(body),action=data.action;
  if(action==='freeze'){
   if(!/^[a-zA-Z0-9-]{16,72}$/.test(data.request_key??''))fail('Missing freeze request identifier.');
   const inputs=JSON.stringify(data.plan),requestHash=hash(inputs);
   const lookup=()=>db.prepare('SELECT * FROM block_studies WHERE owner=? AND request_key=?').get(user.userId,data.request_key);
   const retry=row=>row.request_hash===requestHash?json(detail(withRelease(db,row),user)):fail('This request identifier belongs to a different plan.',409);
   const prior=lookup();if(prior)return retry(prior);
   const snap=await snapshot(user.userId),dataset=snap.datasets.find(d=>d.id===data.plan.dataset);
   if(!dataset)fail('Campaign unavailable.',404);
   const raw=await rawDataset(user.userId,dataset.id);
   if(!raw?.raw_csv)fail('Original campaign unavailable.',404);
   const {frozen,digest}=freezeBlock(dataset,raw.raw_csv,data.plan);
   const id=randomUUID();
   const result=db.prepare('INSERT OR IGNORE INTO block_studies(id,owner,request_key,request_hash,name,source_public,frozen,digest) VALUES(?,?,?,?,?,?,?,?)').run(id,user.userId,data.request_key,requestHash,frozen.name,[PUBLIC_OWNER,REFERENCE_OWNER].includes(dataset.owner_id)?1:0,JSON.stringify(frozen),digest);
   return result.changes?json(detail(one(db,id),user),201):retry(lookup());
  }
  const row=one(db,data.id),owner=row.owner===user.userId;
  if(!owner&&!(user.reviewer&&['approve','decline'].includes(action)&&row.state==='pending'))fail('Block report unavailable.',404);
  if(row.version!==data.version)fail('This report changed. Reload it before saving.',409);
  if(['approve','decline'].includes(action)){
   if(!user.reviewer||row.state!=='pending')fail('A reviewer must decide a pending report.',403);
   db.prepare('UPDATE block_studies SET state=?,version=version+1 WHERE id=?').run(action==='approve'?'published':'private',row.id);
   return json(action==='decline'&&!owner?{decided:true}:detail(one(db,row.id),user));
  }
  if(row.state!=='private')fail('This submitted or published report is locked.',409);
  if(action==='submit'){
   if(!row.public_campaign_id||data.consent!==true)fail('Publication requires a public source campaign and explicit consent.');
   if(!JSON.parse(row.refs).length&&!JSON.parse(row.lamps).length)fail('Add field evidence before submitting a report.');
   db.prepare("UPDATE block_studies SET state='pending',version=version+1 WHERE id=?").run(row.id);
  }else if(action==='reference'||action==='parked'){
   const imports=JSON.parse(row.imports);
   if(action==='reference'){
    if(data.independent!==true)fail('Confirm the readings came from an independent reference meter.');
    const refs=JSON.parse(row.refs),next=importReferences(JSON.parse(row.frozen),data.csv,refs);
    if(next.length===refs.length)return json(detail(row,user));
    imports.push({kind:'reference',sha256:hash(data.csv),added:next.length-refs.length,at:new Date().toISOString()});
    saveEvidence(db,row.id,[['reference',data.csv]],()=>db.prepare('UPDATE block_studies SET refs=?,imports=?,version=version+1 WHERE id=?').run(JSON.stringify(next),JSON.stringify(imports),row.id));
   }else{
    if(data.parked!==true)fail('Confirm that the vehicle was parked and the event log was independently recorded.');
    const result=parkedTest(data.sensor_csv,data.label_csv,data.utc_offset),lamps=JSON.parse(row.lamps);
    if(lamps.some(l=>l.sensor_sha256===result.sensor_sha256&&l.labels_sha256===result.labels_sha256))return json(detail(row,user));
    if(lamps.some(l=>l.sensor_sha256===result.sensor_sha256))fail('This recording already has a scored label log.');
    if(lamps.length>=30)fail('This block already has 30 parked tests.');
    lamps.push({...result,label:'Parked test '+(lamps.length+1)});
    saveEvidence(db,row.id,[['trace',data.sensor_csv],['labels',data.label_csv]],()=>db.prepare('UPDATE block_studies SET lamps=?,version=version+1 WHERE id=?').run(JSON.stringify(lamps),row.id));
   }
  }else fail('Unknown verification action.');
  return json(detail(one(db,row.id),user));
 }catch(e){return json({error:e.message},e.status||400);}
}
