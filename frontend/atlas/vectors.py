"""Publish a compact, local vector tile set. Coordinates retain the XYZ tile grid."""
from fetch_overture import src,release,url
from roof import tile_sampler
import json,base64,math,gzip,collections,itertools,sys,time,os
from pathlib import Path
from concurrent.futures import ProcessPoolExecutor
from mapbox_vector_tile.Mapbox import vector_tile_pb2 as pb
from shapely.geometry import shape,box,MultiLineString
from shapely import union_all,intersection,line_merge,simplify
import mercantile,shapely
base=Path(__file__).resolve().parent
out=base/'built'
coast=union_all([shape(f['geometry']) for f in json.loads((out/'regional.json').read_text())['features']])
halo=coast.buffer(.003)
shapely.prepare(halo)
shapely.prepare(coast)
def value(v):
 return v.ListFields()[0][1] if v.ListFields() else None
def tags(f,keys,values):
 return {keys[a]:values[b] for a,b in zip(f.tags[::2],f.tags[1::2])}
def layer(tb,name,sz=4096):
 y=tb.layers.add();y.version=2;y.name=name;y.extent=sz
 return y
def saver(l):
 originalKeys={};originalValues={}
 def emit(geom,kind,**props):
  f=l.features.add();f.type=kind;f.geometry.extend(geom)
  for k,v in props.items():
   if v is None:continue
   if k not in originalKeys:
    originalKeys[k]=len(l.keys);l.keys.append(k)
   if v not in originalValues:
    originalValues[v]=len(l.values)
    if isinstance(v,str):l.values.add().string_value=v
    elif isinstance(v,int):l.values.add().sint_value=v
    else:l.values.add().double_value=v
   f.tags.extend([originalKeys[k],originalValues[v]])
 return emit
def encode(tile):
 data=tile.SerializeToString()
 return base64.b64encode(gzip.compress(data,compresslevel=6,mtime=0)).decode('ascii') if len(data)>16 else ''
def split(geom):
 x=y=i=0
 while i<len(geom):
  count=geom[i]>>3;typ=geom[i]&7;i+=1
  if typ==1:p=[]
  if typ==7:break
  for a in range(count):
   dx,dy=geom[i],geom[i+1];i+=2
   x+=(dx>>1)^-(dx&1);y+=(dy>>1)^-(dy&1);p.append((x,y))
  if typ==2 and len(p)>1:yield p
def u(n):return n*2 if n>=0 else -n*2-1
def compact_lines(lines):
 x=y=0
 for line in lines:
  pts=[pt for pt,_ in itertools.groupby((round(a),round(b)) for a,b in line)]
  if len(pts)<2:continue
  yield 9
  xx,yy=pts[0];yield u(xx-x);yield u(yy-y);x=xx;y=yy
  yield 2+(len(pts)-1)*8
  for xx,yy in pts[1:]:
   yield u(xx-x);yield u(yy-y);x=xx;y=yy
def load(layer,xy,z):
 p=src/layer/str(z)/(str(xy[0])+'-'+str(xy[1])+'.pbf')
 if p.is_file() and p.stat().st_size:
  t=pb.tile();t.ParseFromString(gzip.decompress(p.read_bytes()))
  return t.layers
 return []
def num(p,key):
 try:return float(p.get(key,0))
 except Exception:return 0
