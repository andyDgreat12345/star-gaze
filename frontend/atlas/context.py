"""Small-scale city texture. This is cartography only, never a sensor reading."""
from vectors import split,load,pb,tags,value
from regions import out,write,base,src
from PIL import Image,ImageDraw
import io,json,base64,gzip,mercantile,numpy as np,os
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from rasterio.warp import reproject,Resampling
from rasterio import open as ds
from shapely.geometry import shape,mapping
from shapely.ops import transform
from scipy.ndimage import gaussian_filter
N=160
def main():
 tiles=json.loads((out/'tiles.json').read_text())
 keys=[(int(k.split('/')[1]),int(k.split('/')[2]),v) for k,v in tiles.items() if k.startswith('14/')]
 x0=min(k[0] for k in keys);y0=min(k[1] for k in keys)
 x1=max(k[0] for k in keys)+1;y1=max(k[1] for k in keys)+1
 nw=mercantile.ul(x0,y0,14);se=mercantile.ul(x1,y1,14)
 left,top=mercantile.xy(*nw);right,bottom=mercantile.xy(*se)
 w,h=(x1-x0)*N,(y1-y0)*N
 trans=from_bounds(left,bottom,right,top,w,h)
 corners=[[nw.lng,nw.lat],[se.lng,nw.lat],[se.lng,se.lat],[nw.lng,se.lat]]
 print(w,h,corners,flush=True)
 layer=Image.new('L',(w,h),0)
 draw=ImageDraw.Draw(layer)
 for x,y,data in keys:
  tile=pb.tile();tile.ParseFromString(gzip.decompress(base64.b64decode(data)))
  for l in tile.layers:
   vals=[value(v) for v in l.values]
   for f in l.features:
    p=tags(f,l.keys,vals)
    for ring in split(f.geometry):
     path=[(round(N*(x-x0+a/l.extent)),round(N*(y-y0+b/l.extent))) for a,b in ring]
     if l.name=='buildings' and len(path)>2:
      draw.polygon(path,fill=195 if p['h']<=13 else 240)
     elif l.name=='roads' and p['g']<=5:
      draw.line(path,fill=80 if p['g']<=3 else 63,width=2 if p['g']<2 else 1)
 surface=np.zeros((h,w),dtype='float32')
 for i in (113,114):
  with ds(src/f'cop{i}.tif') as tif:
   reproject(source=tif.read(1),destination=surface,dst_crs='EPSG:3857',src_crs=tif.crs,src_transform=tif.transform,dst_transform=trans,resampling=Resampling.bilinear,init_dest_nodata=False)
 y,x=np.gradient(gaussian_filter(surface,.8))
 shade=np.clip((.8*x+.74*y)/(4+np.sqrt(x*x+y*y)),-1,1)
 field=np.array(layer).astype('float32')
 field=np.where(field>0,field,np.where(surface>12,128,89))
 color=np.clip(.88*field+97*shade,0,255)
 mask=rasterize([(mapping(transform(lambda a,b:mercantile.xy(a,b),shape(f['geometry']))),255) for f in json.loads((out/'regional.json').read_text())['features']],out_shape=(h,w),transform=trans,fill=0,dtype='uint8')
 q=Image.fromarray(color.astype('uint8')).convert('RGB')
 q.putalpha(Image.fromarray(mask))
 q=q.resize((w//2,h//2),Image.Resampling.LANCZOS)
 buf=io.BytesIO();q.save(buf,'WEBP',quality=85,method=6)
 print(len(buf.getvalue()),flush=True)
 write(base.parent/'app/atlas/context.json',dict(image='data:image/webp;base64,'+base64.b64encode(buf.getvalue()).decode(),corners=corners))
if __name__=='__main__':main()

