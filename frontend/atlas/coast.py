from regions import *
from concurrent.futures import ProcessPoolExecutor
def land(p):
 x,y=map(int,p.stem.split('-'));t=mercantile.Tile(x,y,11)
 data=unpack(p)['land'];extent=data['extent'];clip=box(0,0,extent,extent)
 g=[as_poly(shape(f['geometry']),0.25) for f in data['features'] if f['properties'].get('class') in ['land','island','islet'] and f['geometry']['type'] in ['Polygon','MultiPolygon']]
 return wgs(t,extent,as_poly(shapely.union_all(g).intersection(clip),.01))
if __name__=='__main__':
 states=[]
 for t,d in tiles('divisions',12):
  ar=d.get('division_area',{})
  for f in ar.get('features',[]):
   p=f['properties']
   if p.get('@name')=='深圳市' and p.get('class')=='maritime':
    states.append(wgs(t,ar['extent'],as_poly(shape(f['geometry']),.01).intersection(box(0,0,ar['extent'],ar['extent']))))
 city=as_poly(shapely.union_all(states,grid_size=1e-7))
 with ProcessPoolExecutor(max_workers=4) as pool:
  l=[v for v in pool.map(land,sorted((src/'base/11').glob('*.pbf'))) if not v.is_empty]
 print(len(l),'parts',flush=True)
 coast=as_poly(shapely.union_all(l,grid_size=.0000001))
 core=as_poly(shapely.intersection(coast,city),.00000018)
 print('refined',core.bounds,core.area*11400,'sea and mainland',city.bounds,city.area*11400)
 print('islands',[(len(a.exterior.coords),round(a.area*11400,2),centroid(a)) for a in sorted(polygons(core),key=lambda a:-a.area)[:10]])
 write(out/'coast.json',mapping(shapely.set_precision(core,.0000005)))

