import {auditField} from '../lib/field-audit.mjs';
import {join} from 'node:path';
import {openStreetContext} from '../lib/street-context.mjs';
import {campaignRows} from '../lib/block-verification.mjs';
import {fieldSites,fieldIndex,screenField,FIELD_METHOD} from '../lib/field-gradient.mjs';
import {summarize,filterRows,siteKey} from '../lib/science.mjs';
import {detectChanges} from '../lib/insights.mjs';
import {REFERENCE_OWNER} from '../lib/reference-data.mjs';

export const REPORT_VERSION='upload-survey-v1';
let db,streets,version;
const publicPack='StarGaze-street-context.sqlite';
export function initUploadAnalysis(database,root){
 db=database;streets=openStreetContext(join(root,'public','downloads',publicPack));
 version=['audit-3',REPORT_VERSION,FIELD_METHOD,streets.meta.source_sha256,streets.meta.bbox.join(',')].join('/');
 db.exec('CREATE TABLE IF NOT EXISTS survey_import_work(owner TEXT NOT NULL,dataset TEXT NOT NULL,queued_at INTEGER NOT NULL,PRIMARY KEY(owner,dataset))');
 db.exec('CREATE TABLE IF NOT EXISTS upload_reports(owner TEXT NOT NULL,dataset TEXT NOT NULL,version TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(owner,dataset))');
}
export function trackSurveyImport(owner,id){
 db.prepare('INSERT OR IGNORE INTO survey_import_work VALUES(?,?,?)').run(owner,id,Date.now());
}
export function finishSurveyImport(owner,id){
 db.prepare('DELETE FROM survey_import_work WHERE owner=? AND dataset=?').run(owner,id);
}
export async function recoverSurveyImports(snapshot,rawDataset){
 const pending=db.prepare('SELECT * FROM survey_import_work ORDER BY queued_at LIMIT 50').all();
 for(const {owner,dataset,queued_at} of pending){
  try{
   if(savedUploadReport(owner,dataset)){finishSurveyImport(owner,dataset);continue;}
   const scope=await snapshot(owner),campaign=scope.datasets.find(d=>d.id===dataset&&d.owner_id===owner);
   if(!campaign){
    // An interrupted measurement commit may have no record. Let active uploads finish.
    if(Date.now()-queued_at>86400000)finishSurveyImport(owner,dataset);
    continue;
   }
   if(campaign.source_type==='field_sensor'){
    const raw=await rawDataset(owner,dataset);analyzeUpload(owner,campaign,raw.raw_csv,scope);
   }
   finishSurveyImport(owner,dataset);
  }catch{console.error('Saved upload analysis will retry.');}
 }
}
export const inspectionRoads=()=>streets.referenceRoads();
export function streetCandidates(sites,wide=true,block){
 const matches=streets.match(sites,block),index=fieldIndex(sites,wide);
 return {...matches,candidates:matches.candidates.map(c=>({...c,prediction:index.estimate(c)}))};
}
export function savedUploadReport(owner,id){
 const hit=db.prepare('SELECT body FROM upload_reports WHERE dataset=? AND owner IN (?,?) AND version=? LIMIT 1').get(id,owner,REFERENCE_OWNER,version);
 return hit?JSON.parse(hit.body):null;
}
const localDay=r=>new Date(Date.parse(r.timestamp)+8*3600000).toISOString().slice(0,10);
function compareNights(survey,dataset,date,snapshot){
 const filters={utcOffset:8,hourStart:20,hourEnd:24};
 const target=filterRows(survey,{...filters,date}).filter(r=>r.ambient_status==='eligible');
 const sites=new Set(target.map(r=>siteKey(r,100)));
 const comparisons=(snapshot?.datasets||[]).filter(d=>d.source_type==='field_sensor'&&d.device_id===dataset.device_id&&
  (d.calibration_id||null)===(dataset.calibration_id||null));
 const ids=new Set(comparisons.map(d=>d.id));
 const archive=(snapshot?.observations||[]).filter(r=>r.device_id===dataset.device_id&&r.dataset_ids?.some(id=>ids.has(id)));
 const earlier=filterRows(archive.length?screenField(archive,comparisons):survey,filters).filter(r=>
  r.ambient_status==='eligible'&&localDay(r)<date&&sites.has(siteKey(r,100)));
 const previous=[...new Set(earlier.map(localDay))].sort().at(-1);
 const result=detectChanges([...earlier.filter(r=>localDay(r)===previous),...target],{filters,dateA:previous,dateB:date});
 return {...result,hours_local:[20,24]};
}
export function analyzeUpload(owner,dataset,csv,history){
 if(dataset.source_type!=='field_sensor')return null;
 const existing=savedUploadReport(owner,dataset.id);if(existing)return existing;
 const audit=auditField(csv,dataset,{now:new Date().toISOString()});
 const blocked=new Set(audit.rows.filter(r=>r.status==='excluded').map(r=>r.row));
 const rows=campaignRows(dataset,csv).map(r=>blocked.has(r.raw._row)?{...r,ambient_status:'acquisition_excluded'}:r),usable=rows.filter(r=>r.ambient_status==='eligible');
 // The observation map uses UTC+08. Explicit offsets in each CSV are normalized on import.
 const dates=[...new Set(usable.map(localDay))].sort();
 const date=dates.at(-1)||null;
 const latest=usable.at(-1);
 const hourStart=latest?Math.floor(new Date(Date.parse(latest.timestamp)+8*3600000).getUTCHours()/4)*4:0;
 const hourEnd=latest?hourStart+4:24;
 const selected=date?filterRows(rows,{date,utcOffset:8,hourStart,hourEnd}):[];
 const ambient=selected.filter(r=>r.ambient_status==='eligible'),sites=fieldSites(ambient);
 const changes=compareNights(rows,dataset,date,history);
 const report={version:REPORT_VERSION,method:FIELD_METHOD,dataset:dataset.id,created_at:new Date().toISOString(),default_date:date,dates,
  quality:{unique:rows.length,eligible:usable.length,transients:rows.filter(r=>r.ambient_status==='possible_transient').length,
   excluded:rows.filter(r=>r.ambient_status==='acquisition_excluded').length},
  selection:{date,utc_offset:8,hour_start:hourStart,hour_end:hourEnd,eligible:ambient.length,sites:sites.length},
  surface:{method:FIELD_METHOD,cell_size_m:20,sampled_cells:sites},
  environment:{lux:summarize(ambient,'lux'),temperature:summarize(selected,'temperature'),humidity:summarize(selected,'humidity'),blue_share:summarize(selected,'blue_share')},
  changes:{...changes,hours_local:[20,24]},places:streetCandidates(sites)};
 // Screened evidence is stored alongside the original automatic report, even without a browser open.
 const eligiblePlaces=streetCandidates(audit.sites);
 if(eligiblePlaces.candidates.length) audit.next=auditField(csv,dataset,{places:eligiblePlaces,now:report.created_at}).next;
 report.audit=audit;
 db.prepare('INSERT INTO upload_reports(owner,dataset,version,body) VALUES(?,?,?,?) ON CONFLICT(owner,dataset) DO UPDATE SET version=excluded.version,body=excluded.body').run(owner,dataset.id,version,JSON.stringify(report));
 return report;
}
