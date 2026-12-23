import {tileRequest,fetchMapTile} from './map-tiles.mjs';
const LIMIT=100_000_000;
const ttl=headers=>{const match=/max-age=(\d+)/i.exec(headers.get('Cache-Control')??'');return match?Number(match[1])*1000:7*86400000;};
const storedBody=row=>row.body instanceof ArrayBuffer?row.body:new Uint8Array(row.body).buffer;
function serve(row,state){const headers=new Headers(JSON.parse(row.headers));headers.set('Cache-Control','public, max-age='+Math.max(0,Math.floor((row.expires_at-Date.now())/1000)));headers.set('X-Map-Cache',state);return new Response(storedBody(row),{headers});}
export async function cachedMapTile(request,db,fetcher=fetch){
 let spec;try{spec=tileRequest(request.url);}catch(e){return Response.json({error:e.message},{status:400});}
 try{
  // Public imagery only. This D1 cache is separate from Supabase observations.
  await db.prepare('CREATE TABLE IF NOT EXISTS map_tile_cache (cache_key TEXT PRIMARY KEY, body BLOB NOT NULL, headers TEXT NOT NULL, expires_at REAL NOT NULL, byte_length INTEGER NOT NULL)').run();
  const row=await db.prepare('SELECT * FROM map_tile_cache WHERE cache_key=?').bind(spec.cacheURL).first();
  if(row&&row.expires_at>Date.now())return serve(row,'hit');
  const used=await db.prepare('SELECT coalesce(sum(byte_length),0) AS n FROM map_tile_cache WHERE expires_at>?').bind(Date.now()).first();
  if(used.n>=LIMIT)return Response.json({error:'Pilot map cache is full. Try again later.'},{status:503});
  const previous=row?JSON.parse(row.headers):{};
  const response=await fetchMapTile(spec,request.headers.get('referer'),fetcher,{etag:previous.etag,lastModified:previous['last-modified'],cacheControl:previous['cache-control']});
  if(response.status===304&&!row)throw Error('Unsolicited tile revalidation.');
  const body=response.status===304&&row?storedBody(row):await response.arrayBuffer();
  if(body.byteLength>1_000_000)throw Error('Tile exceeds the pilot image limit.');
  if(used.n+body.byteLength>LIMIT)return Response.json({error:'Pilot map cache is full. Try again later.'},{status:503});
  const headers=new Headers(response.status===304?{...previous,...Object.fromEntries(response.headers)}:response.headers),expires=Date.now()+ttl(headers);
  const record={body,headers:JSON.stringify(Object.fromEntries(headers)),expires_at:expires};
  await db.batch([
   db.prepare('DELETE FROM map_tile_cache WHERE expires_at<?').bind(Date.now()),
   db.prepare('INSERT INTO map_tile_cache(cache_key,body,headers,expires_at,byte_length) VALUES(?,?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET body=excluded.body,headers=excluded.headers,expires_at=excluded.expires_at,byte_length=excluded.byte_length').bind(spec.cacheURL,body,record.headers,expires,body.byteLength)
  ]);
  return serve(record,response.status===304?'revalidated':'stored');
 }catch(e){console.error('Map image request failed:',e.message);return Response.json({error:'Map imagery is temporarily unavailable. Measurements remain visible.'},{status:502,headers:{'Cache-Control':'no-store'}});}
}
