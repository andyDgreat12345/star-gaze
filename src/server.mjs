import {testingSurvey} from './testing.mjs';
import {routeDevice} from './device-feed.mjs';
import http from 'node:http';
import {gzip} from 'node:zlib';
import {promisify} from 'node:util';
const gzipBody=promisify(gzip);
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {identity,openIdentity,authenticate,logout,visitor,budget} from './auth.mjs';
import {openMeasurements,closeMeasurements,rawDataset,snapshot} from './repository.mjs';
import {GET,POST} from '../app/api/lab/route.ts';
import {cachedMapTile} from '../lib/tile-cache.mjs';
import {openSkyglow} from '../lib/skyglow.mjs';
import {initUploadAnalysis,recoverSurveyImports} from './upload-analysis.mjs';
import {inspectionPage} from './inspection.mjs';
import {initBlocks,blockRoute} from './block-store.mjs';
import {page,esc,accountPage,contributionsPage,reviewPage,decide,submit} from './forms.mjs';
// Start.command loads service.env after Node has initialized its HTTP clients.
if(process.env.NODE_USE_ENV_PROXY==='1')http.setGlobalProxyFromEnv?.();
process.umask(0o077);
const root=path.dirname(fileURLToPath(import.meta.url));
const skyglow=await openSkyglow(path.join(root,'data','skyglow'));
const dir=process.env.STAR_GAZE_DATA||path.join(os.homedir(),'Library','Application Support','Star Gaze');
await fs.mkdir(dir,{recursive:true,mode:0o700});
const port=Number(process.env.PORT||5187);
const publicOrigin=new URL(process.env.PUBLIC_ORIGIN||'http://127.0.0.1:'+port).origin;
const localOrigin='http://127.0.0.1:'+port;
if(!publicOrigin.startsWith('https:')&&!['localhost','127.0.0.1'].includes(new URL(publicOrigin).hostname))throw Error('Public access requires an HTTPS origin.');
// PGlite uses a single process for each data directory. SQLite releases this lock on process exit.
const instanceLock=new DatabaseSync(path.join(dir,'host-lock.sqlite'));
try{instanceLock.exec('BEGIN EXCLUSIVE');}catch{throw Error('A Star Gaze process is already using this data folder.');}
const db=openIdentity(dir);
initBlocks(db);
initUploadAnalysis(db,root);
const mode=process.env.STAR_GAZE_STORAGE||'embedded';
db.exec('CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY,value TEXT NOT NULL)');
const previous=db.prepare("SELECT value FROM settings WHERE name='measurement_store'").get();
if(previous&&previous.value!==mode)throw Error('Choose a separate STAR_GAZE_DATA folder for a different measurement store.');
await openMeasurements(dir);
db.prepare("INSERT OR IGNORE INTO settings VALUES('measurement_store',?)").run(mode);
// The journal exists before the measurement transaction, including on the optional remote store.
await recoverSurveyImports(snapshot,rawDataset);
let recovering=false;
const recoveryTimer=setInterval(async()=>{
 if(recovering)return;recovering=true;
 try{await recoverSurveyImports(snapshot,rawDataset);}finally{recovering=false;}
},60000);recoveryTimer.unref();
const guide=await fs.readFile(path.join(root,'guide.html'),'utf8');
// The street scene is self-contained. Keep the legacy map's network allowances
// off this route. URL fragments are read by the browser for camera and sample state.
const cityHTML=await fs.readFile(path.join(root,'city.html'),'utf8');
const cityPolicy="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: data: https://gibs.earthdata.nasa.gov; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const atlasTiles=JSON.parse(await fs.readFile(path.join(root,'public/atlas-pack.json'),'utf8'));
const staticFiles=new Map();
async function assets(dir,prefix=''){
 for(const f of await fs.readdir(dir,{withFileTypes:true})){
  const loc=path.join(dir,f.name),url=prefix+'/'+f.name;
  if(f.isDirectory())await assets(loc,url);else if(f.isFile())staticFiles.set(url,loc);
 }
}
await assets(path.join(root,'public'));
const mime={'.txt':'text/plain;charset=utf-8','.woff2':'font/woff2','.js':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.tif':'image/tiff','.zip':'application/zip','.json':'application/json'};
const html=(body,status=200)=>new Response(body,{status,headers:{'Content-Type':'text/html;charset=utf-8'}});
const redirect=(location,extra={})=>new Response(null,{status:303,headers:{Location:location,...extra}});
function tileDB(){
 const adapt=(sql,params=[])=>({bind:(...v)=>adapt(sql,v),first:async()=>db.prepare(sql).get(...params),run:()=>db.prepare(sql).run(...params.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v))});
 return {prepare:adapt,batch:async statements=>{db.exec('BEGIN');try{for(const s of statements)s.run();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}};
}
const quickHost=/^[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com$/;
const configuredHost=new URL(publicOrigin).host,localHost=new URL(localOrigin).host;
async function requestOrigin(host){
 if(host===localHost)return localOrigin;
 // A permanent deployment accepts only its configured hostname. A temporary
 // hostname must be the exact address registered by this Mac's tunnel.
 if(quickHost.test(host)&&(['localhost','127.0.0.1'].includes(new URL(publicOrigin).hostname)||quickHost.test(configuredHost))){
  try{
   const current=(await fs.readFile(path.join(dir,'public-test-flight-url.txt'),'utf8')).trim();
   return current==='https://'+host?current:null;
  }catch(e){if(e.code!=='ENOENT')throw e;}
 }
 return host===configuredHost?publicOrigin:null;
}
async function handle(req){
 const host=req.headers.host;
 const origin=await requestOrigin(host);
 if(!origin)return new Response('Unknown host',{status:400});
 const secure=origin.startsWith('https:');
 const cookieName=secure?'__Host-sg_session':'sg_session';
const cookie=(value,age)=>cookieName+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+age+(secure?'; Secure':'');
 const url=new URL(req.url,origin),route=url.pathname,post=req.method==='POST';
 if(url.origin!==origin)return new Response('Invalid origin',{status:400});
 if(!['GET','HEAD','POST'].includes(req.method))return new Response(null,{status:405});
 const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.split('=')[1];
 const user=visitor(db,token);
 if(!post&&route.startsWith('/api/skyglow/tiles/')){
  const match=/^\/api\/skyglow\/tiles\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})\.png$/.exec(route);
  if(!match)return new Response('Invalid tile',{status:400});
  const [z,x,y]=match.slice(1).map(Number);
  if(z>19||x>=2**z||y>=2**z)return new Response('Tile outside grid',{status:400});
  const year=url.searchParams.get('year');
  if(year!==null&&(!/^\d{4}$/.test(year)||Number(year)<2012||Number(year)>2025))return new Response('Invalid radiance year',{status:400});
  return new Response(skyglow.tile(z,x,y,year===null?null:Number(year)),{headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}});
 }
 if(!post&&route.startsWith('/api/atlas/')){
  const parsed=route.match(/^\/api\/atlas\/((?:8|10|12|14)\/\d{1,5}\/\d{1,5})\.pbf$/);
  if(!parsed)return new Response('Invalid tile',{status:400});
  const data=atlasTiles[parsed[1]];
  if(!data)return new Response(null,{status:204});
  return new Response(Buffer.from(data,'base64'),{headers:{'content-type':'application/x-protobuf','content-encoding':'gzip','cache-control':'public, max-age=3600'}});
 }
 // Original deep links use /?extent=field and /?campaign=<id>.
 if(!post&&(route==='/city'||route==='/testing'||route==='/'&&!url.search)){
  const response=html(cityHTML);
  response.headers.set('Content-Security-Policy',cityPolicy);
  return response;
 }
 if(!post&&staticFiles.has(route))return new Response(await fs.readFile(staticFiles.get(route)),{headers:{'Content-Type':mime[path.extname(route)]||'application/octet-stream'}});
 let body;
 if(post){
  if(req.headers.origin!==origin&&!(route==='/api/device/upload'&&req.headers.origin===undefined))return new Response('Expected same-origin request.',{status:403});
  const limit=route==='/api/blocks'?3500000:['/api/lab','/api/device/upload'].includes(route)?2000000:8192;
  if(Number(req.headers['content-length'])>limit)return new Response('Request too large',{status:413});
  const parts=[];let bytes=0;for await(const part of req){bytes+=part.length;if(bytes>limit)return new Response('Request too large',{status:413});parts.push(part);}body=route==='/api/device/upload'?Buffer.concat(parts):Buffer.concat(parts).toString('utf8');
 }
 if(!post&&route==='/api/testing')return testingSurvey(user,url);
 if(post&&route==='/api/session'){
  try{
   const f=new URLSearchParams(body),action=f.get('action'),name=(f.get('name')||'').trim().toLowerCase();
   if(action==='logout'){logout(db,token);return Response.json({signedIn:false},{headers:{'Set-Cookie':cookie('',0)}});}
   if(!['login','register'].includes(action))return Response.json({error:'Choose sign in or create account.'},{status:400});
   budget(db,action==='register'?'signup':'signin',action==='register'?120:600,3600000);
   const value=await authenticate(db,name,f.get('password'),action==='register');
   return Response.json({signedIn:true,user:name},{headers:{'Set-Cookie':cookie(value,604800)}});
  }catch(e){return Response.json({error:e.status===429?'Please try again later.':/username|password|already in use/i.test(e.message)?e.message:'Unable to sign in.'},{status:e.status||400});}
 }
 if(route==='/api/device'||route==='/api/device/upload'){
  const h={};for(const n of ['authorization','content-type','origin'])if(req.headers[n]!==undefined)h[n]=req.headers[n];
  return routeDevice(db,user,new Request(url,{method:req.method,headers:h,body}));
 }
 if(!post&&route==='/inspection')return html(await inspectionPage(db,user,url));
 if(route==='/api/blocks'){
  if(post&&user)budget(db,'blocks:'+user.userId,90,3600000);
  return blockRoute(db,user,url,post,body);
 }
 if(route==='/api/lab'){
  if(post&&user){budget(db,'mutate:'+user.userId,100,3600000);budget(db,'all-writes',1200,3600000);}
  const request=new Request(url,{method:post?'POST':'GET',headers:post?{'Content-Type':'application/json',Origin:origin}:{},body});
  return identity.run(user,()=>post?POST(request):GET(request,skyglow));
 }
 if(!post&&route==='/api/tiles')return cachedMapTile(new Request(url,{headers:{referer:origin+'/'}}),tileDB());
 if(!post&&['/','/map','/verify','/recommendations','/analysis','/official-data','/data','/model'].includes(route))return html(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Star Gaze · Data Lab</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/leaflet.css"><link rel="stylesheet" href="/lab.css"><body><div id="root" data-name="${esc(user?.displayName||'Public visitor')}" data-account="${user?'yes':'no'}"></div>${route==='/verify'?'<script src="/leaflet.js" defer></script>':''}<script type="module" src="${route==='/verify'?'/verify.js':'/lab.js'}"></script></body></html>`);
 if(!post&&route==='/field-guide')return html(page('Conrad field demonstration',guide));
 if(!post&&route==='/account')return html(accountPage(user,url.searchParams.get('next')==='block'?'block':''));
 if(!post&&route==='/healthz')return Response.json({ready:true});
 const form=new URLSearchParams(body);
 if(post&&(route==='/login'||route==='/register')){
  const register=route==='/register',name=(form.get('name')||'').trim().toLowerCase();
  budget(db,register?'signup':'signin',register?120:600,3600000);
  if(!register)budget(db,'attempt:'+name,30,900000);
  const value=await authenticate(db,name,form.get('password'),register);
  return redirect(form.get('next')==='block'?'/verify?plan=1':'/map',{'Set-Cookie':cookie(value,604800)});
 }
 if(post&&route==='/logout'){logout(db,token);return redirect('/',{'Set-Cookie':cookie('',0)});}
 if(!user)return redirect('/account');
 if(!post&&route==='/contributions')return html(await contributionsPage(db,user));
 if(post&&route==='/submit'){budget(db,'submit:'+user.userId,100,3600000);await submit(db,user,form);return redirect('/contributions');}
 if(['/review','/review-file','/decide'].includes(route)&&!user.reviewer)return new Response('Reviewer access required.',{status:403});
 if(!post&&route==='/review')return html(reviewPage(db));
 if(!post&&route==='/review-file'){
  const row=db.prepare("SELECT owner,id FROM reviews WHERE id=? AND state='pending'").get(url.searchParams.get('id'));
  if(!row)return new Response('Unknown submission',{status:404});
  const file=await rawDataset(row.owner,row.id);return new Response(file.raw_csv,{headers:{'Content-Type':'text/csv;charset=utf-8','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name)}});
 }
 if(post&&route==='/decide'){await decide(db,user,form);return redirect('/review');}
 return new Response('Not found',{status:404});
}
const server=http.createServer(async(req,res)=>{
 let reply;
 try{reply=await handle(req);}catch(e){const status=e.status||400;reply=html(page('Request could not be completed','<p>'+esc(e.message)+'</p><p><a href="/map">Return to the lab</a></p>'),status);}
 let body=req.method==='HEAD'?null:Buffer.from(await reply.arrayBuffer());
 const compressible=/^(application\/(?:javascript|json|geo\+json)|text\/)/.test(reply.headers.get('content-type')||'');
 if(body&&body.length>2048&&compressible&&/(?:^|,|\s)gzip(?:\s*,|\s*$)/i.test(req.headers['accept-encoding']||'')){
  body=await gzipBody(body);reply.headers.set('Content-Encoding','gzip');reply.headers.set('Vary','Accept-Encoding');reply.headers.delete('Content-Length');
 }
 res.writeHead(reply.status,{'cache-control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://gibs.earthdata.nasa.gov; connect-src 'self'; frame-src https://www.darkmap.cn; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",...Object.fromEntries(reply.headers)});
 res.end(body);
});
server.requestTimeout=30000;
server.listen(port,'127.0.0.1',async()=>{
 console.log('Star Gaze ready at 127.0.0.1:'+port+'; configured origin '+publicOrigin);
 if(process.env.STAR_GAZE_PREVIEW_OPEN==='1'&&process.platform==='darwin'){
  const {execFile}=await import('node:child_process');
  execFile('/usr/bin/open',[localOrigin+'/'],err=>{if(err)console.log('Open '+localOrigin+'/ in a browser.');});
 }
});
async function stop(){clearInterval(recoveryTimer);server.close(async()=>{await closeMeasurements();db.close();instanceLock.close();process.exit(0);});}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
