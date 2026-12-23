import {passesAcquisitionQC} from './science.mjs';
// Shared reference campaigns and private uploads may contain the same reading.
// Merge their source links without giving the repeated reading extra weight.
export function mergeObservations(rows){
 const map=new Map();
 for(const r of [...rows].sort((a,b)=>(a.owner_id==='stargaze-reference'?-1:0)-(b.owner_id==='stargaze-reference'?-1:0))){
  const key=JSON.stringify([r.device_id,r.timestamp,r.latitude,r.longitude,r.lux,r.temperature,r.humidity,r.radiance,r.altitude,r.spectrum,r.hdop,r.fix_age_ms,r.satellites]);
  const old=map.get(key);
  if(old){old.dataset_ids=[...new Set([...old.dataset_ids,...r.dataset_ids])];old.flags=[...new Set([...old.flags,...r.flags])];old.usable=old.usable&&r.usable&&passesAcquisitionQC(old.flags);}
  else map.set(key,{...r,usable:r.usable&&passesAcquisitionQC(r.flags),dataset_ids:[...r.dataset_ids],flags:[...r.flags]});
 }
 return [...map.values()].sort((a,b)=>String(a.timestamp).localeCompare(String(b.timestamp)));
}
