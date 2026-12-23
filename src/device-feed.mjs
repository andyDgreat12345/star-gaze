/**
 * Upload-only device credentials live in the local account store. The owner
 * and meter ID are derived from the key, never from a submitted upload.
 */
import {createHash, randomBytes, randomUUID} from 'node:crypto';
import {budget} from './auth.mjs';
import {importCSV, registerDevice} from './repository.mjs';
import {normalizeRow, parseCSV} from '../lib/science.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const json = (body,status=200) => Response.json(body, {
  status, headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
});
const fail = (status,error) => json({error},status);
const denied = () => fail(401,'A valid device upload key is required.');
const initialized = new WeakSet();
function ensureSchema(db){
  if(initialized.has(db))return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS device_upload_keys(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, mounting TEXT NOT NULL,
      token_hash TEXT UNIQUE, created_at TEXT NOT NULL, revoked_at TEXT,
      last_upload TEXT, last_dataset TEXT
    );
    CREATE INDEX IF NOT EXISTS device_owner ON device_upload_keys(owner,created_at);
    CREATE TABLE IF NOT EXISTS device_batches(
      device TEXT NOT NULL, fingerprint TEXT NOT NULL, name TEXT NOT NULL,
      dataset TEXT, PRIMARY KEY (device,fingerprint)
    );
  `);
  initialized.add(db);
}
function describe(row){
  return {
    id:row.id,name:row.name,mounting:row.mounting,createdAt:row.created_at,
    lastUploadAt:row.last_upload,lastDataset:row.last_dataset,active:row.revoked_at===null
  };
}
function validText(t,max){
  return typeof t==='string' && t.trim().length>0 && t.length<=max &&
    !/[\u0000-\u001f\u007f\ufffd<>]/u.test(t) && !/^[=+@-]/.test(t.trim());
}
async function manage(db,user,request){
  if(!user?.userId)return fail(401,'Sign in to manage device uploads.');
  const owner=user.userId;
  if(request.method==='GET'){
    ensureSchema(db);
    const devices=db.prepare('SELECT * FROM device_upload_keys WHERE owner=? ORDER BY created_at DESC').all(owner).map(describe);
    return json({devices});
  }
  if(request.method!=='POST')return fail(405,'Use GET to list devices or POST to manage them.');
  if(request.headers.get('origin')!==new URL(request.url).origin)return fail(403,'Use this site to manage devices.');
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return fail(415,'Use application/json.');
  const payload=await request.text();
  if(Buffer.byteLength(payload)>8192)return fail(413,'Device settings are too large.');
  let body;
  try{body=JSON.parse(payload);}catch{return fail(400,'Provide JSON device settings.');}
  ensureSchema(db);
  if(body?.action==='revoke'){
    if(typeof body.id!=='string')return fail(400,'A device ID is required.');
    const result=db.prepare('UPDATE device_upload_keys SET token_hash=NULL, revoked_at=coalesce(revoked_at,?) WHERE id=? AND owner=?')
      .run(new Date().toISOString(),body.id,owner);
    return result.changes ? json({revoked:true}) : fail(404,'Device not found.');
  }
  if(body?.action!=='create')return fail(400,'Choose create or revoke.');
  if(!validText(body.name,100))return fail(400,'Provide a device name of 1–100 characters.');
  const mounting=body.mounting==null || body.mounting==='' ? 'undocumented' : body.mounting;
  if(!validText(mounting,200))return fail(400,'Use up to 200 characters for mounting.');
  budget(db,'device-register:'+owner,40,3600000);
  const device={id:randomUUID(),name:body.name.trim(),mounting:mounting.trim()};
  await registerDevice(owner,device);
  const token='sgu_'+randomBytes(32).toString('base64url');
  const row=db.prepare('INSERT INTO device_upload_keys(id,owner,name,mounting,token_hash,created_at) VALUES(?,?,?,?,?,?) RETURNING *')
    .get(device.id,owner,device.name,device.mounting,digest(token),new Date().toISOString());
  // The cleartext token appears only on the initial response.
  return json({device:describe(row),token},201);
}
function inspect(csv,utcOffset){
  if(!csv || csv.includes('\0') || csv.includes('\ufffd'))return {error:'Send a UTF-8 CSV without binary data.'};
  // Limit header expansion before asking the shared field parser to construct
  // a named record per row. Field exports have one measurement per line.
  const lines=csv.replace(/^\uFEFF/,'').split(/\r\n?|\n/,5003);
  if(lines.length>5002)return {error:'Send at most 5,000 readings per batch.'};
  if(!lines[0].trim()||lines[0].length>4096)return {error:'Begin with the CSV header.'};
  let ncols=0;
  for(const [index,line] of lines.entries()){
    if(!line.trim())continue;
    let columns=1,quoted=false,atStart=true,afterQuote=false;
    for(let i=0;i<line.length;i++){
      const ch=line[i];
      if(quoted){
        if(ch==='"'&&line[i+1]==='"'){i++;continue;}
        if(ch==='"'){quoted=false;afterQuote=true;}
      }else if(ch===','){
        columns++;atStart=true;afterQuote=false;
      }else if(ch==='"'&&atStart){
        atStart=false;quoted=true;
      }else{
        if(ch==='"'||afterQuote)return {error:'Check the CSV quotes on line '+(index+1)+'.'};
        atStart=false;
      }
    }
    if(quoted)return {error:'Send one complete CSV record per line.'};
    if(index===0)ncols=columns;
    if(ncols>96)return {error:'Send at most 96 columns.'};
    if(columns!==ncols)return {error:'The column count on line '+(index+1)+' differs from the header. Leave missing fields blank.'};
  }
  let records;
  try{records=parseCSV(csv);}catch(e){return {error:e.message};}
  if(records.length>5000)return {error:'Send at most 5,000 readings per batch.'};
  const fields=Object.keys(records[0]);
  const groups=[['timestamp','local_timestamp','datetime'],['latitude','lat'],['longitude','lon','lng'],['lux','illuminance_lux']];
  if(groups.some(group=>!group.some(name=>fields.includes(name))))return {error:'Include timestamp, latitude, longitude and lux columns.'};
  let mapped=0,readable=0;
  for(const record of records){
    const row=normalizeRow(record,{utcOffset});
    if(row.mapped)mapped++;
    if(row.timestamp && Number.isFinite(row.lux) && String(record.lux??record.illuminance_lux).trim())readable++;
  }
  if(!readable)return {error:'Include a valid timestamp with seconds and a numeric lux value on at least one row.'};
  return {rows:records.length,mapped};
}
async function deliver(db,request,url){
  if(request.method!=='POST')return fail(405,'Use POST with a CSV batch.');
  const origin=request.headers.get('origin');
  if(origin!==null && origin!==url.origin)return fail(403,'Cross-origin delivery is disabled.');
  const match=/^Bearer (sgu_[A-Za-z0-9_-]{43})$/i.exec(request.headers.get('authorization')||'');
  if(!match)return denied();
  // A fresh store with no devices should reject even well-formed keys.
  if(!initialized.has(db)){
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='device_upload_keys'").get())return denied();
    ensureSchema(db);
  }
  const hash=digest(match[1]);
  const meter=db.prepare('SELECT id,owner,name FROM device_upload_keys WHERE token_hash=? AND revoked_at IS NULL').get(hash);
  if(!meter)return denied();
  budget(db,'device-batches:'+meter.id,240,3600000);
  budget(db,'all-writes',1200,3600000);
  if(!/^text\/csv(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return fail(415,'Use text/csv with a UTF-8 CSV body.');
  for(const option of url.searchParams.keys()){
    if(!['name','utcOffset'].includes(option)||url.searchParams.getAll(option).length>1)return fail(400,'Only name and utcOffset are supported.');
  }
  const rawOffset=url.searchParams.get('utcOffset')??'8';
  const utcOffset=Number(rawOffset);
  if(!rawOffset.trim()||!Number.isFinite(utcOffset)||utcOffset< -12||utcOffset>14||!Number.isInteger(utcOffset*60))return fail(400,'Use a UTC offset from −12 to +14 in hours, with whole minutes.');
  const bytes=await request.arrayBuffer();
  if(bytes.byteLength>1500000)return fail(413,'CSV exceeds 1,500,000 bytes.');
  let csv;
  try{csv=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{return fail(422,'Send a UTF-8 CSV.');}
  const check=inspect(csv,utcOffset);
  if(check.error)return fail(422,check.error);
  const fingerprint=digest(JSON.stringify([utcOffset,csv]));
  const filename=url.searchParams.get('name')??(meter.name.replace(/[\\/]/g,'-')+'-'+fingerprint.slice(0,10)+'.csv');
  if(!validText(filename,180)||/[\\/]/.test(filename))return fail(400,'Use a plain filename of 1–180 characters.');
  if(!db.prepare('SELECT 1 FROM device_upload_keys WHERE id=? AND token_hash=?').get(meter.id,hash))return denied();
  // Keep the first name across retries. The existing PostgreSQL import key
  // includes the dataset name and serializes duplicate imports per owner.
  db.prepare('INSERT OR IGNORE INTO device_batches(device,fingerprint,name) VALUES(?,?,?)').run(meter.id,fingerprint,filename.trim());
  const receipt=db.prepare('SELECT name,dataset FROM device_batches WHERE device=? AND fingerprint=?').get(meter.id,fingerprint);
  const result=await importCSV(meter.owner,{
    name:receipt.name,csv,deviceId:meter.id,utcOffset,sourceType:'field_sensor',
    notes:'Authenticated device batch. Sensor calibration requires independent verification.'
  });
  if(!receipt.dataset){
    db.exec('BEGIN IMMEDIATE');
    try{
      const first=db.prepare('UPDATE device_batches SET dataset=? WHERE device=? AND fingerprint=? AND dataset IS NULL')
        .run(result.id,meter.id,fingerprint);
      if(first.changes)db.prepare('UPDATE device_upload_keys SET last_upload=?,last_dataset=? WHERE id=?')
        .run(new Date().toISOString(),result.id,meter.id);
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return json({id:result.id,rows:check.rows,mapped:check.mapped,alreadyImported:!!result.alreadyImported,automatic:result.automatic},result.alreadyImported?200:201);
}
export async function routeDevice(db,user,request){
  try{
    const url=new URL(request.url);
    if(url.pathname==='/api/device')return await manage(db,user,request);
    if(url.pathname==='/api/device/upload')return await deliver(db,request,url);
    return fail(404,'Unknown device route.');
  }catch(e){
    if(e.status===429)return fail(429,'Too many requests. Retry later.');
    if(/pilot stores up to|pilot observation limit/i.test(e.message||''))return fail(409,'This workspace has reached its survey storage limit.');
    return fail(503,'The device service could not complete this operation. Retry the original request.');
  }
}
