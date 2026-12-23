import {prepareImport} from './ingestion.mjs';
import {mergeObservations} from './observation-merge.mjs';
export const REFERENCE_OWNER='stargaze-reference';
export const PUBLIC_OWNER='stargaze-public';
export function csvEncode(rows){
 const cols=Object.keys(rows[0]??{}).filter(k=>!['_row','row','source'].includes(k));
 return [cols,...rows.map(r=>cols.map(k=>r[k]??''))].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\n');
}
export function referenceInputs(embedded,referenceCSV){
 return [...new Set(embedded.map(r=>r.source))].map(source=>({name:source,csv:csvEncode(embedded.filter(r=>r.source===source)),notes:'Supplied Star Eye HTML campaign; spectral and GPS quality fields were not retained by that file.'})).concat([{name:'star_eye_data 11.csv',csv:referenceCSV,notes:'Original supplied full-channel CSV. Unzoned timestamps interpreted as UTC+08:00.'}]);
}
export async function bundledReference(embedded,csv){
 const prepared=await Promise.all(referenceInputs(embedded,csv).map(input=>prepareImport(REFERENCE_OWNER,input)));
 const rows=prepared.flatMap(p=>p.rows.map(r=>({...r,owner_id:REFERENCE_OWNER,dataset_ids:[p.dataset.id]})));
 return {datasets:prepared.map(p=>{const {raw_csv,...d}=p.dataset;return {...d,owner_id:REFERENCE_OWNER,status:'ready',row_count:p.rows.length,unique_count:new Set(p.rows.map(r=>r.id)).size,mapped_count:p.rows.filter(r=>r.mapped).length,flagged_count:p.rows.filter(r=>r.flags.some(f=>f!=='calibration_undocumented')).length};}),observations:mergeObservations(rows),runs:[]};
}
