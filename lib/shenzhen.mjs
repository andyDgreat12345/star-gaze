import {calendarDate} from './satellite.mjs';
export const SHENZHEN_SOURCE={name:'深圳市政府数据开放平台 · 深圳市气象局（台）',station:'Futian Zhuzilin basic station',endpoint:'https://opendata.sz.gov.cn/api/29200_00903511/1/service.xhtml',docs:'https://opendata.sz.gov.cn/data/api/toApiDetails/29200_00903511',terms:'https://opendata.sz.gov.cn/data/api/toApi',cadence:'Daily station summary; not a citywide temperature grid'};
const cache=new Map();
const number=(x,scale,min,max)=>{if(x===null||x===undefined||String(x).trim()==='')return null;const n=Number(x)*scale;return Number.isFinite(n)&&n>=min&&n<=max?n:null;};
export function parseShenzhen(data,date){
 calendarDate(date);
 if(!Array.isArray(data?.data))throw Error('Unexpected Shenzhen API schema. Live contract verification is required.');
 // Date request parameters can describe ingestion time. Always verify the observation date too.
 const rows=data.data.filter(r=>String(r.DDATETIME??'').slice(0,10)===date).map(r=>({date,station_id:String(r.OSSMOID??''),mean_c:number(r.AVGT,.1,-60,60),max_c:number(r.MAXT,.1,-60,60),min_c:number(r.MINT,.1,-60,60),mean_humidity:number(r.AVGU,1,0,100)}));
 return rows.filter(r=>r.station_id&&[r.mean_c,r.max_c,r.min_c,r.mean_humidity].some(v=>v!==null));
}
export async function shenzhenContext(date,key,request=fetch){
 calendarDate(date);const base={requested_date:date,source:SHENZHEN_SOURCE,rows:[],public_redistribution:'Raw source redistribution is not enabled. Platform terms restrict transfer; preserve attribution in derived results.',note:'Daily station values stay separate from instantaneous device readings, regional reanalysis and satellite surface temperature.'};
 if(!key)return {...base,status:'access_required',message:'Connector prepared. A team-owned application key and API subscription are required; no example credential is used.'};
 const old=cache.get(date);if(old?.expires>Date.now())return old.value;
 const url=new URL(SHENZHEN_SOURCE.endpoint),compact=date.replaceAll('-','');for(const [k,v]of Object.entries({appKey:key,page:'1',rows:'100',startDate:compact,endDate:compact}))url.searchParams.set(k,v);
 let value;
 try{
  // The key-bearing URL is never logged, returned to the browser, or used as a public cache key.
  const response=await request(url.toString(),{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error();
  const data=await response.json();if(Number(data?.total)>100)throw Error('Truncated daily response.');const rows=parseShenzhen(data,date);
  // Until source-specific redistribution is cleared, report availability without exposing source rows.
  value={...base,status:rows.length?'connected_reuse_review_required':'no_matching_observations',matching_station_days:rows.length,fetched_at:new Date().toISOString(),message:rows.length?'Authenticated retrieval succeeded. Public numeric release awaits confirmation of the platform reuse terms.':'No matching observation date was returned. No other day is substituted.'};
 }catch{value={...base,status:'unavailable',message:'The Shenzhen request or response validation failed. Check the team subscription and provider availability; credentials are kept server-side.'};}
 cache.set(date,{value,expires:Date.now()+15*60000});if(cache.size>30)cache.delete(cache.keys().next().value);return value;
}
