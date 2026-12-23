import {MAP_LAYERS,mapTileURL} from './government.mjs';
const ORIGIN=process.env.PUBLIC_ORIGIN||'https://star-gaze-data-lab.gulumunum.chatgpt.site';
export function tileRequest(input){
 const u=new URL(input),source=u.searchParams.get('source')??'osm';
 if(source!=='osm'&&!Object.hasOwn(MAP_LAYERS,source))throw Error('Unknown map source.');
 const values=['z','x','y'].map(k=>u.searchParams.get(k));
 if(values.some(v=>v===null||!/^\d{1,6}$/.test(v)))throw Error('Invalid tile coordinates.');
 const [z,x,y]=values.map(Number),maximum=source==='osm'?19:MAP_LAYERS[source].maxNativeZoom;
 if(z>maximum||x>=2**z||y>=2**z)throw Error('Tile is outside the supported grid.');
 const date=u.searchParams.get('date')??'2026-08-15';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(+new Date(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Invalid tile date.');
 const hourly=source!=='osm'&&MAP_LAYERS[source].subdaily;
 const hour=u.searchParams.get('hour')??'0';
 if(hourly&&(!/^\d{1,2}$/.test(hour)||Number(hour)>23))throw Error('Invalid UTC hour.');
 const url=source==='osm'?`https://tile.openstreetmap.org/${z}/${x}/${y}.png`:mapTileURL(source,date,Number(hour)).replace('{z}',z).replace('{x}',x).replace('{y}',y);
 const cacheURL=new URL('/api/tiles',u.origin);for(const [k,v] of Object.entries({source,z,x,y,...(source==='osm'?{}:{date}),...(hourly?{hour:Number(hour)}:{})}))cacheURL.searchParams.set(k,String(v));
 return {url,cacheURL:cacheURL.toString(),source};
}
export async function fetchMapTile(spec,referer,fetcher=fetch,conditional={}){
 let safeReferer=ORIGIN+'/';try{const r=new URL(referer);if(r.origin===ORIGIN||r.origin===new URL(spec.cacheURL).origin||r.hostname==='127.0.0.1')safeReferer=r.origin+r.pathname;}catch{}
 const upstream=await fetcher(spec.url,{headers:{Accept:'image/png','User-Agent':`StarGazeDataLab/0.2 (+${new URL(safeReferer).origin}/)`,'Referer':safeReferer,...(conditional.etag?{'If-None-Match':conditional.etag}:{}),...(conditional.lastModified?{'If-Modified-Since':conditional.lastModified}:{})},signal:AbortSignal.timeout(12000)});
 if(upstream.status===304)return new Response(null,{status:304,headers:{'Cache-Control':upstream.headers.get('Cache-Control')||conditional.cacheControl||'public, max-age=604800',...(conditional.etag?{ETag:conditional.etag}:{})}});
 if(!upstream.ok)throw Error('Map provider returned '+upstream.status);
 if(!upstream.headers.get('Content-Type')?.includes('image/png'))throw Error('Map provider did not return a PNG tile.');
 const body=await upstream.arrayBuffer(),bytes=new Uint8Array(body);
 if(body.byteLength>5000000||bytes.length<8||![137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b))throw Error('Invalid map tile.');
 const headers=new Headers({'Content-Type':'image/png','Cache-Control':upstream.headers.get('Cache-Control')||'public, max-age=604800','X-Content-Type-Options':'nosniff','X-Map-Source':spec.source});
 for(const name of ['ETag','Last-Modified','Expires']){const value=upstream.headers.get(name);if(value)headers.set(name,value);}
 return new Response(body,{headers});
}
