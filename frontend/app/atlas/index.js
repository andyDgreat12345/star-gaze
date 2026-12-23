import icons from '../icons.json'
import license from '../cartography/MapLibre-LICENSE.txt'
import readerLicense from '../cartography/Vector-LICENSE.txt'
import centers from './centers.json' with {type:'json'}
import {annualFrame,nightly,dayFrames,cacheDay,clearScene,inspectFrame,paintLayer,imageAt,ramps,ramp,gradient,reg,sub,ward,district,which,clamp,fmt,timeLabel,center,getFresh,addFreshNight,buildChecked,fillRecent,populationFrame,populationMeta,sourceManifest,collection} from './data.js'
import {engine,cityCamera,districtPad,railWidth,bannerHeight,sheet,camera,showLayer,zoneDisplay,toggleSurvey,updateSurvey,updateFieldGrid,readTilePack} from './map.js'
import {bounds3D,surveyData} from './style.js'
import {flatEngine} from './flat.js'
import {makeInset} from './inset.js'
import {streetViewer} from './street.js'
const $=id=>document.getElementById(id)
const on=(id,fn)=>$(id).onclick=fn
const text=(id,value)=>$(id).textContent=value
const press=(id,state)=>$(id).setAttribute('aria-pressed',String(state))
const select=(id,rows,current)=>{
 const el=$(id)
 el.replaceChildren(...rows.map(([v,name])=>new Option(name,v,false,String(v)===String(current))))
}
const unit='nW/cm²/sr'
const radAt=20
const pct=n=>n==null?'—':n.toFixed(1)+'%'
const normPop=n=>n>=1e6?fmt(n/1e6,2)+'M':n>=10000?fmt(n/1e3,1)+'k':fmt(n,0)
const inBounds=(pt,b)=>pt[0]>=b[0]&&pt[0]<=b[2]&&pt[1]>=b[1]&&pt[1]<=b[3]
const dist=(a,b)=>Math.hypot((a[0]-b[0])*102693,(a[1]-b[1])*111195)
function extent(rows){
 return rows.reduce((b,p)=>[Math.min(b[0],p.longitude),Math.min(b[1],p.latitude),Math.max(b[2],p.longitude),Math.max(b[3],p.latitude)],[Infinity,Infinity,-Infinity,-Infinity])
}
const descriptors={
 night:['Night lights','satellite','VIIRS · 500 m','Radiance',unit,['0','10','20','30','38.2+']],
 regions:['Regional gradient','map','VIIRS · 500 m','Bright pixels','%',['0','25','50','75','100']],
 annual:['Annual radiance','moon','EOG · VNL v2.2','Radiance',unit,['0','40','80','120','160+']],
 population:['Population','users','WorldPop','Est. residents','per cell',['0','250','500','750','1k+']],
 day:['True color','sun','VIIRS · 250 m']
}
const anchor=[114.044419,22.550563]
const tier=z=>z>=14?'blocks':z>=11?'wards':'districts'
const duration=n=>matchMedia('(prefers-reduced-motion: reduce)').matches?0:n

