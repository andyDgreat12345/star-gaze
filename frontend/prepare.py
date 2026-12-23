"""Build the local, metric Futian district model from the surveyed sample cells and open map extracts."""
from pathlib import Path
import json, math, random, xml.etree.ElementTree as etree, collections
import shapely as sh
from shapely.geometry import Polygon,LineString,Point,box
BASE=Path(__file__).resolve().parent
def read(p):return json.loads((BASE/p).read_text())
rng=random.Random(271828)
def xy(x,y):return [round((float(x)-114.0453)*102693,2),round((22.5515-float(y))*111195,2)]
def coords(r):return [xy(*p) for p in r]
def rounded(line):return [[round(x,2),round(z,2)] for x,z in line.coords]
def point(p):return [round(p.x,2),round(p.y,2)]
bounds=box(-1120,-1320,1120,1320)
r=etree.parse(BASE/'buildings/map.osm')
nodes={n.get('id'):xy(n.get('lon'),n.get('lat')) for n in r.findall('node')}
def tags(n):return {t.get('k'):t.get('v')for t in n.findall('tag')}
roads=[]
for w in r.findall('way'):
 tag=tags(w);kind=tag.get('highway')
 if not kind or tag.get('tunnel')=='yes' or tag.get('indoor')=='yes' or kind in ('construction','corridor') or tag.get('location')=='underground':continue
 pts=[nodes[n.get('ref')] for n in w.findall('nd')]
 if len(pts)<2:continue
 line=LineString(pts).intersection(bounds)
 main=kind in ('primary','trunk','secondary','tertiary','residential','unclassified')
 lanes=int(tag['lanes']) if tag.get('lanes','').isdigit() else {'primary':3,'secondary':3,'trunk':4}.get(kind,2)
 width=lanes*3.35+.6 if main else 4.5 if (kind=='service' or kind.endswith('_link')) else 2
 for part in getattr(line,'geoms',[line]):
  if part.geom_type!='LineString' or part.length<1:continue
  roads.append(dict(pts=rounded(part.simplify(.32)),kind=kind,w=round(width,1),n=lanes if main else 1,name=tag.get('name:en',''),id=w.get('id')))
roads.sort(key=lambda x:x['w'])
def transform(item):
 o={'p':coords(item['ring']),'k':item['kind']}
 if item.get('holes'):o['holes']=[coords(i) for i in item['holes']]
 return o
land=[transform(i) for i in read('buildings/land.json')]
areas=[]
for a in land:
 if len(a['p'])<3:continue
 poly=Polygon(a['p'],a.get('holes',[])).buffer(0)
 if a['k'] in ('park','garden','wood','grass'):areas.append(poly)
parks=sh.union_all(areas)
lakes=sh.union_all([Polygon(a['p']).buffer(0) for a in land if a['k'] in ('water','swimming_pool')])
bs=[];polys=[]
height_lookup=read('buildings/street-heights.json') if (BASE/'buildings/street-heights.json').exists() else {}
bsource=read('buildings/buildings.json')
extra=BASE/'buildings/extra.json'
if extra.exists():bsource+=read('buildings/extra.json')
else:bsource += [b for b in read('buildings/supplement.json') if not b.get('construction')]
for i in bsource:
 b=transform(i)
 if len(b['p'])<3:continue
 pg=Polygon(b['p'],b.get('holes',[])).buffer(0)
 if pg.is_empty or pg.area<8 or not bounds.intersects(pg):continue
 hh=i.get('height'); lv=i.get('levels')
 base=i.get('minHeight') or (i.get('minLevel') or 0)*3.15
 default={'school':17,'retail':14,'commercial':50,'office':51,'apartments':33,'roof':4,'hotel':45,'hospital':21,'service':4}.get(i['kind'],13 if pg.area>150 else 6)
 modeled=height_lookup.get(i['id']) if not i.get('podium') else None
 h=hh or (lv*3.15 if lv else modeled or default)
 if i.get('podium'):h=min(h,13)
 b.update(h=round(max(h,base+2),1),base=round(base,1),src=2 if hh else 1 if lv else 3 if modeled else 0,id=i['id'],name=i.get('name') or '')
 if pg.area>180 and h>=9:
  p=sh.maximum_inscribed_circle(pg,tolerance=.45);rad=p.length
  if rad>4:b['roof']=[*point(Point(p.coords[0])),round(min(12,rad*.6),1)]
 bs.append(b);polys.append(pg)
