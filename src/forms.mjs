import {snapshot,rawDataset,importCSV} from './repository.mjs';
import {REFERENCE_OWNER} from '../lib/reference-data.mjs';
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const page=(title,content)=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Star Gaze</title><link rel="stylesheet" href="/forms.css"><main><nav><a href="/city">3D streets</a> · <a href="/testing#tab=analysis">Analysis</a> · <a href="/testing#tab=upload">Upload CSV</a> · <a href="/map">Observation map</a> · <a href="/contributions">My contributions</a> · <a href="/account">Account</a></nav><h1>${esc(title)}</h1>${content}</main></html>`;
export function accountPage(user,next=''){if(user)return page('Your account',`<p>Signed in as ${esc(user.displayName)}.</p><form method="post" action="/logout"><button>Sign out</button></form>`);
 return page('Contributor access',`<p>Anyone can browse the map. Create an account to upload a field CSV and keep it private across visits.</p><form method="post"><input type="hidden" name="next" value="${esc(next)}"><label>Username (3–40 letters, digits, underscores or hyphens)<input name="name" required autocomplete="username" minlength="3" maxlength="40"></label><label>Password (12–128 characters)<input type="password" required name="password" minlength="12" maxlength="128"></label><button formaction="/login">Sign in</button> <button formaction="/register">Create account</button></form>`);
}
export async function contributionsPage(db,user){
 const {datasets}=await snapshot(user.userId);
 const files=datasets.filter(d=>d.owner_id===user.userId);
 const items=files.map(d=>{
  const state=db.prepare('SELECT state FROM reviews WHERE id=? AND owner=?').get(d.id,user.userId)?.state;
  return `<article id="d-${d.id}"><h2>${esc(d.name)}</h2><p>${d.row_count} source rows · ${d.mapped_count} geotagged · ${d.flagged_count} flagged</p><a href="/api/lab?action=raw&amp;id=${d.id}">Download my CSV</a>${state?`<p>Publication review · ${esc(state)}</p>`:`<form method="post" action="/submit"><input type="hidden" name="id" value="${d.id}"><label><input type="checkbox" required name="consent" value="yes"> I authorize review and public release of this whole CSV, including its precise locations and timestamps.</label><button>Send for review</button></form>`}</article>`;
 }).join('');
 return page('My contributions',`<p><a href="/map">Open the map and choose Upload data</a></p>${user.reviewer?'<p><a href="/review">Open publication queue</a> · <a href="/verify">Review block reports</a></p>':''}${items||'<p>Your account has no uploads yet.</p>'}`);
}
export async function submit(db,user,form){
 if(form.get('consent')!=='yes')throw Error('Permission to publish is required.');
 const d=(await snapshot(user.userId)).datasets.find(d=>d.owner_id===user.userId&&d.id===form.get('id'));if(!d)throw Error('Choose one of your private uploads.');
 db.prepare('INSERT INTO reviews(id,owner,name) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING').run(d.id,user.userId,d.name);
}
export function reviewPage(db){
 const rows=db.prepare("SELECT r.*,a.name AS contributor FROM reviews r JOIN accounts a ON a.id=r.owner WHERE state='pending' ORDER BY requested").all();
 return page('Publication queue',rows.map(r=>`<article><h2>${esc(r.name)}</h2><p>Submitted by ${esc(r.contributor)}</p><a href="/review-file?id=${r.id}">Inspect submitted CSV</a><form method="post" action="/decide"><input name="id" type="hidden" value="${r.id}"><button name="decision" value="publish">Publish to the public map</button> <button name="decision" value="decline">Decline</button></form></article>`).join('')||'<p>No submissions await review.</p>');
}
const inProgress=new Set();
export async function decide(db,user,form){
 const id=form.get('id'),decision=form.get('decision');if(!['publish','decline'].includes(decision))throw Error('Unknown decision.');
 const r=db.prepare('SELECT * FROM reviews WHERE id=?').get(id);if(!r)throw Error('Submission unavailable.');
 if(r.state!=='pending')return;
 if(inProgress.has(id))throw Error('This submission is being reviewed. Refresh to see the decision.');
 inProgress.add(id);try{
  let publicId=null;
  if(decision==='publish'){
   const d=(await snapshot(r.owner)).datasets.find(d=>d.owner_id===r.owner&&d.id===r.id);
   if(!d)throw Error('Original dataset is unavailable.');
   const raw=await rawDataset(r.owner,r.id);
   const published=await importCSV(REFERENCE_OWNER,{name:d.name,csv:raw.raw_csv,sourceType:d.source_type,deviceId:d.device_id,utcOffset:d.utc_offset,calibrationId:d.calibration_id,notes:d.notes});
   publicId=published.id;
  }
  db.prepare("UPDATE reviews SET state=?,reviewer=?,decided=CURRENT_TIMESTAMP,public_id=? WHERE id=? AND state='pending'").run(decision==='publish'?'published':'declined',user.userId,publicId,id);
 }finally{inProgress.delete(id);}
}
