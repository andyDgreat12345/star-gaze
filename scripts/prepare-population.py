"""Extract native 2020 WorldPop cells for the Shenzhen survey and its surroundings."""
from pathlib import Path
import json,math,sys,os,tempfile
from urllib.request import urlopen
from urllib.parse import urlencode
import numpy as np
import rasterio
from rasterio.windows import from_bounds,Window

service='https://worldpop.arcgis.com/arcgis/rest/services/WorldPop_Total_Population_1km/ImageServer'
with urlopen(service+'?f=json',timeout=30) as response: info=json.load(response)
left,top=info['extent']['xmin'],info['extent']['ymax']
dx,dy=info['pixelSizeX'],info['pixelSizeY']
c0,c1=math.floor((113.92-left)/dx),math.ceil((114.13-left)/dx)
r0,r1=math.floor((top-22.67)/dy),math.ceil((top-22.48)/dy)
bbox=[left+c0*dx,top-r1*dy,left+c1*dx,top-r0*dy]
query={'bbox':','.join(format(x,'.12f') for x in bbox),'bboxSR':4326,'imageSR':4326,'size':f'{c1-c0},{r1-r0}','adjustAspectRatio':'false','time':1577836800000,'pixelType':'F32','interpolation':'RSP_NearestNeighbor','format':'tiff','renderingRule':'{"rasterFunction":"None"}','f':'image'}
source=service+'/exportImage?'+urlencode(query)
out=Path(__file__).resolve().parents[1]/'public/lighting'
with tempfile.TemporaryDirectory() as tmp:
 local=Path(sys.argv[1]) if len(sys.argv)>1 else Path(tmp)/'population.tif'
 if len(sys.argv)<=1:
  with urlopen(source,timeout=50) as response:local.write_bytes(response.read())
 with rasterio.open(local) as src:
  assert src.crs.to_epsg()==4326
  w=from_bounds(113.92,22.48,114.13,22.67,src.transform)
  c,r=math.floor(w.col_off),math.floor(w.row_off)
  window=Window(c,r,math.ceil(w.col_off+w.width)-c,math.ceil(w.row_off+w.height)-r)
  values=src.read(1,window=window,masked=True)
  values=np.ma.masked_equal(values,np.float32(info['noDataValue']))
  assert values.max()<=info['maxValues'][0] and values.count()>0
  west,south,east,north=src.window_bounds(window)
  transform=src.window_transform(window)
  with rasterio.open(out/'shenzhen-survey-population-2020.tif','w',driver='GTiff',width=values.shape[1],height=values.shape[0],count=1,crs=src.crs,transform=transform,dtype='float32',nodata=-99999,compress='deflate') as dst:
   dst.write(values.filled(-99999).astype('float32'),1)
data=values.astype(float).filled(np.nan)
cells=[[None if not math.isfinite(x) else round(x,3) for x in row] for row in data]
assert np.nanmax(data)>0 and np.nanmin(data)>=0
meta={'product':'WorldPop total population 2020, 1 km','units':'estimated residents per native 30-arcsecond cell','source':source,'catalog':'https://hub.worldpop.org/Global1_2000-2020','year':2020,'bounds':[south,west,north,east],'rows':len(cells),'cols':len(cells[0]),'values':cells,'attribution':'WorldPop.org, Esri. WorldPop and CIESIN (2018), Global High Resolution Population Denominators Project. DOI 10.5258/SOTON/WP00647.','scope':'Shenzhen survey area and surroundings. Resident population is modeled from census and geographic input data.'}
(out/'shenzhen-survey-population-2020.json').write_text(json.dumps(meta,separators=(',',':')))
print(values.shape,meta['bounds'],float(np.nanmax(data)),len(values.compressed()),flush=True)
