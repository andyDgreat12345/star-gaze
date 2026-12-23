import {reg,sub,city,point,collection,ramps,corners,bbox,which} from './data.js'
import relief from './relief.json' with {type:'json'}
import {fieldGrid} from '../engine/field-gradient.mjs'
import context from './context.json' with {type:'json'}
export {relief,context}
export const bounds3D=[114.0344,22.5397,114.0562,22.5633]
const val=k=>['get',k],zoom=['zoom']
const steps=(...args)=>['interpolate',['linear'],zoom,...args]
const grade=(name,scale)=>['interpolate',['linear'],['to-number',val(name)],...scale.flat()]
const empty=()=>({type:'geojson',data:collection([])})
const geo=(f,more={})=>({type:'geojson',data:f,tolerance:.2,maxzoom:16,...more})
const label=(name,size,color,opacity=1,more={})=>({
 layout:{'text-field':name,'text-size':size,'text-font':['Manrope','Arial'],'text-allow-overlap':false,'text-max-width':18,'text-padding':5,...more},
 paint:{'text-color':color,'text-halo-width':1.7,'text-halo-color':'#081528','text-opacity':opacity}
})
const cityContext=[
 ['Hong Kong',114.084,22.431,0],['Dongguan',113.998,22.897,0],['Huizhou',114.476,22.83,0],['Shenzhen Bay',113.986,22.474,1],['Dapeng Bay',114.339,22.471,1],['Daya Bay',114.545,22.674,1],['Lantau Island',113.946,22.26,0],['Shenzhen Bay Bridge',113.957,22.484,2],
 ['Wutong Mountain',114.218,22.581,2],['Shenzhen Reservoir',114.181,22.575,2],['Lianhuashan Park',114.0574,22.5565,2],['Shenzhen North',114.0236,22.6096,2],['Shenzhen Airport',113.808,22.639,2],['Xili Reservoir',113.9391,22.602,2],['OCT Harbour',113.9945,22.53,2],['Shenzhen Bay Park',113.9519,22.511,2],['Futian Checkpoint',114.0645,22.516,2],['Shenzhen University',113.935,22.533,2],['Futian Station',114.0516,22.54,2],['Civic Center',114.0579,22.5427,2],['Shenzhen Convention & Exhibition Center',114.056,22.5313,2]
]
export const regionLabels=(areas,stats)=>collection(areas.features.map(f=>{
 const v=stats?.[f.id]?.share
 // Separate the field marker from the district label at city scale.
 const pin=f.properties.en==='Futian'&&areas===reg?[f.properties.pin[0]+.005,f.properties.pin[1]-.013]:f.properties.pin
 return point(pin,{en:f.properties.en,display:f.properties.en+(Number.isFinite(v)?'\n'+v.toFixed(0)+'%':'')})
}))
export const placeFeatures=collection(cityContext.map(([name,x,y,k])=>point([x,y],{name,k})))
function roads(z){
 const source='z'+z,common={source,'source-layer':'roads',minzoom:z===8?6:z,...(z===14?{}:{maxzoom:z+2})}
 const width=(stroke)=>steps(8,.55*stroke,9.7,1.15*stroke,11,1.24*stroke,13,2.1*stroke,15,4.3*stroke,18,17*stroke)
 const layers=[]
 for(const [id,test,c,w,opacity] of [
  ['side',['>=',val('g'),5],'#748da8',.32,.53],
  ['local',['all',['>=',val('g'),3],['<',val('g'),5]],'#91a8bc',.54,.61],
  ['high',['<=',val('g'),2],'#c8d4df',.87,.68]
 ]){
  layers.push({id:'roads-'+z+'-'+id,type:'line',...common,filter:test,layout:{'line-cap':'round','line-join':'round'},paint:{'line-width':width(w),'line-color':z<12?'#182339':c,'line-opacity':steps(9.3,.15,10.8,.21,12.4,.34,14.4,.50,16.5,opacity)}})
 }
 return layers
}
const roadNames=z=>({id:'street-names-'+z,type:'symbol',source:'z'+z,'source-layer':'roads',minzoom:z===12?12.65:14,...(z===12?{maxzoom:14}:{}),filter:['all',['has','n'],['<=',val('g'),z===12?2:5]],...label(val('n'),steps(12,10,16,12,18,14),'#d3ddea',.9,{'symbol-placement':'line','symbol-spacing':330,'text-letter-spacing':.025,'text-max-angle':27,'text-padding':7})})
const graded=(id,source)=>({id,type:'fill',source,paint:{'fill-color':['case',['>=',['coalesce',['feature-state','share'],-1],0],['interpolate',['linear'],['to-number',['feature-state','share']],...ramps.regions.flat()],'#283c52'],'fill-opacity':0,'fill-opacity-transition':{duration:320}}})
export const zoneLabelFeatures=(level)=>regionLabels(level===1?reg:sub)
export function atlasStyle(){
 const sources={
  context:{type:'image',url:context.image,coordinates:context.corners},
  relief:{type:'image',url:relief.image,coordinates:relief.corners},
  light:{type:'image',coordinates:corners('night')},
  city:geo({type:'Feature',properties:{},geometry:city}),
  districts:geo(reg),wards:geo(sub),places:geo(placeFeatures),
  areas:geo(regionLabels(reg)),villages:geo(regionLabels(sub)),
  cells:empty(),path:empty(),fieldSurface:empty(),model:empty(),
  ...Object.fromEntries([8,10,12,14].map(z=>['z'+z,{type:'vector',tiles:['gaze://vector/'+z+'/{x}/{y}'],bounds:[113.67,22.37,114.69,22.92],minzoom:z,maxzoom:z}]))
 }
 const dim=(regular,faint)=>['case',['boolean',['feature-state','dim'],false],regular,faint]
 const layers=[
  {id:'water',type:'background',paint:{'background-color':'#071220'}},
  {id:'relief',type:'raster',source:'relief',paint:{'raster-fade-duration':0,'raster-opacity':1}},
  {id:'edge-blur',type:'line',source:'city',paint:{'line-color':'#f3bb72','line-width':5,'line-opacity':.26,'line-blur':8}},
  {id:'sat',type:'raster',source:'light',paint:{'raster-fade-duration':0,'raster-opacity':.8,'raster-opacity-transition':{duration:280}}},
  graded('district-color','districts'),graded('ward-color','wards'),
  {id:'texture',type:'raster',source:'context',paint:{'raster-fade-duration':0,'raster-opacity':steps(8,.3,10,.27,12,.24,14,.075,15,0)}},
  {id:'shade',type:'fill',source:'districts',paint:{'fill-color':'#061324','fill-opacity':dim(.48,0)}},
  {id:'district-highlight',type:'fill',source:'districts',paint:{'fill-color':'#fff7d5','fill-opacity':['case',['boolean',['feature-state','over'],false],.115,0]}},
  {id:'zone-edges',type:'line',source:'wards',paint:{'line-width':steps(10,.3,12,.98,16,1.55),'line-color':'#ffedcf','line-opacity':steps(8.3,.25,11.2,.48,13.4,.41,15,.30),'line-dasharray':[3,2]}},
  ...roads(8),...roads(10),...roads(12),...roads(14),
  {id:'district-shadow',type:'line',source:'districts',paint:{'line-color':'#10223d','line-opacity':.45,'line-width':steps(8,.85,10,2.5,15,3.5),'line-blur':1}},
  {id:'district-line',type:'line',source:'districts',paint:{'line-color':'#fff7da','line-opacity':steps(8,.45,10,.72,15,.52),'line-width':steps(8,.6,10,1.12,15,1.65)}},
  {id:'city-border',type:'line',source:'city',paint:{'line-color':'#ffe4b6','line-width':steps(7,.88,10,1.65,14,2.2),'line-opacity':.87}},
  {id:'focused-region',type:'line',source:'districts',paint:{'line-color':'#fff7cc','line-opacity':['case',['boolean',['feature-state','focus'],false],1,0],'line-width':2.6}},
  {id:'focused-zone',type:'line',source:'wards',paint:{'line-color':'#fff','line-opacity':['case',['boolean',['feature-state','focus'],false],1,0],'line-width':2.2}},
  {id:'city-blocks',type:'fill-extrusion',source:'z14','source-layer':'buildings',minzoom:14,
    paint:{'fill-extrusion-color':['interpolate',['linear'],val('h'),0,'#3e5a76',14,'#496382',45,'#557ea0',100,'#84979f',260,'#c7c9b9',600,'#f6f0d2'],
      'fill-extrusion-opacity':steps(14,0,14.32,.90,15,.97),'fill-extrusion-height':steps(14,0,14.8,val('h')),'fill-extrusion-base':steps(14,0,14.8,['coalesce',val('b'),0]),'fill-extrusion-vertical-gradient':true}},
  {id:'lux-cells',type:'fill',source:'fieldSurface',minzoom:13,paint:{'fill-color':grade('estimated_lux',ramps.lux),'fill-opacity':steps(13,0,14.7,.35,17,.46)}},
  {id:'field-stroke',type:'line',source:'path',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#021c23','line-width':steps(8,3,13,6,17,9),'line-opacity':.82}},
  {id:'field-trace',type:'line',source:'path',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#99d9e3','line-width':steps(8,1.25,13,3,17,4),'line-opacity':.95}},
  {id:'footprint-guide',type:'line',source:'model',minzoom:11,paint:{'line-color':'#bce5f6','line-width':1.8,'line-dasharray':[3,2],'line-opacity':steps(11,0,12.2,.95)}},
  {id:'field-points',type:'circle',source:'cells',paint:{'circle-color':steps(12,'#99eafb',13.25,grade('value',ramps.lux)),'circle-radius':steps(9,1.1,11,1.6,13.2,3,15,5.5,17,8),'circle-stroke-color':'#071725','circle-stroke-width':steps(11,.05,12.6,.75,15,1.55),'circle-pitch-alignment':'viewport'}},
  ...[0,1,2].map(k=>({id:'city-context-'+k,type:'symbol',source:'places',minzoom:k===2?12.35:0,filter:['==',val('k'),k],
   ...label(val('name'),k===0?steps(7,11,10,14,13,18):k===2?12:steps(7,9,11,12),'#b3c3ce',k===0?.74:.82,{'text-letter-spacing':k===2?.015:.12,'text-transform':k===0?'uppercase':'none','text-padding':8})})),
  roadNames(12),roadNames(14),
  {id:'zone-names',type:'symbol',source:'villages',minzoom:8.1,maxzoom:15.25,...label(val('display'),steps(10,10,12,13,14,15),'#ffffff',steps(8,.85,11,1,14,1,15.25,0),{'text-padding':10,'text-letter-spacing':.02})},
  {id:'zone-cities',type:'symbol',source:'areas',maxzoom:11.7,...label(val('display'),steps(7,8,8.4,11,9.6,15,10.65,18),'#ffffff',1,{'text-letter-spacing':.025,'text-padding':6,'text-allow-overlap':true})}
 ]
 return {version:8,light:{anchor:'viewport',color:'#fafbff',intensity:.46,position:[1.35,218,43]},sources,layers}
}
export const fieldLayers=['lux-cells','field-stroke','field-trace','footprint-guide','field-points']
const within=({longitude:x,latitude:y})=>x>=bbox[0]&&x<=bbox[2]&&y>=bbox[1]&&y<=bbox[3]&&!!which(x,y)
export function surveyData(audit,hasModel){
 const points=[],lines=[],field=[]
 let prev=null,line=null
 for(const p of audit.sites){
  if(!within(p)){prev=null;continue}
  const {longitude:x,latitude:y}=p
  const distance=prev?Math.hypot((x-prev.longitude)*102693,(y-prev.latitude)*111195):999
  const xy=[x,y]
  if(prev&&prev.segment===p.segment&&distance<90){
   if(!line){line=[[prev.longitude,prev.latitude]];lines.push({type:'Feature',geometry:{type:'LineString',coordinates:line},properties:{}})}
   line.push(xy)
  }else line=null
  field.push(p);points.push(point(xy,{value:p.value,samples:p.samples,timestamp:p.timestamp}))
  prev=p
 }
 const [w,s,e,n]=bounds3D
 return {cells:collection(points),path:collection(lines),model:collection(hasModel?[{type:'Feature',geometry:{type:'LineString',coordinates:[[w,s],[w,n],[e,n],[e,s],[w,s]]},properties:{}}]:[]),field}
}
export function fieldShade(sites){
 // The project's support test requires at least three eligible local cells.
 // Bound work to the loaded viewport when a full survey exceeds a thousand sites.
 return collection(fieldGrid(sites,false))
}

