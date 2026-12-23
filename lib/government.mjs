import {calendarDate} from './satellite.mjs';
import {distance} from './science.mjs';
import powerSaved from '../data/government/power-shenzhen-20260815.json' with {type:'json'};
import municipalBulletin from '../data/government/shenzhen-heat-island-2025.json' with {type:'json'};
import hkoSaved from '../data/government/hko-current.json' with {type:'json'};
import lighting from '../data/government/shenzhen-lighting.json' with {type:'json'};
export const LIGHTING = lighting;
const lightingCatalog = Object.entries(lighting).map(([id, source]) => {
 const {name, title_zh, publisher, kind, availability, resolution, units, cadence, url, note} = source;
 return {id, name, title_zh, publisher, kind, availability, resolution, units, cadence, url, note};
});
const SNAPSHOT_DATE='2026-11-18';
export const SOURCES=[
 {id:'power',name:'NASA POWER · regional air temperature and humidity',kind:'numeric',resolution:'0.5° latitude × 0.625° longitude meteorology grid',units:'°C / % RH',cadence:'Hourly reanalysis',url:'https://power.larc.nasa.gov/docs/services/api/temporal/hourly/',note:'Regional weather context, not street-scale heat or independent sensor calibration.'},
 {id:'population',name:'WorldPop · residential population in the Shenzhen survey area',availability:'Map and numeric download',kind:'modeled_grid',resolution:'30 arcseconds (about 1 km)',units:'Estimated residents per cell',cadence:'2020 snapshot',url:'https://worldpop.arcgis.com/arcgis/rest/services/WorldPop_Total_Population_1km/ImageServer',note:'Enable Resident population under Planning context. The population GeoTIFF and its dated extraction query are in the data download.'},
 {id:'darkmap',name:'DarkMap · stargazing layers and annual VIIRS radiance',kind:'source_collection',availability:'Live viewer and annual grids',resolution:'World 0.5° radiance · Shenzhen 15″ radiance · worldwide publisher view',units:'Satellite radiance, modeled sky quality and weather products',cadence:'2012–2025 VIIRS annual inputs · forecasts carry their own dates',url:'https://www.darkmap.cn/?stargazing=1',note:'Explore DarkMap’s modeled light pollution, nighttime lights, SQM, Bortle, clouds, aerosols, visibility and observing places. The annual VIIRS input is also available in the Star Gaze map and data export.'},
 {id:'world-skyglow',name:'World Atlas / GFZ · global skyglow illuminance',kind:'modeled_grid',availability:'Map and GeoTIFFs',resolution:'0.1° world overview · 30″ Shenzhen region',units:'Modeled millilux (mlx)',cadence:'2014 VIIRS inputs · atlas published 2016',url:'https://doi.org/10.5880/GFZ.1.4.2016.001',note:'International World Atlas team using VIIRS and ground sky-brightness observations. The gradient estimates the artificial light reaching the ground from the night sky.'},
 ...lightingCatalog,
 {id:'modis',name:'NASA MODIS · land-surface temperature',kind:'map',resolution:'1 km nominal',units:'Kelvin in the NASA visualization legend',cadence:'Daily satellite overpass',url:'https://www.earthdata.nasa.gov/data/catalog/lpcloud-mod11a1-061',note:'Surface skin temperature, not air temperature. Clouds create gaps. The overlay alone does not calculate an urban–rural heat-island difference.'},
 {id:'modis_numeric',name:'NASA / ORNL MOD11A2 · numeric surface temperature with QA',kind:'numeric_snapshot',resolution:'1 km nominal, MODIS sinusoidal grid',units:'°C converted from raw × 0.02 K',cadence:'Eight-day composite',url:'https://modis.ornl.gov/data/modis_webservice.html',note:'Verified August 2026 subsets retain fill pixels, conservative composite QC and clear-sky day masks. No same-hour air-temperature matchup or urban–rural heat-island claim.'},
 {id:'viirs',name:'NASA VIIRS · nighttime radiance',kind:'map',resolution:'500 m gridded display',units:'nW cm⁻² sr⁻¹',cadence:'Daily satellite observation',url:'https://viirsland.gsfc.nasa.gov/Products/NASA/BlackMarble.html',note:'BRDF-corrected, gap-filled radiance visualization; filled pixels require product QA before numeric analysis. It is not ground lux or calibrated blue-light exposure.'},
 {id:'hko',name:'Hong Kong Observatory · current weather',kind:'numeric',resolution:'Named stations in Hong Kong',units:'°C / % RH',cadence:'Current bulletin',url:'https://data.gov.hk/en-data/dataset/hk-hko-rss-current-weather-report',note:'Neighboring-city context. Current observations are never matched to an older Shenzhen campaign.'},
 {id:'sz-report',name:'Shenzhen Meteorological Bureau · 2025 urban heat island bulletin',kind:'published_report',resolution:'Municipal monitoring report and maps',units:'Annual assessment',cadence:'Published April 3, 2026',url:'https://weather.sz.gov.cn/qixiangfuwu/qihoufuwu/qihouguanceyupinggu/chengshiredaojiance/content/post_12722342.html',note:'Open the city’s report for its mapped heat patterns and methodology. It describes the 2025 monitoring year.'},
 {id:'sz',name:'Shenzhen Meteorological Bureau · Futian station',kind:'access_required',resolution:'One basic station in Futian',units:'°C / relative humidity',cadence:'Daily station summary',url:'https://opendata.sz.gov.cn/data/api/toApiDetails/29200_00903511',api:'https://opendata.sz.gov.cn/data/api/toApiDetails/29200_00903511',note:'The server connector is prepared and requires a team application key and subscription. Public numeric release also needs source reuse verification. Published heat-island bulletins are reports, not an established live raster API.'},
 {id:'uhi2013',name:'NASA SEDAC / CIESIN · urban heat island, 2013',kind:'historical_map',resolution:'Urban extent versus surrounding 10 km rural buffer',units:'°C urban–rural surface difference',cadence:'Historical summer 2013',url:'https://data.nasa.gov/dataset/global-urban-heat-island-uhi-data-set-2013',note:'Historical summer surface heat-island reference. Not current 2026 heat, and never used as a contemporaneous label for sensor measurements.'}
];
export const MAP_LAYERS={
 skyglow:{label:'World Atlas · modeled skyglow',localRaster:true,static:true,period:'2014 inputs',unit:'mlx',note:'Historical skyglow illuminance · world overview 0.1° · Shenzhen region 30 arcseconds.'},
 annual_viirs:{label:'World and Shenzhen · annual VIIRS radiance',localRaster:true,annual:true,static:true,unit:'nW/cm²/sr',note:'Earth Observation Group · average masked radiance · 0.5° world overview and native 15-arcsecond cells around Shenzhen.'},
 himawari:{label:'JMA Himawari · infrared clouds',layer:'Himawari_AHI_Band13_Clean_Infrared',matrix:'GoogleMapsCompatible_Level6',maxNativeZoom:6,subdaily:true,unit:'infrared brightness temperature',note:'Himawari-9 band 13 infrared image supplied by NASA GIBS. The satellite covers East Asia and the western Pacific. Select a recent UTC hour.'},
 xichong_sky:{label:'Xichong · historical sky brightness',place:true,static:true,unit:'mag/arcsec²',period:'2022 and 2025',note:'Community reference on clear, moonless nights. The marker locates the community.'},
 numeric_surface_day:{label:'Numeric MODIS surface temperature · day',numeric:true,phase:'day',unit:'°C',note:'Strict QA · 8-day composite · 1 km nominal surface temperature.'},
 numeric_surface_night:{label:'Numeric MODIS surface temperature · night',numeric:true,phase:'night',unit:'°C',note:'Strict QA · 8-day composite · 1 km nominal surface temperature.'},
 surface_day:{label:'NASA surface temperature · day',layer:'MODIS_Terra_Land_Surface_Temp_Day',matrix:'GoogleMapsCompatible_Level7',maxNativeZoom:7,unit:'K',note:'Daytime surface skin temperature; not a heat-island index.'},
 surface_night:{label:'NASA surface temperature · night',layer:'MODIS_Terra_Land_Surface_Temp_Night',matrix:'GoogleMapsCompatible_Level7',maxNativeZoom:7,unit:'K',note:'Nighttime surface skin temperature; gaps can be clouds/no data.'},
 night_lights:{label:'NASA Black Marble · corrected radiance',layer:'VIIRS_SNPP_GapFilled_BRDF_Corrected_DayNightBand_Radiance',matrix:'GoogleMapsCompatible_Level8',maxNativeZoom:8,unit:'nW/cm²/sr',note:'BRDF-corrected gap-filled radiance visualization. Gap-filled pixels are estimates. Different footprint and units from ground lux.'},
 heat_island_2013:{label:'Urban heat island · historical 2013',layer:'UHI_Urban-Rural_Summer_Night_Min_Land_Surface_Temp_Difference_2013',matrix:'GoogleMapsCompatible_Level7',maxNativeZoom:7,unit:'°C difference',static:true,note:'Summer nighttime urban–rural surface difference, 2013. Historical reference, not the selected acquisition date.'}
};
export function mapTileURL(key,date,hour=0){const s=Object.hasOwn(MAP_LAYERS,key)?MAP_LAYERS[key]:null;if(!s)throw Error('Unknown official map layer.');calendarDate(date);if(s.numeric||s.place||s.localRaster)throw Error('This layer does not use image tiles.');const timestamp=s.subdaily?date+'T'+String(hour).padStart(2,'0')+':00:00Z':date;return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${s.layer}/default/${s.static?'':timestamp+'/'}${s.matrix}/{z}/{y}/{x}.png`;}
export function parsePower(data){
 if(data?.header?.time_standard!=='UTC')throw Error('NASA POWER timestamps must use UTC.');
 if(!['C','degC'].includes(data?.parameters?.T2M?.units)||data?.parameters?.RH2M?.units!=='%')throw Error('Unexpected NASA POWER units.');
 const t=data.properties?.parameter?.T2M??{},h=data.properties?.parameter?.RH2M??{},fill=data.header.fill_value;
 const number=x=>typeof x==='number'&&Number.isFinite(x)&&x!==fill?x:null;
 return Object.keys(t).filter(k=>/^\d{10}$/.test(k)).sort().map(k=>({timestamp:`${k.slice(0,4)}-${k.slice(4,6)}-${k.slice(6,8)}T${k.slice(8)}:00:00Z`,temperature:number(t[k]),humidity:number(h[k])}));
}
export function parseHko(data){
 if(!data?.updateTime||!Array.isArray(data?.temperature?.data))throw Error('Incomplete HKO bulletin.');
 return {observed_at:data.updateTime,stations:data.temperature.data.filter(s=>s.unit==='C').map(s=>({name:s.place,temperature:s.value})),humidity:data.humidity?.data?.[0]?.value??null};
}
const cache=new Map();
async function readJSON(url){const r=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(7000)});if(!r.ok)throw Error('Provider returned '+r.status);return r.json();}
export async function governmentContext(date='2026-08-15',fetchJSON=readJSON){
 calendarDate(date);
 const old=cache.get(date);if(old&&old.expires>Date.now())return old.value;
 const previous=new Date(+new Date(date+'T00:00:00Z')-86400000).toISOString().slice(0,10),compact=s=>s.replaceAll('-','');
 const powerURL=`https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=T2M,RH2M&community=RE&longitude=114.025&latitude=22.574&start=${compact(previous)}&end=${compact(date)}&format=JSON&time-standard=UTC`;
 const hkoURL='https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en';
 const fetched=await Promise.allSettled([fetchJSON(powerURL),fetchJSON(hkoURL)]);
 let power,hko;
 try{if(fetched[0].status!=='fulfilled')throw Error();power={status:'live_fetch',hourly:parsePower(fetched[0].value),saved_at:null};}catch{power=date==='2026-08-15'?{status:'saved_official_snapshot',hourly:parsePower(powerSaved),saved_at:SNAPSHOT_DATE}:{status:'unavailable',hourly:[],saved_at:null};}
 try{if(fetched[1].status!=='fulfilled')throw Error();hko={status:'live_fetch',...parseHko(fetched[1].value)};}catch{hko={status:'saved_official_snapshot',...parseHko(hkoSaved)};}
 const value={municipal_bulletin:municipalBulletin,requested_date:date,fetched_at:new Date().toISOString(),snapshot_saved_on:SNAPSHOT_DATE,power:{...power,source_url:powerURL,location:{latitude:22.574,longitude:114.025},time_standard:'UTC',resolution:SOURCES[0].resolution},hko:{...hko,source_url:hkoURL},sources:SOURCES,map_layers:MAP_LAYERS};
 cache.set(date,{value,expires:Date.now()+15*60000});if(cache.size>20)cache.delete(cache.keys().next().value);return value;
}
export function compareWeather(rows,context){
 const hourly=new Map(context.power.hourly.map(r=>[r.timestamp.slice(0,13),r])),pairs=[],point=context.power.location??{latitude:22.574,longitude:114.025};
 for(const r of rows){if(!r.usable||!r.timestamp||r.temperature==null||!Number.isFinite(r.latitude)||!Number.isFinite(r.longitude)||distance(r,point)>30000)continue;const h=hourly.get(r.timestamp.slice(0,13));if(h?.temperature!=null)pairs.push({device:r.temperature,regional:h.temperature,hour:r.timestamp.slice(0,13)});}
 const med=a=>{const s=a.sort((a,b)=>a-b),n=s.length;return n?n%2?s[Math.floor(n/2)]:(s[n/2-1]+s[n/2])/2:null;};
 return {matched_sensor_rows:pairs.length,matched_hours:new Set(pairs.map(p=>p.hour)).size,median_device_c:med(pairs.map(p=>p.device)),median_regional_c:med(pairs.map(p=>p.regional)),median_difference_c:med(pairs.map(p=>p.device-p.regional)),source_status:context.power.status,note:'Hourly UTC time join within 30 km of the fixed regional point; this is an operational context radius, not an exact native-grid boundary. Difference is contextual, not calibration error or an urban heat-island estimate. HKO current weather is excluded from this historical join.'};
}
