import district from './district.json' with {type:'json'}

const {roads, pop, source} = district
const [south, west, north, east] = pop.bounds
const [minLon, minLat, maxLon, maxLat] = source.bbox
const maxGap = 90
const round = v => Math.round(v * 100) / 100

// Metric frame and clipped road footprint from the same extract as the 3D model.
// Missing WorldPop cells remain null, without dropping a valid illuminance reading.
export function projectLocation(latitude, longitude) {
 if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
     latitude < minLat || latitude > maxLat || longitude < minLon || longitude > maxLon) return null
 const x = round((longitude - 114.0453) * 102693)
 const z = round((22.5515 - latitude) * 111195)
 if (Math.abs(x) > 1120 || Math.abs(z) > 1320) return null
 const row = Math.floor((north - latitude) * pop.rows / (north - south))
 const col = Math.floor((longitude - west) * pop.cols / (east - west))
 if (row < 0 || row >= pop.rows || col < 0 || col >= pop.cols) return null
 return {x,z,row,col}
}

// Names from the bundled OpenStreetMap extract. Fix a few inconsistent English labels.
const aliases = {
 'Shangbao East 3入地、 Road':'Shangbao East 3rd Road',
 'Jngtian South 7th Street':'Jingtian South 7th Street',
 'Jngtian South 7th Street Branch':'Jingtian South 7th Street Branch',
 'Xinzhou Rd':'Xinzhou Road'
}
const chinese = {
 "Anjing Street": "安景道",
 "Beihuan Boulevard": "北环大道",
 "Beihuan Boulevard Side Road": "北环大道辅路",
 "Beiling Trail": "北岭径",
 "Bitao Road": "碧桃路",
 "Cuiye Street": "翠叶道",
 "Fujing Road": "富景路",
 "Fuzhong 1st Road": "福中一路",
 "Fuzhong 3rd Road": "福中三路",
 "Fuzhong Road": "福中路",
 "Honglan Road": "红榄路",
 "Hongli Road": "红荔路",
 "Hongwei Road": "宏威路",
 "Huiyan Road": "回雁路",
 "Jingcheng Road": "景城路",
 "Jingtian E 1st St": "景田东一街",
 "Jingtian East Road": "景田东路",
 "Jingtian North 1st Street": "景田北一街",
 "Jingtian North 2nd Street": "景田北二街",
 "Jingtian North 3rd Street": "景田北三街",
 "Jingtian Road": "景田路",
 "Jingtian South 3rd Street": "景田南三街",
 "Jingtian South 4th Street": "景田南四街",
 "Jingtian South 5th Street": "景田南五街",
 "Jingtian South 6th Street": "景田南六街",
 "Jingtian South 7th Street": "景田南七街",
 "Jingtian South 7th Street Branch": "景田南七街支路",
 "Jingtian South Road": "景田南路",
 "Jingtian West 1st Street": "景田西一街",
 "Jingtian West 2nd Street": "景田西二街",
 "Jingtian West Road": "景田西路",
 "Jingui Road": "金桂路",
 "Jinrongxin Street": "金融新街",
 "Jiuhao Road": "九号路",
 "Lianfeng East Trail": "莲花东径",
 "Lianhu East Path": "莲湖东道",
 "Lianhu West Path": "莲湖西道",
 "Lianhua Road": "莲花路",
 "Lilin Path": "荔林道",
 "Mintian Road": "民田路",
 "Pengcheng 1st Road": "鹏程一路",
 "Pengcheng 2nd Road": "鹏程二路",
 "Pengcheng 3rd Road": "鹏程三路",
 "Pengcheng 4th Road": "鹏程四路",
 "Qihao Road": "七号路",
 "Qiling Trail": "旗岭径",
 "Shangbao East 1st Road": "商报东一路",
 "Shangbao East 2nd Road": "商报东二路",
 "Shangbao East 3rd Road": "商报东三路",
 "Shangbao Road": "商报路",
 "Shennan Boulevard": "深南大道",
 "Shennan Boulevard Side Road": "深南大道辅路",
 "Shennan-Xinzhou Interchange Passageway 3": "深南新洲立交三号通道",
 "Shennan-Xinzhou Interchange Passageway 4": "深南新洲立交四号通道",
 "Shiyihao Road": "十一号路",
 "Wulin Square": "舞林广场",
 "Xiangmei Road": "香梅路",
 "Xiangmei Road Side Road": "香梅路辅路",
 "Xiangmi South 4th Street": "香蜜南四街",
 "Xiling Trail": "西岭径",
 "Xingrong 1st Road": "兴融一路",
 "Xingrong 2nd Road": "兴融二路",
 "Xingrong 3rd Road": "兴融三路",
 "Xingrong 4th Road": "兴融四路",
 "Xingrong 5th Road": "兴融五路",
 "Xingrong 6th Road": "兴融六路",
 "Xingrong 7th Road": "兴融七路",
 "Xingrong 8th Road": "兴融八路",
 "Xingrong 9th Road": "兴融九路",
 "Xinjing Street": "新景街",
 "Xinwen Road": "新闻路",
 "Xinyuan Road": "欣园路",
 "Xinzhou Road": "新洲路",
 "Yitian Road": "益田路",
 "Yueman Street": "月满道",
 "Yutian Road": "雨田路",
 "Zitan Road": "紫檀路"
}
const known = ['Xinzhou Road','Hongli Road','Pengcheng 1st Road']
const bins = new Map()
const bin = n => Math.floor(n / 64)
const code = (a,b) => a*100+b
// Project each named OSM centerline once. Limit matching to roads within 20 m.
const reach = 20
for (const road of roads) {
 if (!road.name) continue
 for (let j=1; j<road.pts.length; ++j) {
  const [x,z] = road.pts[j-1], [u,v] = road.pts[j]
  const dx=u-x, dz=v-z, l2=dx*dx+dz*dz
  if (l2 === 0) continue
  const edge = {name:aliases[road.name] || road.name,x,z,dx,dz,l2}
  for (let a=bin(Math.min(x,u)-reach);a<=bin(Math.max(x,u)+reach);a++) {
   for (let b=bin(Math.min(z,v)-reach);b<=bin(Math.max(z,v)+reach);b++) {
    const id=code(a,b)
    if (!bins.has(id)) bins.set(id,[])
    bins.get(id).push(edge)
   }
  }
 }
}
function roadAt(x,z) {
 let best=reach**2, name=''
 for (const edge of bins.get(code(bin(x),bin(z))) || []) {
  const {dx,dz,l2}=edge, ox=x-edge.x, oz=z-edge.z
  const t=Math.max(0,Math.min(1,(ox*dx+oz*dz)/l2))
  const d2=(ox-t*dx)**2+(oz-t*dz)**2
  if (d2 < best) {best=d2;name=edge.name}
 }
 const i = known.indexOf(name)
 return {street:i<0?3:i, roadName:name || 'Survey point', roadZh:chinese[name] || '测量点',
         roadDistance:name?round(Math.sqrt(best)):null}
}

