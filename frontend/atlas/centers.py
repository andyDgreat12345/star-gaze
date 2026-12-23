"""Choose built-up targets for the optional '3D buildings' shortcut."""
from vectors import split,pb,tags,value
from regions import out,base,write
import json,gzip,base64,math,mercantile,numpy as np
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from shapely.geometry import shape,mapping
import shapely
from pyproj import Transformer
from scipy.ndimage import gaussian_filter,distance_transform_edt
def main():
 tiles=json.loads((out/'tiles.json').read_text())
 keys=[(int(k.split('/')[1]),int(k.split('/')[2]),v) for k,v in tiles.items() if k.startswith('14/')]
 x0=min(k[0] for k in keys);y0=min(k[1] for k in keys)
 x1=max(k[0] for k in keys)+1;y1=max(k[1] for k in keys)+1
 n=16
 w,h=(x1-x0)*n,(y1-y0)*n
 frame=np.zeros((h,w),dtype='float32')
 trans=from_bounds(*mercantile.xy(*mercantile.ul(x0,y1,14)),*mercantile.xy(*mercantile.ul(x1,y0,14)),w,h)
 for x,y,data in keys:
  t=pb.tile();t.ParseFromString(gzip.decompress(base64.b64decode(data)))
  for l in t.layers:
   if l.name!='buildings':continue
   vals=[value(v) for v in l.values]
   for f in l.features:
    p=tags(f,l.keys,vals);r=next(split(f.geometry),[])
    if not r:continue
    a=sum(v for v,u in r)/len(r);b=sum(u for v,u in r)/len(r)
    if not (0<=a<4096 and 0<=b<4096):continue
    i=int(n*(y-y0+b/4096));j=int(n*(x-x0+a/4096))
    frame[i,j]+=min(.7+p['h']**1.5/65,40)
 tr=Transformer.from_crs(4326,3857,always_xy=True);toLL=Transformer.from_crs(3857,4326,always_xy=True)
 layers={}
 weights=gaussian_filter(frame,2.2)
 for key in ['regional','subdistricts']:
  f=json.loads((out/(key+'.json')).read_text())['features']
  ids=rasterize([(mapping(shapely.transform(shape(d['geometry']),tr.transform,interleaved=False)),d['id']) for d in f],out_shape=frame.shape,transform=trans,dtype='uint8')
  group=[None]
  for d in f:
   i,j=np.nonzero(ids==d['id'])
   assert len(i)
   boundary=distance_transform_edt(ids==d['id'])[i,j]
   quality=weights[i,j]*np.clip(boundary/3,.1,1)
   k=quality.argmax()
   ll=toLL.transform(*(trans*(j[k]+.5,i[k]+.5)))
   group.append([round(a,6) for a in ll])
   print(key,d['properties']['en'],group[-1],round(quality[k],1))
  layers[key]=group
 write(base.parent/'app/atlas/centers.json',layers)
if __name__=='__main__':main()
