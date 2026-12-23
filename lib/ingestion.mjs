import {parseCSV,normalizeRow,fingerprint} from './science.mjs';
export async function sha256(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');}
export async function prepareImport(owner,input){
 const {name,csv,sourceType='field_sensor',deviceId='star-eye-legacy',utcOffset=8,calibrationId=null,notes=''}=input;
 if(typeof name!=='string'||!name.trim()||name.length>180)throw Error('Dataset name is required (180 characters maximum).');
 if(typeof csv!=='string'||new TextEncoder().encode(csv).length>1500000)throw Error('CSV must be smaller than 1.5 MB.');
 if(!['field_sensor','public_reference'].includes(sourceType))throw Error('Invalid source type.');
 if(!Number.isFinite(utcOffset)||utcOffset< -12||utcOffset>14)throw Error('Invalid UTC offset.');
 if(typeof deviceId!=='string'||!deviceId.trim()||deviceId.length>100)throw Error('Device/source ID is required.');
 if(calibrationId!==null&&(typeof calibrationId!=='string'||calibrationId.length>150))throw Error('Invalid calibration reference.');
 if(typeof notes!=='string'||notes.length>2000)throw Error('Notes must be under 2,000 characters.');
 if(csv.split(/[\r\n]/,1)[0].split(',').length>256)throw Error('Maximum 256 CSV columns.');
 const raw=parseCSV(csv);if(raw.length>5000)throw Error('Maximum 5,000 rows per upload.');
 const columns=Object.keys(raw[0]);
 if(!columns.some(k=>['latitude','lat'].includes(k))||!columns.some(k=>['longitude','lon','lng'].includes(k)))throw Error('The CSV needs latitude and longitude columns.');
 if(!columns.some(k=>['local_timestamp','timestamp','datetime'].includes(k)))throw Error('The CSV needs timestamp or local_timestamp, including seconds.');
 if(sourceType==='field_sensor'&&!columns.some(k=>['lux','illuminance_lux'].includes(k)))throw Error('The field CSV needs a lux column.');
 const id=await sha256(JSON.stringify([owner,name,csv,deviceId,utcOffset,calibrationId]));
 const rows=await Promise.all(raw.map(async raw=>{const r=normalizeRow(raw,{utcOffset,calibrationId});return {...r,id:await sha256(owner+'|'+fingerprint(r,deviceId)),device_id:deviceId};}));
 return {dataset:{id,name,source_type:sourceType,device_id:deviceId,utc_offset:utcOffset,calibration_id:calibrationId,raw_csv:csv,notes},rows};
}
