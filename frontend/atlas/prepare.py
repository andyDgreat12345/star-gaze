"""Create site data from committed tile and raster extracts. No interpolated street lux enters satellite summaries."""
import shutil,base64,time,hashlib
from collections import Counter
from regions import *
from rasterio.features import rasterize
from rasterio.transform import Affine
dest=base.parent/'app/atlas';dest.mkdir(exist_ok=True)
pin={'Bao’an':[113.841,22.668],'Guangming':[113.93,22.769],'Longhua':[114.04,22.682],'Longgang':[114.212,22.711],'Pingshan':[114.351,22.694],'Yantian':[114.266,22.596],'Dapeng':[114.468,22.576],'Luohu':[114.141,22.574],'Futian':[114.05,22.545],'Nanshan':[113.945,22.554]}
def mask_ids(places,meta):
 m=rasterize([(p['geometry'],p['id']) for p in places],out_shape=(meta['height'],meta['width']),transform=Affine.translation(meta['x0'],meta['y0'])*Affine.scale(meta['step'],-meta['step']),fill=0,dtype='uint8')
 return m
def encoded(m):return base64.b64encode(m.tobytes()).decode()
def bounds(b):return [round(k,6) for k in b]
def prepare():
 reg,sub=[json.loads((out/(k+'.json')).read_text())['features'] for k in ['regional','subdistricts']]
 sdata=json.loads((out/'satellite.json').read_text())
 assert len(reg)==10 and len(sub)==74
 for f in reg+sub:
  q=f['properties']
  g=shape(f['geometry'])
  q['bounds']=bounds(g.bounds)
  if 'zh' in q:
   cp=pin[q['en']]
   if g.contains(Point(cp)):q['pin']=cp
   else:print('use fallback pin',q['en'])
  q['id']=f['id']
 whole=as_poly(shapely.union_all([shape(f['geometry']) for f in reg]),1e-7)
 print('city shape',whole.bounds,'#homes',len(list(polygons(whole))))
 masks={}
 for key,meta in [('night',sdata),('annual',dict(sdata['annual'],x0=sdata['annual']['west'],y0=sdata['annual']['north']))]:
  ids=mask_ids(reg,meta);zones=mask_ids(sub,meta)
  zones[ids==0]=0
  masks[key]=dict(reg=encoded(ids),sub=encoded(zones))
  if key=='night':
   p=sdata['recent'][0]
   a=np.frombuffer(base64.b64decode(p['data']),dtype=np.uint8).reshape(ids.shape)
   assert np.all(a[ids!=0]>0)
   print('night pixels',np.count_nonzero(ids),'unassigned subdistricts',np.count_nonzero((ids>0)&(zones==0)),'bright',np.sum((a>=212)&(ids>0)))
   print('pixels by district',[(f['properties']['en'],int(np.sum(ids==f['id']))) for f in reg])
  else:print('annual',np.count_nonzero(ids))
 full={'reg':{'type':'FeatureCollection','features':reg},'sub':{'type':'FeatureCollection','features':sub},'city':simple(whole,.00005),'bbox':bounds(whole.bounds),'masks':masks}
 full['meta']={f:json.loads((out/(f+'.json')).read_text()) for f in ['vectors','division-credit','satellite-sources','relief-sources']}
 if (out/'height-source.json').exists():
  full['meta']['building-height']=json.loads((out/'height-source.json').read_text())
 days=out/'dayframes.json'
 if days.exists():
  rows=json.loads(days.read_bytes())
  sdata['days']=sorted([d['image'] for d in rows if d['image']['date']<sdata['day']['date']],key=lambda f:f['date'],reverse=True)[:6]
  sdata['clearest']=min((r for r in rows if r['image'] in sdata['days']),key=lambda r:r['percent'])['image']['date'] if sdata['days'] else None
  for row in rows:
   if row['image'] in sdata['days']:full['meta']['satellite-sources']['assets'].extend(row['metadata'])
 write(dest/'geography.json',full)
 write(dest/'satellite.json',sdata)
 for f in ['tiles.json','relief.json']:
  shutil.copy2(out/f,dest/f)
if __name__=='__main__':prepare()