// Input is ordered, screened 20 m sites. A GPS gap, an explicit break, an
// invalid site or leaving the model must never create a connecting street.
export function buildRoute(sites=[]) {
 const segments=[]
 let run=null, outside=0, invalid=0, length=0
 const input=Array.isArray(sites)?sites:[]
 for (const [i,site] of input.entries()) {
  const {latitude:lat,longitude:lon,value:lux,samples:n=1,key,breakBefore}=site ?? {}
  if (![lat,lon,lux].every(Number.isFinite) || Math.abs(lat)>90 || Math.abs(lon)>180 ||
      lux<0 || !Number.isSafeInteger(n) || n<1) {
   invalid++;run=null;continue
  }
  const location=projectLocation(lat,lon)
  if (!location) {outside++;run=null;continue}
  const {x,z}=location
  const previous=run?.at(-1)
  const gap=previous?Math.hypot(x-previous.x,z-previous.z):0
  if (!previous || breakBefore || gap>maxGap || gap===0) {
   run=[];length=0;segments.push(run)
  } else {length+=gap}
  run.push({...location,lat,lon,lux,n,key:key??String(i),sourceIndex:i,
            d:round(length),...roadAt(x,z)})
 }
 segments.sort((a,b)=>b.at(-1).d-a.at(-1).d || b.length-a.length)
 const samples=segments[0]||[], total=input.length
 return {samples,segments,total,invalid,outside,omitted:total-samples.length}
}