main_types={'motorway':0,'trunk':1,'primary':2,'secondary':3,'tertiary':4,'residential':5,'living_street':5,'unclassified':5,'service':6,'pedestrian':6,'footway':7,'cycleway':7,'path':7,'steps':7}
def stage(xy):
 x,y=xy
 bounds=box(*mercantile.bounds(x,y,14))
 if not halo.intersects(bounds):return (xy,'',[],{})
 tile=pb.tile()
 buildings=saver(layer(tile,'buildings'));roads=saver(layer(tile,'roads'))
 stats=collections.Counter()
 sample=tile_sampler(x,y)
 for l in load('buildings',xy,14):
  if l.name not in ['building','building_part']:continue
  vals=[value(v) for v in l.values]
  for f in l.features:
   if f.type!=3:continue
   p=tags(f,l.keys,vals)
   if p.get('is_underground') or p.get('has_parts') and l.name=='building':continue
   s=p.get('@geometry_source','None')
   h=num(p,'height');lvl=num(p,'num_floors')
   if 1<=h<=700:q=2
   elif 1<=lvl<170:q=1;h=lvl*3.15
   else:
    approx=sample(next(split(f.geometry),()))
    if 1<=approx<=700:h=approx;q=3
    else:h=9;q=0
   bottom=max(0,num(p,'min_height'))
   if bottom>=h:bottom=0
   buildings(f.geometry,3,h=int(round(h)),s=q,b=round(bottom) if bottom else None)
   stats[f'height-{q}']+=1;stats['source-'+s]+=1
 coarse=[]
 for l in load('transportation',xy,14):
  if l.name!='segment':continue
  vals=[value(v) for v in l.values]
  for f in l.features:
   if f.type!=2:continue
   p=tags(f,l.keys,vals);g=main_types.get(p.get('class'))
   if g is None or p.get('subtype')!='road':continue
   # Exclude signed underground segments from the road network.
   if 'is_tunnel' in p.get('road_flags',''):continue
   name=None
   if g<=5 and p.get('@name'):
    name=p.get('@name')
    if p.get('names'):
     name=json.loads(p['names']).get('common',{}).get('en',name)
    name=str(name)[:80]
   roads(f.geometry,2,g=g,n=name)
   if g<=5:
    # Send only this tile's interior to the lower zoom line merger.
    for line in split(f.geometry):
     glob=[(x*4096+a,y*4096+b) for a,b in line]
     coarse.append((g,name if g<=3 else None,glob))
   stats['road-'+str(g)]+=1
 return (xy,encode(tile),coarse,stats)
def simplify_lines(task):
 (x,y,z),data=task
 factor=2**(14-z)
 t=pb.tile()
 emit=saver(layer(t,'roads'))
 grouped=collections.defaultdict(list)
 limit=2 if z==8 else 3 if z==10 else 5
 for g,name,points in data:
  if g>limit:continue
  if z<12 or g>3:name=None
  grouped[(g,name)].append([(a/factor-4096*x,b/factor-4096*y) for a,b in points])
 bounds=box(-24,-24,4120,4120)
 for (g,name),lines in grouped.items():
  try:
   merged=simplify(intersection(line_merge(MultiLineString(lines)),bounds),2.6 if z==8 else 1.6 if z==10 else .8,preserve_topology=False)
  except Exception:continue
  def pieces(o):
   if o.is_empty:return
   if o.geom_type=='LineString' and o.length>1:yield o.coords
   elif hasattr(o,'geoms'):
    for c in o.geoms:yield from pieces(c)
  path=list(compact_lines(pieces(merged)))
  if path: emit(path,2,g=g,n=name)
 return (x,y,z),encode(t)
def build():
 stats=collections.Counter()
 idx={}
 targets=sorted(set(tuple(map(int,p.stem.split('-'))) for p in (src/'buildings/14').glob('*.pbf')))
 assert len(targets)>=1300
 co=collections.defaultdict(list)
 with ProcessPoolExecutor(max_workers=5) as pool:
  for i,(xy,data,batch,counts) in enumerate(pool.map(stage,targets,chunksize=4)):
   if data:
    x,y=xy;idx[f'14/{x}/{y}']=data;stats.update(counts)
    for z in (8,10,12):
     key=(x>>(14-z),y>>(14-z),z)
     co[key].extend(batch)
   if i%200==0:print(i,len(idx),sum(map(len,idx.values())),flush=True)
  print('lower zoom levels',len(co),flush=True)
  for (x,y,z),data in pool.map(simplify_lines,sorted(co.items())):
   if data:idx[f'{z}/{x}/{y}']=data
 stats['tiles']=len(idx);stats['size']=sum(map(len,idx.values()))
 (out/'tiles.json').write_text(json.dumps(idx,separators=(',',':')))
 (out/'vectors.json').write_text(json.dumps(dict(attribution='© OpenStreetMap contributors, Overture Maps Foundation',release=release,urls=[url(l) for l in ['transportation','buildings']],counts=stats,notes='Counts are retained tile features including edge duplicates. s=2 published map heights, s=1 floor estimates at 3.15 m, s=3 median positive CNBH modeled height (2020) within roof or one central sample for subpixel buildings, s=0 illustrative 9 m where unknown. The outline coverage extends to the edge of bordering vector tiles.'),ensure_ascii=False))
 print(stats)
if __name__=='__main__':build()
