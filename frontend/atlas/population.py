"""Citywide residential context at native WorldPop cell centers."""
from pathlib import Path
import json, math, subprocess, numpy as np, rasterio, base64, hashlib
from urllib.parse import urlencode
from regions import src,out,base,write
from rasterio.features import rasterize
service='https://worldpop.arcgis.com/arcgis/rest/services/WorldPop_Total_Population_100m/ImageServer'
definition=src/'population-meta.json'
if not definition.exists():
 definition.write_bytes(subprocess.check_output(['curl','-fsSL','--retry','2',service+'?f=json']))
info=json.loads(definition.read_bytes())
left,top=info['extent']['xmin'],info['extent']['ymax']
dx,dy=info['pixelSizeX'],info['pixelSizeY']
c0,c1=math.floor((113.74-left)/dx),math.ceil((114.63-left)/dx)
r0,r1=math.floor((top-22.87)/dy),math.ceil((top-22.39)/dy)
bbox=[left+c0*dx,top-r1*dy,left+c1*dx,top-r0*dy]
query={'bbox':','.join(format(x,'.12f') for x in bbox),'bboxSR':4326,'imageSR':4326,'size':f'{c1-c0},{r1-r0}','adjustAspectRatio':'false','time':1577836800000,'pixelType':'F32','interpolation':'RSP_NearestNeighbor','format':'tiff','renderingRule':'{"rasterFunction":"None"}','f':'image'}
source=service+'/exportImage?'+urlencode(query)
tif=src/'worldpop2020.tif'
if not tif.exists():
 b=subprocess.check_output(['curl','-fsSL','--max-time','420','--retry','2',source])
 print(source,len(b),b[:60],flush=True)
 assert b[:2] in [b'II',b'MM'];tif.write_bytes(b)
with rasterio.open(tif) as f:
 assert f.crs.to_epsg()==4326 and f.dtypes[0]=='float32' and f.count==1
 assert abs(dx-f.transform.a)<1e-10 and abs(dy+f.transform.e)<1e-10
 assert np.allclose(bbox,list(f.bounds),rtol=0,atol=1e-6)
 assert (f.width,f.height)==(c1-c0,r1-r0)
 a=f.read(1,masked=True).astype('float32').filled(np.nan)
 a[a==np.float32(info['noDataValue'])]=np.nan
 print(f.shape,np.nanmax(a),np.nanmin(a),np.nanpercentile(a,[10,50,95,99]))
 assert np.nanmax(a)<6553 and np.nanmin(a)>=0
 old=base.parent/'population/worldpop2020.tif'
 if old.exists():
  with rasterio.open(old) as ref:
   i,j=f.index(*ref.xy(0,0))
   raw=ref.read(1,masked=True).filled(np.nan)
   raw[raw==np.float32(info['noDataValue'])]=np.nan
   np.testing.assert_allclose(a[i:i+ref.height,j:j+ref.width],raw,atol=.005,equal_nan=True)
   print('Verified against the entire published route crop',ref.shape)
 stats={}
 for n in ['regional','subdistricts']:
  regions=json.loads((out/(n+'.json')).read_bytes())['features']
  m=rasterize([(p['geometry'],p['id']) for p in regions],out_shape=a.shape,transform=f.transform,fill=0,dtype='uint8')
  if n=='regional':
   a[m==0]=np.nan
   assert np.isfinite(a).sum()>120000
  def point_stats(mask):
   cells=a[mask]
   return {'valid':int(np.isfinite(cells).sum()),'total':int(mask.sum()),'residents':round(np.nansum(cells,dtype=np.float64))}
  stats[n]=[point_stats(m!=0)]+[point_stats(m==p['id']) for p in regions]
 print('Shenzhen total over valid cells',stats['regional'][0])
 cells=np.where(np.isfinite(a),np.rint(a*10),65535).astype('<u2')
 write(base.parent/'app/atlas/population.json',dict(credit='WorldPop and CIESIN via Esri, CC BY 4.0',date='2020',unit='Estimated residents per cell',step=dx,width=f.width,height=f.height,x0=f.bounds.left,y0=f.bounds.top,stats=stats,sha256=hashlib.sha256(tif.read_bytes()).hexdigest(),source=source,doi='https://doi.org/10.5258/SOTON/WP00645',data=base64.b64encode(cells.tobytes()).decode('ascii')))

