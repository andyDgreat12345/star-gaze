"""Read region-sized ranges of release PMTiles. Never request whole archives."""
import gzip,json,sys,math,subprocess,time,os,threading
from pathlib import Path
from pmtiles.reader import Reader
from pmtiles.tile import zxy_to_tileid,deserialize_directory,find_tile
import mercantile, mapbox_vector_tile as mvt
from collections import Counter
from concurrent.futures import ThreadPoolExecutor,as_completed
base=Path(__file__).resolve().parent
src=base/'src'
cache=src/'pm';cache.mkdir(parents=True,exist_ok=True)
release='2026-12-16.0'
world=[113.67,22.375,114.69,22.918]
def url(layer): return f'https://tiles.overturemaps.org/{release}/{layer}.pmtiles'
def read(layer,i,n):
 p=cache/f'{layer}-{i}-{n}'
 if not p.is_file():
  if n>8000000:raise ValueError(n)
  if i==0 and n==127 and (src/(layer+'.bin')).exists():return (src/(layer+'.bin')).read_bytes()
  for k in range(4):
   r=subprocess.run(['curl','-fsSL','--max-time',str(15+k*8),'--range',f'{i}-{i+n-1}',url(layer)],capture_output=True)
   if r.returncode==0 and len(r.stdout)==n:
    p2=p.with_suffix(f'.{os.getpid()}-{threading.get_ident()}')
    p2.write_bytes(r.stdout);p2.replace(p)
    break
   time.sleep(0.5)
  else:raise ValueError(f'{layer} {i} {n} {len(r.stdout)} {r.stderr[:100]}')
 return p.read_bytes()
def reader(layer):
 return Reader(lambda i,n:read(layer,i,n))
def tile(layer,t):
 out=src/layer/str(t.z)/f'{t.x}-{t.y}.pbf'
 out.parent.mkdir(parents=True,exist_ok=True)
 if not out.exists():
  p=reader(layer).get(t.z,t.x,t.y) or b''
  out.write_bytes(p)
 return out
def unpack(f):
 return mvt.decode(gzip.decompress(f.read_bytes()),default_options={'y_coord_down':True}) if f.stat().st_size else {}
def lnglat(t,extent,p):
 xx=(t.x+p[0]/extent)/2**t.z
 yy=(t.y+p[1]/extent)/2**t.z
 return [round(xx*360-180,7),round(math.degrees(math.atan(math.sinh(math.pi*(1-2*yy)))),7)]
def info(layer,z):
 t=mercantile.tile(114.06,22.546,z); f=tile(layer,t)
 s=[(k,len(x['features']),x['extent'],{key:str(v)[:44] for key,v in x['features'][0]['properties'].items() if not key.startswith('id')}) for k,x in unpack(f).items() if x['features']]
 print(layer,z,t.x,t.y,len(list(mercantile.tiles(*world,z))),f.stat().st_size,str(s)[:1400],flush=True)
def fetch(layer,z,bbox):
 tiles=list(mercantile.tiles(*bbox,z))
 out=src/layer/str(z);out.mkdir(parents=True,exist_ok=True)
 rd=reader(layer);h=rd.header()
 import functools
 @functools.lru_cache(None)
 def direct(o,n):return deserialize_directory(read(layer,o,n))
 def locate(t):
  ident=zxy_to_tileid(t.z,t.x,t.y);o,n=h['root_offset'],h['root_length']
  for depth in range(6):
   e=find_tile(direct(o,n),ident)
   if not e:return None
   if e.run_length>0:return h['tile_data_offset']+e.offset,e.length
   o,n=h['leaf_directory_offset']+e.offset,e.length
 rec=[]
 for t in tiles:
  p=out/f'{t.x}-{t.y}.pbf'
  if p.exists():continue
  bounds=locate(t)
  if not bounds:p.write_bytes(b'');continue
  rec.append((*bounds,t,p))
 batches=[]
 for o,n,t,p in sorted(rec):
  if batches and o<=batches[-1][1]+1400 and o+n-batches[-1][0]<750000:
   batches[-1][1]=max(o+n,batches[-1][1]);batches[-1][2].append((o,n,p))
  else:batches.append([o,o+n,[(o,n,p)]])
 print(layer,z,'total',len(tiles),'pending',len(rec),'batches',len(batches),'MB',sum(b-a for a,b,_ in batches)/1e6,flush=True)
 def one(batch):
  o,e,rows=batch
  data=read(layer,o,e-o)
  for a,n,p in rows:
   raw=data[a-o:a-o+n]
   if not gzip.decompress(raw):raise ValueError(p)
   p.write_bytes(raw)
 with ThreadPoolExecutor(max_workers=6) as pool:
  for i,f in enumerate(as_completed([pool.submit(one,b) for b in batches])):
   f.result()
   if (i+1)%10==0:print(i+1,'done',flush=True)
 print('Complete',layer,z,flush=True)
if __name__=='__main__':
 if sys.argv[1]=='info':
  with ThreadPoolExecutor(max_workers=5) as pool:
   for f in as_completed([pool.submit(info,l,z) for l,z in [('divisions',10),('divisions',12),('base',11),('transportation',12),('transportation',14),('buildings',12),('buildings',14)]]):
    try:f.result()
    except Exception as e:print(e,flush=True)
 else:fetch(sys.argv[1],int(sys.argv[2]),list(map(float,sys.argv[3:])) or world)
