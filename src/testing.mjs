import {listTestingSurveys,rawDataset,snapshot} from './repository.mjs';
import {savedUploadReport,analyzeUpload} from './upload-analysis.mjs';
import {readOwner} from './auth.mjs';
import {REFERENCE_OWNER} from '../lib/reference-data.mjs';
import {auditField} from '../lib/field-audit.mjs';

export async function testingSurvey(user,url){
 const owner=readOwner(user);
 const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
 try{
  const list=await listTestingSurveys(owner);
  const id=url.searchParams.get('id');
  const describe=d=>({id:d.id,name:d.name,deviceId:d.device_id,calibrationId:d.calibration_id,utcOffset:d.utc_offset,created:d.created_at,count:d.row_count,access:d.owner_id===REFERENCE_OWNER?'Published':'Private'});
  if(!id)return reply({account:user?.displayName||null,reviewer:!!user?.reviewer,surveys:list.map(describe)});
  const ds=list.find(d=>d.id===id);
  if(!ds)return reply({error:'Survey unavailable. Check your account.'},404);
  let report=savedUploadReport(owner,ds.id);
  if(!report){
   const raw=await rawDataset(owner,id);
   report=analyzeUpload(ds.owner_id,ds,raw.raw_csv,await snapshot(ds.owner_id));
  }
  const pid=url.searchParams.get('previous');
  let audit=report.audit;
  if(pid){
   const prev=list.find(d=>d.id===pid);
   if(!prev||prev.id===id)return reply({error:'Choose a different accessible survey for comparison.'},400);
   const [current,earlier]=await Promise.all([rawDataset(owner,id),rawDataset(owner,pid)]);
   const changes=auditField(current.raw_csv,ds,{previous:{dataset:prev,csv:earlier.raw_csv}}).changes;
   audit={...audit,changes};
  }
  return reply({survey:describe(ds),audit,generated:report.created_at,previous:pid});
 }catch(e){return reply({error:'The survey could not be analyzed. Check the export and try again.'},422);}
}
