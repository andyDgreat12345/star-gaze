export const params=new URLSearchParams(location.search);
export const seed='32f0bfe9685a0df6440252862f1988128cd1b0d1ae000a1afa00f3c91da2a29f';
export const kinds=['Road edge','Entrance','Pedestrian plaza','Residential street','Pedestrian walkway','Pedestrian crossing','Street vicinity','Other outdoor location'];
export const columns=['checkpoint_id','timestamp','latitude','longitude','lux','meter_id','calibration_ref','height_m','orientation'];
export const fmt=(n:any)=>n==null?'—':Number(n).toLocaleString(undefined,{maximumFractionDigits:2});
export async function request(url:string,body?:any){
 const r=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 let d;try{d=await r.json();}catch{throw Error('The server could not return a report. Try again.');}
 if(!r.ok)throw Error(d.error||'Could not complete this request.');return d;
}
export function download(name:string,data:string,type='text/csv'){
 const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function csv(rows:any[][]){return rows.map(row=>row.map(x=>'"'+(typeof x==='string'&&/^[=+@\-\t\r]/.test(x)?"'"+x:String(x??'')).replaceAll('"','""')+'"').join(',')).join('\r\n');}
export function blindSheet(points:any[]){
 const rows=points.map(c=>[c.id,'','','','','','','','',c.label,c.kind,c.latitude,c.longitude]);
 download('star-gaze-blind-checkpoints.csv',csv([[...columns,'planned_label','outdoor_setting','planned_latitude','planned_longitude'],...rows]));
}
export function planFile(name:string,center:any,radius:number,tolerance:any,points:any[]){
 return {format:'star-gaze-checkpoints-v1',name,center:{latitude:center.latitude,longitude:center.longitude},radius_m:radius,tolerance_lx:Number(tolerance),checkpoints:points.map(({id,label,kind,latitude,longitude}:any)=>({id,label,kind,latitude,longitude}))};
}
export function readPlan(text:string){
 const p=JSON.parse(text),coords=(v:any)=>v&&Number.isFinite(v.latitude)&&Math.abs(v.latitude)<=85&&Number.isFinite(v.longitude)&&Math.abs(v.longitude)<=180;
 if(p.format!=='star-gaze-checkpoints-v1'||typeof p.name!=='string'||p.name.length>100||!coords(p.center)||!Number.isFinite(p.radius_m)||p.radius_m<50||p.radius_m>1000||!Number.isFinite(p.tolerance_lx)||p.tolerance_lx<=0||p.tolerance_lx>200000||!Array.isArray(p.checkpoints)||!p.checkpoints.length||p.checkpoints.length>40)throw Error('Choose a valid Star Gaze checkpoint plan.');
 const ids=new Set();
 for(const c of p.checkpoints){
  if(!coords(c)||typeof c.id!=='string'||!/^[A-Za-z0-9_-]{1,32}$/.test(c.id)||ids.has(c.id)||typeof c.label!=='string'||!c.label.trim()||c.label.length>80||!kinds.includes(c.kind))throw Error('Invalid location in the checkpoint plan.');
  ids.add(c.id);
 }
 return planFile(p.name,p.center,p.radius_m,p.tolerance_lx,p.checkpoints);
}
export async function readFile(file:File|undefined){
 if(!file)throw Error('Choose a CSV file.');if(file.size>1500000)throw Error('Use a CSV under 1.5 MB.');return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
}
