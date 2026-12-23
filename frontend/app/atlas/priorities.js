import {sub,district,which,inspectFrame,nightly,populationMeta,collection} from './data.js'

// Keep the broad campaign question separate from the existing near-route
// rechecks. Never generate a street value for an unmeasured area.
export function cityPriorities(sites){
 const recent=nightly.slice(0,7).map(d=>inspectFrame(d))
 const newest=recent[0],last=recent.at(-1)
 const evidence=new Map()
 for(const site of sites){
  const {longitude,latitude}=site
  const area=which(longitude,latitude,sub)
  if(!area)continue
  let next=evidence.get(area)
  if(!next){next={locations:new Set(),sites:0};evidence.set(area,next)}
  next.sites++
  const pixel=newest.get(longitude,latitude)
  if(pixel)next.locations.add(pixel.index)
 }
 const shortlist=[]
 for(const feature of sub.features){
  const {id,en,name,parent}=feature.properties
  const p=populationMeta.stats.subdistricts[id]
  const light=recent.map(f=>f.subs[id]).filter(s=>s.count>=4&&s.share!=null&&s.count>=s.available*.9)
  if(!light.length||!p.valid||p.valid<p.total*.5)continue
  const mean=light.reduce((sum,s)=>sum+s.share,0)/light.length
  const sites=evidence.get(id),count=sites?.locations.size||0
  const coverage=Math.min(1,count/Math.max(1,newest.subs[id].available))
  shortlist.push({id,name:en,local:name,region:district(parent).en,district:parent,bright_pct:mean,
   usable_scenes:light.length,valid_resident_cells:p.valid,residents_2020:p.residents,field_cells:sites?.sites||0,
   visited_pixels:count,total_pixels:newest.subs[id].available,coverage,feature})
 }
 for(const item of shortlist){
  const rank=shortlist.filter(k=>k.residents_2020<item.residents_2020).length/Math.max(1,shortlist.length-1)
  item.score=Number((.4*item.bright_pct+30*rank+30*(1-item.coverage)).toFixed(1))
  item.population_percentile=Number((rank*100).toFixed(1))
  item.bright_pct=Number(item.bright_pct.toFixed(1))
 }
 const used=new Set()
 const rows=shortlist.sort((a,b)=>b.score-a.score||a.id-b.id).filter(r=>{
  if(used.has(r.district))return false
  used.add(r.district);return true
 }).map((r,i)=>({...r,rank:i+1}))
 return {version:'city-priorities-v1',evaluated:shortlist.length,from:last.date,to:newest.date,dates:recent.map(f=>f.date),rows,
  method:'40% average bright-pixel share across available night scenes, 30% rank by estimated 2020 residents and 30% unvisited satellite area. A pixel counts as visited if it contains an eligible site in the selected survey. Each district contributes its highest-scoring subdistrict. The source dates can differ and gap-filled pixels can repeat.',
  limits:'These areas are candidates for a field visit. Scores cannot estimate personal exposure, verify a meter or establish that a road is accessible. Choose a legal, accessible location on site.'}
}
export function exportPriorities(plan){
 const {rows,...details}=plan
 return {...collection(rows.map(({feature,...properties})=>({type:'Feature',properties,geometry:feature.geometry}))),...details,
  credit:'Boundaries © OpenStreetMap contributors and Overture Maps Foundation, ODbL 1.0. NASA GIBS NOAA-20 VIIRS. WorldPop and CIESIN 2020 via Esri CC BY 4.0.'}
}