export function createAtlas(api){
 const el=$('atlasPage'),host=$('atlasMap'),panel=$('atlasPanel')
 const small=()=>railWidth(host.clientWidth,host.clientHeight)===0
 function pageSize(){
  const rail=railWidth(host.clientWidth,host.clientHeight)
  el.style.setProperty('--rail',rail+'px')
  const banner=bannerHeight(host.clientWidth,host.clientHeight)
  el.classList.toggle('loose',!rail)
  el.classList.toggle('banner',!!banner)
  el.style.setProperty('--band',banner+'px')
 }
 pageSize()
 const street=streetViewer({announce:api.announce,returnToMap:xy=>blocksAt(xy,undefined,undefined,350)})
 const drawInset=makeInset($('atlasLocator'),()=>reset())
 const frameCache=new WeakMap()
 const frameOf=item=>{
  if(!frameCache.has(item))frameCache.set(item,inspectFrame(item))
  return frameCache.get(item)
 }
 const annual=annualFrame()
 let map,loaded=false,flat=false,visible=false,home=true,folded=small(),whenReady
 let lastFields=[],data=surveyData({sites:[]},false),example=false,allowRoute=false,fieldVisible=true,fieldCenter=null,modelPin=anchor
 let area=0,zone=0,hovered=0,tilted=false,locked=false,suppress=false,manual=false
 let night=frameOf(nightly[0]),day=dayFrames[0],source='auto',mode='night',generation=0,applied='',dayImage=null
 let clicked=null,pointInfo=null,prevSize,refreshing=false,prevZoom,checkTimer,gridAt=null
 const lastRefresh={night:buildChecked,day:buildChecked}
 const sizes=()=>[host.clientWidth,host.clientHeight]
 const getZoom=()=>map?.getZoom()??cityCamera(host).zoom
 let wheelAim=null,lastDetail,explicit=false,fieldDate='',streetPin=null
 const detail=()=>getZoom()>=11||!!zone||!!area&&explicit
 const stage=()=>getZoom()>=14?'blocks':getZoom()>=threshold()||mode==='regions'||area?'regions':'wide'
 const threshold=()=>Math.min(10.32,cityCamera(host).zoom+.5)
 const frame=()=>mode==='annual'?annual:night
 const areaData=f=>zone?f.subs[zone]:f.regs[area]
 const popStats=()=>zone?populationMeta.stats.subdistricts[zone]:populationMeta.stats.regional[area]
 const focus=()=>zone?ward(zone):area?district(area):null
 const districtList=reg.features.map(f=>[f.id,f.properties.en+' · '+f.properties.zh]).sort((a,b)=>a[1].localeCompare(b[1]))
 select('atlasDistrict',[[0,'All Shenzhen · 深圳市'],...districtList],0)
 function fold(v){
  folded=v;panel.classList.toggle('folded',v);$('atlasFold').setAttribute('aria-expanded',!v)
  panel.scrollTop=0
 }
 fold(folded)
 on('atlasFold',()=>fold(!folded));on('atlasExpand',()=>fold(false))
 function dates(){
  const isDay=mode==='day'
  select('atlasDate',(isDay?dayFrames:nightly).map((d,i)=>[d.date,timeLabel(d.date)+(i===0?' · newest':isDay&&d.date===clearScene?' · clearer scene':'')]),isDay?day.date:night.date)
 }
 dates()
 // A line shows the change in bright-pixel share, using the observations
 // at the selected district or neighborhood. Missing dates break the line.
 function displayDays(daytime){
  const dates=(daytime?dayFrames:nightly).slice().reverse()
  const selected=daytime?day.date:night.date
  const shares=dates.map(d=>daytime?null:areaData(frameOf(d)).share)
  const numbers=shares.filter(Number.isFinite)
  const first=Math.min(...numbers),last=Math.max(...numbers)
  const height=Math.max(10,last-first)
  const low=Math.max(0,Math.min(100-height,(first+last-height)/2))
  const days=$('atlasDays')
  days.style.setProperty('--n',dates.length)
  days.setAttribute('aria-label',daytime?'Recent daytime observations':'Recent nights · bright pixel share')
  let series=''
  if(numbers.length){
   const y=v=>(1-(v-low)/height)*24+5
   const x=i=>(i+.5)*36
   let segments='',points=''
   shares.forEach((value,i)=>{
    if(!Number.isFinite(value))return
    const start=Number.isFinite(shares[i-1])&&(Date.parse(dates[i].date)-Date.parse(dates[i-1].date)===86400000)
    segments+=(start?'L':'M')+x(i)+' '+y(value)
    const active=dates[i].date===selected
    points+='<circle cx="'+x(i)+'" cy="'+y(value)+'" r="'+(active?4.3:2.6)+'" fill="'+(active?'var(--seal)':'var(--leaf)')+'" stroke="'+(active?'var(--seal)':'currentColor')+'" stroke-width="1.4"/>'
   })
   const spread=pct(first)+(pct(first)!==pct(last)?' – '+pct(last):'')
   series='<div class="nightPlot" aria-hidden="true"><div><span>Bright pixels</span><span>'+spread+'</span></div><svg viewBox="0 0 '+(dates.length*36)+' 34" preserveAspectRatio="none"><path d="'+segments+'" stroke="currentColor" stroke-width="1.4" fill="none"/>'+points+'</svg></div>'
  }
  days.innerHTML=series+dates.map((d,i)=>{
   const label=timeLabel(d.date,true)+(daytime?' · True color':' · '+pct(shares[i])+' at or above 20 '+unit)
   const weekday=new Date(d.date+'T00:00:00Z').toLocaleDateString('en',{weekday:'short',timeZone:'UTC'})
   return '<button title="'+label+'" aria-label="'+label+'" data-date="'+d.date+'" aria-pressed="'+(d.date===selected)+'"><i>'+weekday+'</i>'+d.date.slice(-2)+'</button>'
  }).join('')
 }
 function refreshPanel(){
  const a=district(area),b=ward(zone),stat=areaData(frame()),pop=popStats()
  const [title,,product,measure,units,ticks]=descriptors[mode]
  const isPop=mode==='population',isDay=mode==='day',isSingle=isDay||isPop||mode==='annual'
  const date=isPop?'2020':isDay?timeLabel(day.date):mode==='annual'?'2025':timeLabel(night.date)
  $('atlasUp').hidden=!area
  text('atlasCrumb',b?a.en.toUpperCase()+' · '+b.name:a?'SHENZHEN · '+a.zh:'CHINA · 深圳市')
  const place=b?.en||a?.en||'Shenzhen'
  text('atlasPlace',place)
  panel.classList.toggle('long-name',place.length>9)
  drawInset(area,zone,zone?centers.subdistricts[zone]:null)
  $('atlasDistrict').value=area
  $('atlasWardWrap').hidden=!a
  if(a){
   const rows=sub.features.filter(f=>f.properties.parent===area).map(f=>[f.id,f.properties.en+' · '+f.properties.name]).sort((a,b)=>a[1].localeCompare(b[1]))
   select('atlasWard',[[0,'All of '+a.en],...rows],zone)
   text('atlasWardName',b?'In '+a.en+' · Change subdistrict':rows.length+' subdistricts')
  }
  $('atlasLayer').value=source
  text('atlasLayerTitle',title)
  $('atlasAuto').hidden=source!=='auto'
  $('atlasLayer').title=source==='auto'?'Automatic by zoom · Change layer':'Choose a map layer'
  dates();$('atlasDate').disabled=isSingle&&!isDay
  $('atlasDate').parentElement.classList.toggle('fixed',isSingle&&!isDay)
  text('atlasProduct',product.startsWith('VIIRS')&&innerWidth>=980?'NASA '+product:product);text('atlasDateText',date)
  $('atlasSync').hidden=isSingle&&!isDay
  $('atlasLegend').hidden=isDay
  $('atlasCompactRamp').hidden=isDay
  $('atlasSmallScale').hidden=isDay
  if(!isDay)$('atlasSmallScale').innerHTML='<span>'+ticks[0]+'</span><span>'+units+'</span><span>'+ticks.at(-1)+'</span>'
  if(!isDay){
   text('atlasUnit',measure);text('atlasMeasure',units)
   $('atlasRamp').style.background=$('atlasCompactRamp').style.background=gradient(ramps[mode])
   $('atlasTicks').replaceChildren(...ticks.map(n=>{const t=document.createElement('span');t.textContent=n;return t}))
  }
  const compactTitle=mode==='regions'?'Regions':mode==='annual'?'Annual':title
  text('atlasSummary',isDay?'True color · '+date:isPop?normPop(pop.residents)+' residents · 2020':compactTitle+' · '+(mode==='annual'?'2025':timeLabel(night.date,true))+' · '+pct(stat.share))
  $('atlasExpand').setAttribute('aria-label',$('atlasSummary').textContent+(isDay||isPop?'':'. Share of valid pixels at or above '+radAt+' '+unit)+'. Open map details')
  $('atlasValue').hidden=false
  if(isDay){
   text('atlasNumber','');text('atlasDescription','Daytime satellite image')
   text('atlasCount','Clouds may obscure the surface.')
   if(clearScene&&day.date!==clearScene&&dayFrames.find(f=>f.date===clearScene)){
    const clear=document.createElement('button')
    clear.id='atlasClear';clear.textContent='Try '+timeLabel(clearScene,true)+' for a clearer view'
    clear.onclick=()=>chooseDate(clearScene)
    $('atlasCount').append(clear)
   }
  }else if(isPop){
   text('atlasNumber',normPop(pop.residents));text('atlasDescription','estimated residents')
   text('atlasCount',fmt(pop.valid)+' of '+fmt(pop.total)+' cells have estimates')
  }else{
   text('atlasNumber',pct(stat.share))
   text('atlasDescription','of pixels at or above '+radAt+' '+unit)
   text('atlasCount',fmt(stat.bright)+' of '+fmt(stat.count)+' valid pixels'+(stat.available>stat.count?' · '+fmt(stat.available-stat.count)+' missing':''))
  }
  $('atlasDays').hidden=isSingle&&!isDay
  if(!isSingle||isDay){
   displayDays(isDay)
  }
  text('atlasCompareTitle',area?'Compare subdistricts':'Compare districts')
  $('atlasField').setAttribute('aria-checked',fieldVisible)
  $('atlasField').disabled=!data.field.length
  const bounds=map?.getBounds(),inView=bounds&&data.field.some(p=>bounds.contains([p.longitude,p.latitude]))
  $('atlasFieldInfo').textContent=data.field.length?(fieldDate?fieldDate+' · ':'')+fmt(data.field.length)+(data.field.length===1?' cell':' cells')+' · lux'+(!fieldVisible?' · hidden':inView?'':' · off screen'):'No eligible cells on this map'
  $('atlasLux').hidden=!(fieldVisible&&inView&&getZoom()>=13)
  $('atlasLux').firstElementChild.style.background=gradient(ramps.lux)
  $('atlasSurvey').disabled=!data.field.length
  const near=nearModel()
  $('atlasSurvey').querySelector('span').textContent=near?'Open Futian 3D':inField()&&allowRoute?'Zoom to route':'Find survey'
  $('atlasMobileField').hidden=!data.field.length
  $('atlasMobileField').querySelector('span').textContent=near?'Open Futian 3D':inField()&&allowRoute?'Zoom to measured route':'Find field survey'
  $('atlasStreet').disabled=flat
  $('atlasStreet').title=allowRoute&&(near||!area&&home)?'Open the surveyed route in Futian':'Explore a nearby street at eye level'
  $('atlasBlocks').disabled=flat;$('atlasTilt').disabled=flat
  applyStage()
 }
 function applyStage(){
  const st=stage()
  el.dataset.stage=st;el.dataset.mode=mode;el.dataset.area=area;el.dataset.zone=zone
  el.dataset.date=mode==='annual'?'2025':mode==='population'?'2020':mode==='day'?day.date:night.date
  for(const [key,id] of [['wide','atlasWide'],['regions','atlasRegions'],['blocks','atlasBlocks']])press(id,key===st)
  press('atlasTilt',!!map&&map.getPitch()>5)
  text('atlasHint',flat?'2D mode · Enable WebGL 2 for buildings':st==='wide'?'Select a district or zoom in to explore':st==='regions'?(getZoom()>=12?'Zoom in for 3D buildings':detail()?'Select a subdistrict to explore':'Select a district to compare neighborhoods'):nearModel()?'Zoom closer for the measured Futian route':'Select a building · Heights include estimates')
 }
 function paint(force=false){
  if(!loaded)return
  const z=getZoom(),auto=z>=threshold()||area?'regions':'night'
  mode=source==='auto'?auto:source
  const id=mode+'-'+night.date+'-'+day.date
  if(applied===id&&!force){
   if(lastDetail!==detail()){lastDetail=detail();zoneDisplay(map,mode==='regions',lastDetail)}
   applyStage();return
  }
  applied=id
  const my=++generation
  const render=image=>{
   if(my!==generation)return
   const f=frame(),raw=mode==='population'?populationFrame:f
   const c=mode==='regions'?null:paintLayer(raw,mode,image)
   lastDetail=detail();showLayer(map,f,mode,c,lastDetail)
   refreshPanel()
   if(clicked)inspect(clicked,pointInfo)
  }
  if(mode==='day'&&!dayImage){
   imageAt(day.data).then(img=>{if(my===generation){dayImage=img;render(img)}}).catch(()=>{source='auto';paint();api.announce('The daytime image could not load.')})
  }else render(dayImage)
 }
 function chooseDate(date){
  if(mode==='day'){
   const d=dayFrames.find(d=>d.date===date)
   if(d){day=d;dayImage=null;paint(true)}
   return
  }
  const d=nightly.find(d=>d.date===date)
  if(!d)return
  night=frameOf(d);paint(true)
 }
 $('atlasDate').onchange=e=>chooseDate(e.target.value)
 $('atlasDays').onclick=e=>{const btn=e.target.closest('[data-date]');if(btn)chooseDate(btn.dataset.date)}
 $('atlasLayer').onchange=e=>{source=e.target.value;paint();scheduleCheck();if(small())fold(true)}
 async function checkNASA(automatic=false){
  if(refreshing)return
  const daytime=mode==='day',was=daytime?day.date:night.date
  const sync=$('atlasSync')
  syncing(true)
  function syncing(v){refreshing=v;sync.disabled=v;sync.setAttribute('aria-busy',v)}
  try{
   const fresh=await getFresh(daytime)
   const previous=daytime?dayFrames[0].date:nightly[0].date
   const follow=was===(daytime?day.date:night.date)&&(!automatic||was===previous)
   if(daytime){
    if(!cacheDay(fresh))throw Error('The returned daytime scene is older.')
    if(follow||!dayFrames.includes(day)){day=fresh;dayImage=null}
   }else{
    if(!addFreshNight(fresh))throw Error('The returned night image is older.')
    if(follow||!nightly.some(d=>d.date===night.date))night=frameOf(fresh)
    dates()
   }
   lastRefresh[daytime?'day':'night']=Date.now();paint(true)
   fillRecent(daytime,()=>{
    if(!nightly.some(f=>f.date===night.date))night=frameOf(nightly[0])
    if(!dayFrames.some(f=>f.date===day.date)){day=dayFrames[0];dayImage=null}
    if(visible)paint(true)
   })
   sync.title='Checked NASA · '+timeLabel(fresh.date)
   if(!automatic&&visible)api.announce('NASA verified · '+(daytime?'Daytime':'Night lights')+' · '+timeLabel(fresh.date))
  }catch(e){
   const detail=e.name==='AbortError'?'The check timed out.':e.name==='TypeError'?'Check the network connection.':e.message
   sync.title=detail+' Showing saved imagery.'
   if(!automatic&&visible)api.announce('Keeping '+timeLabel(daytime?day.date:night.date)+'. '+detail,7500)
  }finally{syncing(false)}
 }
 on('atlasSync',()=>checkNASA())
 function scheduleCheck(){
  clearTimeout(checkTimer)
  if(!visible||document.hidden||!navigator.onLine||location.hash==='#test')return
  const slot=mode==='day'?'day':'night'
  const stale=3*3600000-(Date.now()-lastRefresh[slot])
  checkTimer=setTimeout(async()=>{if(visible&&!document.hidden){await checkNASA(true);if(Date.now()-lastRefresh[slot]>=3*3600000)checkTimer=setTimeout(scheduleCheck,15*60000);else scheduleCheck()}},Math.max(2800,stale))
 }
 window.addEventListener('online',scheduleCheck)
 document.addEventListener('visibilitychange',scheduleCheck)

 function showCompare(){
  const index=area,level=index?'subdistricts':'regional',st=frame(),an=mode==='annual'
  const f=index?sub:reg,rs=index?st.subs:st.regs
  const rows=f.features.filter(p=>!index||p.properties.parent===index).sort((a,b)=>(rs[b.id].share??-1)-(rs[a.id].share??-1))
  const title=(district(index)?.en||'Shenzhen')+' · '+(index?'Subdistricts':'Districts')
  const display=rows.map(d=>{
   const {en}=d.properties,{id}=d,n=rs[id],pop=populationMeta.stats[level][id]
   const v=n.share??0
   return '<button data-area="'+id+'" title="'+fmt(n.bright)+' of '+fmt(n.count)+' pixels · '+fmt(pop.residents)+' estimated residents in 2020"><span>'+en+'</span><i><b style="width:'+v+'%;background:rgb('+ramp(ramps.regions,v).join(',')+')"></b></i><span>'+pct(n.share)+'</span><small>'+normPop(pop.residents)+'</small>'+icons['chevron-right']+'</button>'
  }).join('')
  api.dialog(title,'<p>'+(an?'EOG 2025 average':timeLabel(night.date)+' · VIIRS')+' · Share of valid pixels at or above 20 '+unit+'. Select a row to zoom in.</p><div class="atlasCol"><span>Area</span><span></span><span>Bright</span><span>Pop. 2020</span><span></span></div><div id="atlasRows">'+display+'</div><p>WorldPop estimates cover valid grid cells. The light threshold is for comparison only.</p><button class="btn" id="atlasExport">'+icons.download+'Export area values</button>',true)
  $('atlasRows').onclick=e=>{
   const row=e.target.closest('[data-area]');if(!row)return
   api.close();source=an?'annual':'auto'
   if(index)toWard(+row.dataset.area)
   else toDistrict(+row.dataset.area)
  }
  on('atlasExport',exportAreas)
 }
 function exportAreas(){
  const f=frame()
  const features=[reg,sub].flatMap((set,i)=>set.features.map(g=>{
   const {id}=g,stats=i?f.subs[id]:f.regs[id],pop=populationMeta.stats[i?'subdistricts':'regional'][id]
   return {type:'Feature',geometry:g.geometry,properties:{area:g.properties.en,local:g.properties.zh||g.properties.name,level:i?'subdistrict':'district',parent:i?district(g.properties.parent).en:'Shenzhen',product:f.kind==='annual'?'EOG VNL annual mean':f.layer,date:f.kind==='annual'?'2025':f.date,threshold_nW_cm2_sr:radAt,valid_pixels:stats.count,bright_pixels:stats.bright,share_percent:stats.share,worldpop_2020_est:pop.residents,worldpop_valid:pop.valid,worldpop_cells:pop.total}}
  }))
  api.download('Shenzhen-'+(mode==='annual'?'2025':night.date)+'.geojson','application/geo+json',JSON.stringify({...collection(features),attribution:'Boundaries © OpenStreetMap contributors via Overture Maps Foundation, ODbL 1.0. WorldPop and CIESIN 2020 via Esri, CC BY 4.0. Satellite source '+(f.kind==='annual'?'EOG VNL 2025 CC BY 4.0':'NASA GIBS VIIRS corrected gap-filled image intervals')}))
 }
 on('atlasCompare',showCompare);on('atlasGeo',exportAreas)
 on('atlasCredit',()=>api.showSource())
 on('atlasMeta',()=>api.download('Shenzhen-sources.json','application/json',JSON.stringify(sourceManifest(night,day),null,2)))
 on('atlasLicense',()=>api.download('Map-licenses.txt','text/plain',license+'\n\n'+readerLicense))
 on('atlasTiles',async()=>{
  try{
   const tiles=await readTilePack()
   api.download('Shenzhen-ODbL.json','application/json',JSON.stringify({format:'XYZ z/x/y keys. Base64 gzip MVT. Layers roads (g class, n name) and buildings (h height, b base, s source).',credits:sourceManifest(night,day).mapData,license:'ODbL 1.0 https://opendatacommons.org/licenses/odbl/1-0/',tiles}))
  }catch{api.announce('Map download unavailable. Please try again.')}
 })
 function highlighted(id){
  if(hovered===id)return
  if(hovered)map.setFeatureState({source:'districts',id:hovered},{over:false})
  if(id)map.setFeatureState({source:'districts',id},{over:true})
  hovered=id
 }
 function setArea(id=0,subId=0){
  if(!district(id))id=0
  if(ward(subId)?.parent!==id)subId=0
  if(area===id&&zone===subId)return
  const old=zone
  area=id;zone=subId
  if(loaded){
   for(const g of reg.features)map.setFeatureState({source:'districts',id:g.id},{dim:!!area&&g.id!==area,focus:area===g.id})
   if(old)map.setFeatureState({source:'wards',id:old},{focus:false})
   if(zone)map.setFeatureState({source:'wards',id:zone},{focus:true})
  }
  refreshPanel()
 }
 function nearModel(){
  return allowRoute&&getZoom()>=13.4&&map?.getBounds().contains(modelPin)
 }
 function inField(){
  return fieldCenter&&getZoom()>=11.6&&map?.getBounds().contains(fieldCenter)
 }
 function updateData(audit,hasModel,isReference,offset=8){
  street.close();streetPin=null
  example=isReference;allowRoute=hasModel
  lastFields=audit.sites;data=surveyData(audit,allowRoute)
  const days=new Set(data.field.map(p=>Date.parse(p.timestamp)).filter(Number.isFinite).map(t=>new Date(t+offset*3600000).toISOString().slice(0,10)))
  fieldDate=days.size>1?days.size+' days':days.size?timeLabel([...days][0]):''
  fieldCenter=data.field.length?center(extent(data.field)):null
  const cells=allowRoute?data.field.filter(p=>inBounds([p.longitude,p.latitude],bounds3D)):[]
  const pin=cells[Math.floor(cells.length/2)]
  modelPin=example||!pin?anchor:[pin.longitude,pin.latitude]
  fieldVisible=true;gridAt=null
  dismiss()
  if(loaded){
   updateSurvey(map,data);toggleSurvey(map,true);surface();refreshPanel();position()
  }
 }
 function surface(){
  if(!fieldVisible||!data.field.length||getZoom()<13)return
  const xy=map.getCenter().toArray()
  if(gridAt&&(data.field.length<=1000||dist(xy,gridAt)<130))return
  updateFieldGrid(map,data);gridAt=xy
 }
 function swapField(value){
  fieldVisible=!!value;toggleSurvey(map,fieldVisible);refreshPanel();position()
  if(value)surface()
 }
 on('atlasField',()=>swapField(!fieldVisible))
 function viewPoint(){
  const [w,h]=sizes()
  const x=(w+railWidth(w,h))/2
  return map.unproject([x,(h+bannerHeight(w,h))/2]).toArray()
 }
 function fly(target,id,subId=0,ms=850,isHome=false){
  if(!loaded){whenReady=()=>fly(target,id,subId,ms,isHome);return}
  if(small())fold(true)
  dismiss()
  map.stop()
  explicit=!!id;wheelAim=streetPin=null
  home=isHome;manual=false;locked=true
  setArea(id,subId)
  if(target.pitch!=null)tilted=target.pitch>5
  const done=()=>{
   locked=false;activeMove=false
   paint();refreshPanel();position()
   surface()
  }
  map.once('moveend',done)
  map.easeTo({...target,duration:duration(ms),essential:false})
  if(!map.isMoving()&&locked){map.off('moveend',done);done()}
 }
 function reset(ms=720){
  if(source==='regions')source='auto'
  fly(cityCamera(host),0,0,ms,true)
 }
 function toDistrict(id,ms=820){
  const d=district(id)
  if(!d){reset(ms);return}
  const [w,h]=sizes()
  const target=camera(d.bounds,w,h,districtPad(w,h),12.7)
  fly(target,id,0,ms)
 }
 function toWard(id,ms=750){
  const v=ward(id)
  if(!v){toDistrict(area,ms);return}
  const [w,h]=sizes()
  fly(camera(v.bounds,w,h,districtPad(w,h),13.6),v.parent,id,ms)
 }
 function blocksAt(xy,id,subId,ms=960,pitch=53){
  if(flat){api.announce('3D buildings require WebGL 2. The street and satellite maps remain available.');return}
  const [w,h]=sizes()
  const offset=small()?[0,bannerHeight(w,h)/2||20]:[railWidth(w,h)/2,8]
  fly({center:xy,offset,zoom:Math.max(15.25,Math.min(16,getZoom())),pitch,bearing:-22},id??which(...xy),subId??which(...xy,sub),ms)
  streetPin=xy
 }
 function exploreBlocks(){
  const id=area||5
  if(!area&&data.field.length&&fieldVisible){toSurveyModel();return}
  const xy=zone?centers.subdistricts[zone]:id===5&&allowRoute?modelPin:centers.regional[id]
  blocksAt(xy,id,zone||which(...xy,sub))
 }
 function toSurveyModel(ms=910){
  const xy=allowRoute?modelPin:data.field.length?[data.field[0].longitude,data.field[0].latitude]:centers.regional[5]
  if(flat)return toDistrict(which(...xy),ms)
  blocksAt(xy,which(...xy),which(...xy,sub),ms)
 }
 function toField(ms=860){
  if(!data.field.length)return
  if(!fieldVisible)swapField(true)
  const [w,h]=sizes(),bounds=extent(data.field)
  const opts=camera(bounds,w,h,districtPad(w,h),15.35)
  if(!flat&&opts.zoom>=14){opts.pitch=43;opts.bearing=-12}
  const places=new Set(data.field.map(p=>which(p.longitude,p.latitude)))
  fly(opts,places.size===1?[...places][0]:0,0,ms)
  if(data.field.length===1)streetPin=[data.field[0].longitude,data.field[0].latitude]
 }
 function route(street,xy){
  if(!allowRoute)return
  api.openRoute(street,xy,mode==='population')
 }
 function enterStreet(point){
  if(!loaded){whenReady=()=>enterStreet(point);return}
  if(flat){api.announce('Street models need a browser with WebGL 2.');return}
  if(street.visible()){street.close(true);return}
  if(!point&&allowRoute&&(nearModel()||!area&&home||area===5&&!zone&&getZoom()<13.4)){route(true);return}
  const view=streetPin||(getZoom()>=13.4?viewPoint():null)
  const p=data.field[0]
  const xy=point||(view&&which(...view)?view:zone?centers.subdistricts[zone]:area?centers.regional[area]:p?[p.longitude,p.latitude]:centers.regional[5])
  dismiss()
  street.open(xy,night,data.field,fieldDate,!fieldVisible)
 }
 on('atlasPin',()=>{if(getZoom()<11.6)toField();else if(allowRoute)toSurveyModel();else toField()})
 on('atlasSurvey',()=>{if(!fieldVisible)swapField(true);if(nearModel())route(false);else if(inField()&&allowRoute)toSurveyModel();else toField()})
 on('atlasMobileField',()=>$('atlasSurvey').click())
 on('atlasStreet',()=>enterStreet(clicked))
 on('atlasBlocks',exploreBlocks)
 on('atlasWide',()=>reset());on('atlasReset',()=>reset())
 on('atlasRegions',()=>{
  if(stage()==='wide'||!area&&getZoom()<11){
   source='regions';paint()
  }else{source='auto';toDistrict(area||5)}
 })
 on('atlasUp',()=>zone?toDistrict(area):reset())
 $('atlasDistrict').onchange=e=>toDistrict(+e.target.value)
 $('atlasWard').onchange=e=>toWard(+e.target.value)
 function changeZoom(delta){
  wheelAim=null
  const level=clamp(getZoom()+delta,map.getMinZoom(),map.getMaxZoom())
  if(level<=cityCamera(host).zoom+.02){reset();return}
  map.easeTo({zoom:level,around:viewPoint(),duration:duration(440)})
 }
 on('atlasIn',()=>changeZoom(1));on('atlasOut',()=>changeZoom(-1))
 on('atlasCompass',()=>map.easeTo({bearing:0,duration:duration(450)}))
 on('atlasTilt',()=>{
  if(getZoom()<14){exploreBlocks();return}
  manual=true;tilted=map.getPitch()<15
  map.easeTo({pitch:tilted?54:0,bearing:tilted?-24:0,duration:duration(560)})
 })

 function pointAt(e,click=false){
  const xy=e.lngLat.toArray(),id=which(...xy),part=which(...xy,sub)
  const z=getZoom(),b=ward(part),a=district(id)
  if(!a)return null
  const pixel=frame().get(...xy),pop=populationFrame.get(...xy)
  const wardLevel=detail()&&b
  const stats=wardLevel?frame().subs[part]:frame().regs[id]
  const title=wardLevel?b.en+' · '+a.en:a.en+' · '+a.zh
  const {x,y}=e.point
  const hits=z>=12&&fieldVisible?map.queryRenderedFeatures([[x-5,y-5],[x+5,y+5]],{layers:['field-points']}):[]
  const block=z>=14&&!flat?map.queryRenderedFeatures(e.point,{layers:['city-blocks']})[0]:null
  const cell=hits[0]
  if(!click&&!cell&&!block&&z>=14.2&&mode==='day')return null
  return {xy,id,part,title,stats,pixel,pop,cell,block}
 }
 function pointHTML(row,full=false){
  const {xy,title,cell,block,id,part}=row
  const p=frame().get(...xy),pop=populationFrame.get(...xy),s=detail()&&part?frame().subs[part]:frame().regs[id]
  const body=['<strong>'+title+'</strong>']
  if(cell)body.push('<span>'+fmt(cell.properties.value,3)+' lx</span> · '+fmt(+cell.properties.samples)+(+cell.properties.samples===1?' field reading':' field readings'))
  if(block){
   const {h,s}=block.properties
   body.push('<span>'+fmt(h,0)+' m</span> · '+(['illustrative height','from floor count','mapped height','CNBH height model'][+s]||'estimate'))
  }
  if(mode==='population'||full||block)body.push(pop?'<span>'+pop.label+'</span> est. residents · 2020 cell':'No population estimate here')
  if(mode!=='population'&&mode!=='day'){
   if(mode!=='regions'||full)body.push(p?'<span>'+p.label+' '+unit+'</span> · '+(mode==='annual'?'2025':timeLabel(night.date,true)):'No radiance sample here')
   if(!block&&!cell)body.push(pct(s.share)+' bright · '+fmt(s.count)+' pixels')
  }else if(mode==='day')body.push('Daytime · '+timeLabel(day.date))
  if(full)body.push('<small>'+xy[1].toFixed(5)+'° N · '+xy[0].toFixed(5)+'° E</small>')
  return body.join('<br>').replace('</strong><br>','</strong>')
 }
 function inspect(xy,row){
  if(!row)return
  clicked=xy;pointInfo=row
  $('atlasPoint').innerHTML=pointHTML(row,true)
  $('atlasInspect').hidden=false
  $('atlasInspectRoute').hidden=flat
  position()
 }
 function dismiss(){
  clicked=null;pointInfo=null
  $('atlasInspect').hidden=true;$('atlasTip').hidden=true;$('atlasMarker').hidden=true
 }
 on('atlasDismiss',dismiss);on('atlasInspectRoute',()=>enterStreet(clicked))
 function over(e){
  const tip=$('atlasTip')
  if(!visible||!loaded||map.isMoving()||e.originalEvent?.pointerType==='touch')return
  const row=pointAt(e)
  highlighted(getZoom()<10.6&&row?row.id:0)
  host.style.cursor=row?'pointer':'grab'
  if(!row||clicked){tip.hidden=true;return}
  tip.innerHTML=pointHTML(row)
  tip.hidden=false
  const [w,h]=sizes(),{x,y}=e.point
  tip.style.left=clamp(x+tip.offsetWidth+23>w?x-tip.offsetWidth-17:x+16,railWidth(w,h)+8,w-tip.offsetWidth-8)+'px'
  tip.style.top=clamp(y+tip.offsetHeight+16>h?y-tip.offsetHeight-13:y+15,bannerHeight(w,h)+4,h-tip.offsetHeight-5)+'px'
 }
 function selectPoint(e){
  if(!visible||!loaded)return
  if(small())fold(true)
  $('atlasTip').hidden=true;highlighted(0)
  const row=pointAt(e,true),z=getZoom()
  if(!row){dismiss();return}
  const {xy,id,part,cell}=row
  if(cell&&z>=12.8){inspect(xy,row);return}
  if(z>=14||e.originalEvent?.shiftKey){inspect(xy,row);return}
  if((!area&&!detail())||(area&&area!==id&&z<11.65)){toDistrict(id);return}
  if(part&&zone!==part&&z<12.65){toWard(part);return}
  if(flat){inspect(xy,row);return}
  blocksAt(xy,id,part)
 }
 function position(){
  if(!visible||!loaded)return
  const [w,h]=sizes(),z=getZoom(),rot=map.getBearing()
  const pin=$('atlasPin'),marker=$('atlasMarker')
  const xy=allowRoute?modelPin:fieldCenter
  let seen=fieldVisible&&xy&&z<13.45&&data.field.length&&(z>=10.8||bannerHeight(w,h)>0||(!sheet(w,h)&&z>=9.15&&h>440))
  if(seen){
   const {x,y}=map.project(xy)
   seen=x>railWidth(w,h)+48&&y>bannerHeight(w,h)+18&&x<w-48&&y<h-78&&(!area||which(...xy)===area||z>=11.5)
   if(seen){pin.style.left=x+'px';pin.style.top=y+'px'}
  }
  pin.hidden=!seen;pin.classList.toggle('pinTop',z<10.8)
  if(clicked){
   const {x,y}=map.project(clicked)
   marker.style.left=x+'px';marker.style.top=y+'px'
   marker.hidden=x<0||x>w||y<0||y>h
  }else marker.hidden=true
  const units=40075016.69*Math.cos(map.getCenter().lat*Math.PI/180)/(512*2**z)
  const length=(w<750?76:101)*units
  const n=10**Math.floor(Math.log10(length))
  const size=[5,2,1].find(a=>a*n<=length)*n
  text('atlasScale',size>=1000?fmt(size/1000)+' km':fmt(size)+' m')
  $('atlasScale').style.width=(size/units)+'px'
  $('atlasCompass').firstElementChild.style.transform='rotate('+(-rot)+'deg)'
  $('atlasOut').disabled=home&&z<=cityCamera(host).zoom+.01
  $('atlasIn').disabled=z>=map.getMaxZoom()-.01
  el.dataset.zoom=z.toFixed(3);el.dataset.pitch=map.getPitch().toFixed(1)
 }
 function transition(){
  if(!loaded||!visible)return
  const z=getZoom()
  if(source==='auto'&&((mode==='night'&&(z>=threshold()||area))||(mode==='regions'&&z<threshold()&&!area)))paint()
  if(prevZoom==null||tier(prevZoom)!==tier(z))paint()
  prevZoom=z
 }
 let tiltEffect=false
 function settled(){
  if(!visible||!loaded||locked||tiltEffect)return
  const z=getZoom(),xy=wheelAim||viewPoint()
  if(z<14)manual=false
  if(z<threshold()){
   setArea()
   if(z<=cityCamera(host).zoom+.015&&!home){reset(300);return}
  }else{
   const id=z>=11||explicit?which(...xy):0
   if(!id)explicit=false
   setArea(id,z>=12.3?which(...xy,sub):0)
  }
  const focusPoint=xy
  if(!flat&&allowRoute&&z>=16.7&&inBounds(focusPoint,bounds3D)&&fieldVisible&&!suppress){
   route(false,focusPoint);return
  }
  if(z<16)suppress=false
  if(!flat&&!manual&&((z>=14&&!tilted)||(z<13.95&&tilted))){
   tilted=z>=14
   tiltEffect=true
   requestAnimationFrame(()=>{
    if(locked||!visible||map.isMoving()){tiltEffect=false;return}
    map.once('moveend',()=>{tiltEffect=false;position();refreshPanel()})
    map.easeTo({pitch:tilted?51:0,bearing:tilted?-18:0,around:xy,duration:duration(550)})
   })
  }
  const [west,south,east,north]=[113.67,22.36,114.69,22.91],view=map.getBounds()
  if(view.getWest()>east||view.getEast()<west||view.getSouth()>north||view.getNorth()<south){
   api.announce('Returning to Shenzhen. Data is available inside the city boundary.',3600);reset();return
  }
  paint();refreshPanel();surface();position()
 }
 function resized(){
  if(!visible||!loaded)return
  const current=sizes().join('x')
  if(current===prevSize)return
  prevSize=current
  const wasSmall=el.classList.contains('loose')
  pageSize()
  if(wasSmall!==small())fold(small())
  const wasHome=home;locked=true
  map.resize()
  map.setMinZoom(Math.max(4.5,cityCamera(host).zoom-.12))
  if(wasHome)map.jumpTo(cityCamera(host))
  if(small())fold(true)
  locked=false;home=wasHome
  paint();refreshPanel();position()
 }
 function initialize(){
  pageSize()
  loaded=true;el.dataset.ready='yes';prevSize=sizes().join('x')
  updateSurvey(map,data);toggleSurvey(map,fieldVisible)
  paint(true);refreshPanel();position()
  const reveal=()=>{if(loaded)$('atlasLoading').hidden=true}
  map.once('idle',reveal);setTimeout(reveal,1700)
  host.addEventListener('wheel',e=>{
   const rect=host.getBoundingClientRect()
   wheelAim=map.unproject([e.clientX-rect.left,e.clientY-rect.top]).toArray()
  },{capture:true,passive:true})
  host.addEventListener('pointerdown',()=>{wheelAim=null},{capture:true,passive:true})
  map.on('click',selectPoint)
  map.on('dblclick',e=>{e.preventDefault?.();if(getZoom()>=14)map.easeTo({around:e.lngLat,zoom:getZoom()+.9,duration:duration(400)})})
  map.on('mousemove',over)
  map.on('mouseout',()=>{$('atlasTip').hidden=true;highlighted(0)})
  map.on('movestart',()=>{
   $('atlasTip').hidden=true;highlighted(0)
   if(!locked&&!tiltEffect){home=false;streetPin=null;dismiss()}
  })
  map.on('move',position);map.on('zoom',transition);map.on('moveend',settled)
  if(whenReady){const fn=whenReady;whenReady=null;fn()}
 }
 function build(){
  try{
   map=engine(host)
   map.on('error',e=>{
    if(!loaded&&String(e.error?.message).includes('WebGL'))return fallback()
    if(!el.dataset.error){el.dataset.error=e.error?.message||'Tile error';api.announce('Some map data could not load. You can still select a district.')}
   })
   map.once('style.load',initialize)
   map.on('webglcontextlost',()=>{if(visible)api.announce('Restoring the map graphics…')})
   map.on('webglcontextrestored',()=>{paint(true);refreshPanel()})
   setTimeout(()=>{if(!loaded)fallback()},9000)
  }catch{fallback()}
 }
 function fallback(){
  if(flat)return
  try{map?.remove()}catch{}
  flat=true;host.replaceChildren();el.dataset.flat='true'
  map=flatEngine(host);initialize()
 }
 window.addEventListener('resize',()=>requestAnimationFrame(resized))
 window.addEventListener('keydown',e=>{
  if(!visible||document.querySelector('dialog[open]'))return
  if(e.key==='Escape')dismiss()
 })
 function show(opts={}){
  street.close()
  visible=true;el.inert=false
  if(!map)build()
  const nav=()=>{
   resized()
   if(opts?.action==='field')toField(450)
   else if(opts?.action==='fieldStreet'){
    const p=data.field[0]
    if(p){
     const xy=[p.longitude,p.latitude]
     blocksAt(xy,undefined,undefined,0);enterStreet(xy)
    }
   }
   else if(opts?.action==='model'){suppress=true;toSurveyModel(550)}
   else if(opts?.xy){
    const xy=opts.xy
    if(flat)toDistrict(which(...xy))
    else blocksAt(xy,undefined,undefined,600)
    const target=()=>{
     const id=which(...xy),part=which(...xy,sub)
     if(!id)return
     const r=opts.reading,c=opts.candidate
     inspect(xy,{xy,id,part,title:r?'CSV row '+r.row:c?'Test '+c.rank:ward(part)?.en||district(id).en,cell:r?{properties:{value:r.lux,samples:1}}:null})
    }
    if(map.isMoving())map.once('moveend',target);else target()
   }else if(opts?.stage==='3d'||opts?.stage==='street'){
    const districtId=ward(+opts.zone)?.parent||district(+opts.region)?.id||5
    setArea(districtId,+opts.zone||0)
    if(flat)toDistrict(districtId)
    else if(opts.stage==='street'){
     const xy=zone?centers.subdistricts[zone]:centers.regional[districtId]
     blocksAt(xy,districtId,zone||which(...xy,sub),0)
     enterStreet(xy)
    }else exploreBlocks()
   }else if(+opts?.zone&&ward(+opts.zone))toWard(+opts.zone,440)
   else if(+opts?.region&&district(+opts.region))toDistrict(+opts.region,400)
   else if(opts?.action==='home')reset(0)
   else{map.resize();position();refreshPanel()}
   if(opts?.layer&&Object.hasOwn(descriptors,opts.layer)){source=opts.layer;paint()}
   scheduleCheck()
  }
  if(loaded)nav();else whenReady=nav
 }
 function hide(){
  street.close()
  visible=false;el.inert=true;clearTimeout(checkTimer)
  $('atlasTip').hidden=true
  if(loaded)map.stop()
 }
 return {show,hide,updateData,enterStreet:()=>enterStreet(clicked),differs:a=>a.sites.length!==lastFields.length||a.sites.some((p,i)=>p.key!==lastFields[i].key||p.value!==lastFields[i].value),hasCells:()=>data.field.length>0,inside:xy=>!!which(...xy)}
}