s=read('report.json')['report']['surface']['sampled_cells']
# Continuously driven section; omit the turn into the compound and the final GPS drift.
samples=[]
pop=read('population/population.json')
south,west,north,east=pop['bounds'];x0,z0=xy(west,north);x1,z1=xy(east,south)
dx=(x1-x0)/pop['cols'];dz=(z1-z0)/pop['rows']
for j in range(252,301):
 a=s[j];lon,lat=a['longitude'],a['latitude'];x,z=xy(lon,lat)
 col=int((lon-west)/(east-west)*pop['cols']);row=int((north-lat)/(north-south)*pop['rows'])
 street=0 if j<276 else 1 if j<287 else 2
 samples.append(dict(x=x,z=z,lon=round(lon,7),lat=round(lat,7),lux=round(a['value'],5),n=a['samples'],street=street,row=row,col=col,key=a['key']))
route=LineString([(p['x'],p['z']) for p in samples])
for i,s in enumerate(samples):
 s['d']=round(route.project(Point(s['x'],s['z'])),2)
 assert pop['values'][s['row']][s['col']] is not None
roads2=[LineString(i['pts']) for i in roads]
occupied=sh.union_all([g.buffer(i['w']/2+.5,quad_segs=2)for i,g in zip(roads,roads2) if i['w']>2]+[p.buffer(.6,quad_segs=1)for p in polys]+[lakes,route.buffer(2.3)])
sh.prepare(occupied);sh.prepare(parks)
trees=[];lamps=[];crossings=[]
for rd,l in zip(roads,roads2):
 if rd['w']<6.5 or l.length<15: continue
 spacing=10 if l.distance(route)<125 else 19
 if l.distance(route)>720:continue
 for side in [-1,1]:
  for j in range(0,int(l.length)-6,spacing):
   d=j+5;p=l.interpolate(d);q=l.interpolate(d+1);ang=math.atan2(q.y-p.y,q.x-p.x)+side*math.pi/2
   def off(k):return Point(p.x+k*math.cos(ang),p.y+k*math.sin(ang))
   if j%(3*spacing)==0:
    pole=off(rd['w']/2+1.15)
    if not occupied.contains(pole):lamps.append([*point(pole),round(ang,3),8.2 if rd['w']>8 else 6.4])
   pos=off(rd['w']/2+rng.uniform(2.4,4.5))
   if not occupied.contains(pos): trees.append([*point(pos),round(rng.uniform(4.8,9.2),1)])
for i in range(15500):
 x=rng.uniform(-960,980);z=rng.uniform(-990,920);p=Point(x,z)
 if parks.contains(p) and not occupied.contains(p):trees.append([round(x,2),round(z,2),round(rng.uniform(5,14),1)])
for n in r.findall('node'):
 if tags(n).get('highway')!='crossing':continue
 pt=Point(nodes[n.get('id')])
 if pt.distance(route)>375:continue
 d,k=min((l.distance(pt),k) for k,l in enumerate(roads2) if roads[k]['w']>=6)
 if d>3.8:continue
 l=roads2[k];a=l.project(pt);p=l.interpolate(max(0,a-1));q=l.interpolate(a+1)
 crossings.append([*point(l.interpolate(a)),round(math.atan2(q.y-p.y,q.x-p.x),4),roads[k]['w']])
worksite=[nodes[n.get('ref')] for w in r.findall('way') if w.get('id')=='535867202' for n in w.findall('nd')]
data={'worksite':worksite,'roads':roads,'buildings':bs,'land':land,'samples':samples,'trees':trees,'lamps':lamps,'crossings':crossings,'pop':dict(x=x0,z=z0,dx=dx,dz=dz,**pop),'source':read('buildings/metadata.json')}
print({k:len(v) for k,v in data.items()});print('Building data',collections.Counter(b['src'] for b in bs));print('Route m',route.length,'Readings',sum(s['n'] for s in samples))
print('Route intersects buildings',[(b['name'],b['id']) for b,p in zip(bs,polys) if p.intersects(route)])
for i in [0,8,17,24,30,41,48]:
 s=samples[i];print(i,s,pop['values'][s['row']][s['col']])
(BASE/'app/district.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))

