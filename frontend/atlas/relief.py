"""Local shaded relief in Web Mercator from Copernicus GLO-30 and Overture land cover."""
import json,io,sys,base64,math
from concurrent.futures import ProcessPoolExecutor
import numpy as np, rasterio, mercantile
from rasterio.features import rasterize
from rasterio.transform import Affine,from_bounds
from rasterio.warp import reproject,Resampling
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt
from fetch_overture import src,unpack,url,release
from regions import write,out
from terrain_fetch import src as cop,sources
z=10;N=384
x0=833;y0=442;x1=841;y1=450
w=(x1-x0)*N;h=(y1-y0)*N
NW=mercantile.ul(x0,y0,z)
SE=mercantile.ul(x1,y1,z)
corners=[[NW.lng,NW.lat],[SE.lng,NW.lat],[SE.lng,SE.lat],[NW.lng,SE.lat]]
def landtile(xy):
 x,y=xy;f=src/'base/10'/f'{x}-{y}.pbf'
 data=unpack(f)
 tile=np.zeros([N,N],dtype=np.uint8)
 def fill(k,predicate):
  if k not in data:return
  objs=[]
  for f in data[k]['features']:
   g=f['geometry']
   if g['type'] not in ('Polygon','MultiPolygon'):continue
   p=f['properties'];c=predicate(p.get('subtype'),p.get('class'))
   if c!=None:objs.append((g,c))
  if len(objs):
   a=data[k]['extent']/N
   rasterize(objs,out=tile,transform=Affine.scale(a,a))
 fill('land',lambda s,c:1 if s=='land' else None)
 solid=tile.copy()
 fill('land_cover',lambda s,c:{'forest':2,'urban':3,'shrub':2,'barren':4,'grass':1,'crop':1}.get(s))
 tile[solid==0]=0
 fill('water',lambda s,c:0 if (s in ['ocean','water','reservoir','river','canal','pond'] and c not in ['waterfall','dam']) else None)
 return x,y,tile
def landcover():
 dest=src/'land.npy'
 if dest.exists():return np.load(dest)
 field=np.zeros((h,w),dtype='uint8')
 with ProcessPoolExecutor(max_workers=4) as pool:
  for x,y,tile in pool.map(landtile,[(x,y) for x in range(x0,x1) for y in range(y0,y1)]):
   i=(x-x0)*N;j=(y-y0)*N;field[j:j+N,i:i+N]=tile
 np.save(dest,field)
 return field
def dem():
 dst=np.zeros((h,w),dtype='float32')
 left,top=mercantile.xy(NW.lng,NW.lat);right,bottom=mercantile.xy(SE.lng,SE.lat)
 if '--fast' in sys.argv:return dst
 for i in (113,114):
  with rasterio.open(src/f'cop{i}.tif') as tif:
   reproject(source=rasterio.band(tif,1),destination=dst,dst_crs='EPSG:3857',dst_transform=from_bounds(left,bottom,right,top,w,h),resampling=Resampling.average,init_dest_nodata=False)
 np.maximum(dst,0,out=dst)
 # Continue outside the DEM tiles without a hard elevation seam.
 mask=np.indices(dst.shape,dtype='float32')
 x=left+(right-left)*(mask[1]+.5)/w;y=top+(bottom-top)*(mask[0]+.5)/h
 ll,tt=mercantile.xy(113,23);rr,bb=mercantile.xy(115,22)
 dst*=np.clip(np.minimum(np.minimum(x-ll,rr-x),np.minimum(y-bb,tt-y))/7800,0,1)
 return dst
def data_image(a):
 b=io.BytesIO();Image.fromarray(a).save(b,'WEBP',quality=90,method=5)
 return 'data:image/webp;base64,'+base64.b64encode(b.getvalue()).decode()
def compose():
 land=landcover()
 print('geographic extent',corners,'land classes',np.unique(land,return_counts=True),flush=True)
 depth=distance_transform_edt(land==0).astype('float32')
 surface=dem()
 y,x=np.gradient(gaussian_filter(surface,0.63))
 relief=(.7*x+.72*y)/(50+np.sqrt(x*x+y*y))
 relief+=.26*(surface-gaussian_filter(surface,2.5))/(20+np.abs(surface-gaussian_filter(surface,2.5)))
 relief*=16
 print('DEM range',surface.min(),surface.max(),'hillshade SD',np.std(relief),flush=True)
 rng=np.random.default_rng(858)
 noise=rng.normal(0,1.4,(h,w)).astype('float32')
 # Subdued background so that the satellite and measurements retain their own scales.
 landColor=np.array([[7,18,32],[18,35,51],[15,35,49],[32,47,66],[31,46,62]],dtype='float32')
 colors=landColor[land]
 for k,a in enumerate([.67,1,1.15]):
  v=np.where(land>0,relief+noise+surface*.012,9*np.exp(-depth*.10)+noise*.13)
  colors[:,:,k]+=a*v
 # Feather only the margin of the surrounding basemap, beyond the survey boundary.
 x,y=np.arange(w),np.arange(h)
 t=np.minimum(np.minimum(x,w-1-x)[None,:],np.minimum(y,h-1-y)[:,None])
 t=np.clip(t.astype('float32')/(min(w,h)*.079),0,1)
 t=t*t*(3-2*t)
 water=landColor[0]
 rgb=np.uint8(np.clip(water+(colors-water)*t[:,:,None],0,255))
 Image.fromarray(rgb).resize((1024,1024)).save(src/'relief-preview.png')
 raster=data_image(rgb)
 write(out/'relief.json',dict(corners=corners,image=raster,w=w,h=h))
 print('relief chars',len(raster),flush=True)
 write(out/'relief-sources.json',dict(urls=[cop(i) for i,n,md in sources],sourceMD5=[md for i,n,md in sources],cover=url('base'),release=release,shade=bool(surface.max()),coverage=corners))
if __name__=='__main__':compose()

