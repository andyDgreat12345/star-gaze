"""Match the city height source to the metric model where map elevations are absent."""
from roof import tile_sampler
from regions import base,write
import json,math,mercantile,collections
model=base.parent/'app/district.json'
layers=json.loads(model.read_bytes())['buildings']
project={}
def xy(a,b):
 return mercantile.xy(114.0453+a/102693,22.5515-b/111195)
for d in layers:
 if d['src'] not in [0,3] or d['k'] in ['roof','bridge','shed','garage','garages','service','canopy','carport'] or d['base']>0:continue
 x,y=xy(*d['p'][0])
 i,j,_=mercantile.tile(*mercantile.lnglat(x,y),14)
 west,south,east,north=mercantile.xy_bounds(i,j,14)
 def snap(p):
  a,b=xy(*p)
  return (round(4096*(a-west)/(east-west)),round(4096*(north-b)/(north-south)))
 height=tile_sampler(i,j)([snap(p) for p in d['p']])
 if height:project[d['id']]=height
print('Applied to',len(project),'of',sum(d['src'] in [0,3] for d in layers),'untagged volumes')
write(base.parent/'buildings/street-heights.json',project)
