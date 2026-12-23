import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {gunzipSync,deflateSync,crc32} from 'node:zlib';

// PNG with one RGBA scanline per row (filter 0). The palette is logarithmic in millilux.
const stops=[
 [0.001,[27,33,73]], [0.01,[56,60,132]], [0.1,[53,128,172]],
 [1,[56,176,150]], [10,[239,212,97]], [100,[238,128,67]], [1000,[187,56,96]]
];
export function skyColor(value){
 if(value<=stops[0][0])return stops[0][1];
 for(let i=1;i<stops.length;i++){
  const [high,end]=stops[i], [low,start]=stops[i-1];
  if(value<=high){
   const part=Math.log10(value/low)/Math.log10(high/low);
   return start.map((v,k)=>Math.round(v+(end[k]-v)*part));
  }
 }
 return stops.at(-1)[1];
}
function chunk(name,body){
 const content=Buffer.concat([Buffer.from(name),body]);
 const result=Buffer.alloc(content.length+8);
 result.writeUInt32BE(body.length);content.copy(result,4);
 result.writeUInt32BE(crc32(content),result.length-4);return result;
}
function png(scanlines){
 const header=Buffer.alloc(13);header.writeUInt32BE(256);header.writeUInt32BE(256,4);
 header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
  chunk('IDAT',deflateSync(scanlines,{level:2})),chunk('IEND',Buffer.alloc(0))]);
}

async function readGrid(g,id,file){
  const buf=gunzipSync(await readFile(file));
  if(buf.byteLength!==g.width*g.height*4)throw Error('Invalid skyglow raster size for '+id);
  const values=new Float32Array(buf.buffer,buf.byteOffset,buf.byteLength/4);
  // Store colors as packed RGB so tile rendering does no repeated logarithms per pixel.
  const colors=new Uint32Array(values.length);
  for(let i=0;i<values.length;i++){
   if(values[i]===g.nodata||!Number.isFinite(values[i]))continue;
   const [red,green,blue]=skyColor(values[i]);
   colors[i]=((red<<24)|(green<<16)|(blue<<8)|255)>>>0;
  }
  return {...g,id,values,colors};
}
export async function openSkyglow(directory){
 const definitions=JSON.parse(await readFile(path.join(directory,'grids.json'),'utf8'));
 const grids=await Promise.all(['shenzhen','world'].map(id=>readGrid(definitions[id],id,path.join(directory,id+'.f32.gz'))));
 const vnl=path.join(directory,'..','vnl');
 const extent=JSON.parse(await readFile(path.join(vnl,'grid.json'),'utf8'));
 const globalExtent=JSON.parse(await readFile(path.join(vnl,'world-grid.json'),'utf8'));
 const annual=new Map(await Promise.all(Array.from({length:14},async(_,i)=>{
  const year=2012+i;
  return [year,await Promise.all([readGrid(extent,'shenzhen',path.join(vnl,year+'.f32.gz')),readGrid(globalExtent,'world',path.join(vnl,'world-'+year+'.f32.gz'))])];
 })));

 const inside=(g,lat,lon)=>lon>=g.west&&lon<g.east&&lat>(g.coverage_south??g.south)&&lat<=(g.coverage_north??g.north);
 function at(lat,lon,year){
  const frames=year==null?grids:annual.get(year);
  return frames?.find(g=>inside(g,lat,lon));
 }
 const index=(g,lat,lon)=>Math.min(g.height-1,Math.floor((g.north-lat)/g.step))*g.width+
                              Math.min(g.width-1,Math.floor((lon-g.west)/g.step));
 function sample(lat,lon){
  const g=at(lat,lon);
  if(!g)return null;
  const i=index(g,lat,lon),v=g.values[i];
  if(!Number.isFinite(v)||v===g.nodata)return null;
  const artificialZenith=v/(2*Math.PI);
  return {millilux:v,lux:v/1000,artificial_zenith_mcd_m2:artificialZenith,
   modeled_total_zenith_mag_arcsec2:22-2.5*Math.log10(1+artificialZenith/.174),
   grid:g.id,resolution_degrees:g.step,
   cell_center:[g.west+(i%g.width+.5)*g.step,g.north-(Math.floor(i/g.width)+.5)*g.step]};
 }
 function radiances(lat,lon){
  const g=at(lat,lon,2012);
  if(!g)return null;
  const i=index(g,lat,lon),region=g.id==='shenzhen'?0:1;
  return Object.fromEntries([...annual].map(([year,frames])=>[year,frames[region].values[i]===g.nodata?null:frames[region].values[i]]));
 }
 const tiles=new Map();
 function tile(z,x,y,year=null){
  const key=[year??'sky',z,x,y].join('/');
  if(tiles.has(key))return tiles.get(key);
  const worldPixels=256*2**z, buf=Buffer.alloc(256*(1+256*4));
  const lng=Array.from({length:256},(_,i)=>(x*256+i+.5)/worldPixels*360-180);
  for(let row=0;row<256;row++){
   const lat=Math.atan(Math.sinh(Math.PI*(1-2*(y*256+row+.5)/worldPixels)))*180/Math.PI;
   for(let col=0;col<256;col++){
    const g=at(lat,lng[col],year);
    if(g)buf.writeUInt32BE(g.colors[index(g,lat,lng[col])],row*1025+1+col*4);
   }
  }
  const result=png(buf);tiles.set(key,result);
  if(tiles.size>160)tiles.delete(tiles.keys().next().value);
  return result;
 }
 return {sample,tile,radiances,radianceGrid:(lat,lon)=>at(lat,lon,2012)?.id??null};
}
