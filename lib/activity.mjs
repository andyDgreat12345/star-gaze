import {parseCSV,median,timestampISO,distance} from './science.mjs';
import {fieldCell} from './field-gradient.mjs';

export const countHeader='timestamp,latitude,longitude,pedestrian_count,duration_minutes';
function ranks(values){
 const order=values.map((value,i)=>({value,i})).sort((a,b)=>a.value-b.value),result=[];
 for(let start=0;start<order.length;){
  let end=start+1;
  while(end<order.length&&order[end].value===order[start].value)end++;
  for(let i=start;i<end;i++)result[order[i].i]=(start+end-1)/2;
  start=end;
 }
 return result;
}
function rankCorrelation(a,b){
 const x=ranks(a),y=ranks(b),center=(x.length-1)/2;
 let xy=0,xx=0,yy=0;
 for(let i=0;i<x.length;i++){const u=x[i]-center,v=y[i]-center;xy+=u*v;xx+=u*u;yy+=v*v;}
 return xx&&yy?xy/Math.sqrt(xx*yy):null;
}
export function compareCounts(text,rows){
 const records=parseCSV(text);
 if(!countHeader.split(',').every(k=>Object.hasOwn(records[0],k)))throw Error('Use the five column names in the count template.');
 const measured=rows.filter(r=>r.ambient_status==='eligible').map(r=>({...r,ms:Date.parse(r.timestamp),cell:fieldCell(r)}));
 const groups=new Map(),seen=new Set();let matched=0,duplicates=0;
 for(const r of records){
  const ts=timestampISO(r.timestamp),latitude=Number(r.latitude),longitude=Number(r.longitude),count=Number(r.pedestrian_count),duration=Number(r.duration_minutes);
  if(!ts||!/(?:Z|[+-]\d\d:\d\d)$/.test(r.timestamp)||[r.latitude,r.longitude,r.pedestrian_count,r.duration_minutes].some(v=>!v.trim())||!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180||!Number.isInteger(count)||count<0||!Number.isFinite(duration)||duration<=0||duration>30)throw Error('Check row '+r._row+'. Use an explicit time zone, valid coordinates, a whole count and a duration up to 30 minutes.');
  const id=[ts,latitude,longitude,duration].join('|');
  if(seen.has(id)){duplicates++;continue;}seen.add(id);
  const mid=Date.parse(ts)+duration*30000;
  const nearby=measured.filter(s=>Math.abs(s.ms-mid)<=900000).map(s=>({s,d:distance(s,{latitude,longitude})})).filter(v=>v.d<=60).sort((a,b)=>a.d-b.d);
  if(!nearby.length)continue;
  matched++;
  const cell=nearby[0].s.cell;
  if(!groups.has(cell))groups.set(cell,{lux:[],rate:[]});
  const g=groups.get(cell);
  g.lux.push(median(nearby.filter(v=>v.s.cell===cell).map(v=>v.s.lux)));
  g.rate.push(count*60/duration);
 }
 const sites=[...groups.values()],rho=sites.length>=10?rankCorrelation(sites.map(s=>median(s.lux)),sites.map(s=>median(s.rate))):null;
 return {counts:records.length,matched,duplicates,sites:sites.length,rho};
}
