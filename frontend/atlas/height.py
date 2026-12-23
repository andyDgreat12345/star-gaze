"""Clip 10 m model height tiles. Fetch only the visible UTM tile ranges."""
import json,struct,subprocess,time,hashlib,re,math,os
from concurrent.futures import ThreadPoolExecutor,as_completed
from pathlib import Path
from regions import src,out,write
import numpy as np,rasterio,mercantile
from rasterio.warp import transform_bounds,reproject,Resampling
from rasterio.transform import from_bounds
from rasterio.windows import Window
from rasterio.io import MemoryFile
cache=src/'heights'
cache.mkdir(exist_ok=True)
if not (src/'cnbh.json').exists():
 subprocess.run(['curl','-fsSL','--max-time','45','https://zenodo.org/api/records/7064268','-o',str(src/'cnbh.json')],check=True)
record=json.loads((src/'cnbh.json').read_text())
sources=[next(f for f in record['files'] if f['key']==f'CNBH10m_X{i}Y23.tif') for i in (113,115)]
def obtain(rec,start,end):
 p=cache/(rec['key']+'-'+str(start)+'-'+str(end))
 if p.exists() and p.stat().st_size==end-start+1:return p
 if end-start>730000:
  chunks=[obtain(rec,a,min(end,a+729999)) for a in range(start,end+1,730000)]
  p.write_bytes(b''.join(q.read_bytes() for q in chunks))
  return p
 for n in range(4):
  ret=subprocess.run(['curl','-fsSL','--max-time','180','--range',f'{start}-{end}','-D',str(p)+'.headers',rec['links']['self']],capture_output=True)
  if ret.returncode==0 and len(ret.stdout)==end-start+1 and f'bytes {start}-{end}/' in Path(str(p)+'.headers').read_text():
   p.write_bytes(ret.stdout);return p
  time.sleep(2*(n+1))
 raise RuntimeError((rec['key'],start,end,ret.stderr[:100]))
def layout(rec):
 header=obtain(rec,0,65535)
 b=header.read_bytes()
 tags=dict()
 for i in range(struct.unpack_from('<H',b,8)[0]):
  k,t,n,at=struct.unpack_from('<HHII',b,10+i*12)
  if k not in [324,325]:continue
  assert t==4 and n>1
  tags[k]=np.frombuffer(b,dtype='<u4',count=n,offset=at)
 with rasterio.open(header) as ds:
  bounds=transform_bounds('EPSG:4326',ds.crs,113.715,22.37,114.665,22.895)
  i,j=ds.index(bounds[0],bounds[3]);i2,j2=ds.index(bounds[2],bounds[1])
  t=256;assert ds.block_shapes[0]==(t,t)
  i,j=max(0,i//t),max(0,j//t)
  i2,j2=min(math.ceil(ds.height/t),(i2//t)+1),min(math.ceil(ds.width/t),(j2//t)+1)
  win=Window(j*t,i*t,min(ds.width,j2*t)-j*t,min(ds.height,i2*t)-i*t)
  count=math.ceil(ds.width/t)
  spans=[]
  for row in range(i,i2):
   a=row*count+j;z=row*count+j2
   offsets=tags[324][a:z];lengths=tags[325][a:z]
   start=int(offsets.min());end=int(np.max(offsets+lengths))-1
   assert sum(map(int,lengths))==end-start+1
   spans.append((start,end))
  return header,spans,win
def main():
 items=[(rec,*layout(rec)) for rec in sources]
 tasks=[(rec,start,end) for rec,head,spans,win in items for start,end in spans]
 print('Download',len(tasks),'rows',sum(b-a+1 for _,a,b in tasks),'bytes',flush=True)
 with ThreadPoolExecutor(max_workers=7) as pool:
  jobs=[pool.submit(obtain,*t) for t in tasks]
  for i,f in enumerate(as_completed(jobs),1):
   f.result()
   if i%5==0:print('OK',i,flush=True)
 # 256 samples for each z14 tile near Shenzhen, about 8.8 m on the ground.
 x0,y0=mercantile.tile(113.72,22.89,14)[:2];x1,y1=mercantile.tile(114.655,22.38,14)[:2]
 n=256;w=(x1-x0+1)*n;h=(y1-y0+1)*n
 tr=from_bounds(*mercantile.xy(*mercantile.ul(x0,y1+1,14)),*mercantile.xy(*mercantile.ul(x1+1,y0,14)),w,h)
 dest=np.zeros((h,w),dtype=np.float32)
 for rec,header,spans,win in items:
  path=cache/rec['key']
  with path.open('wb') as f:
   f.truncate(rec['size']);f.seek(0);f.write(header.read_bytes())
   for start,end in spans:
    f.seek(start);f.write(obtain(rec,start,end).read_bytes())
  with rasterio.open(path) as ds:
   data=ds.read(1,window=win)
   print('CNBH',rec['key'],data.shape,np.nanmin(data),np.nanmax(data),np.nanpercentile(data[data>0],[1,25,50,75,95,99,99.9]),flush=True)
   data[~np.isfinite(data)|(data<=0)|(data>700)]=0
   reproject(source=data,destination=dest,dst_crs='EPSG:3857',dst_transform=tr,src_crs=ds.crs,src_transform=ds.window_transform(win),resampling=Resampling.nearest,src_nodata=0,dst_nodata=0,init_dest_nodata=False)
 v=np.rint(dest).astype('<u2')
 print('grid',x0,y0,h,w,'max',v.max(),'nz',np.count_nonzero(v),flush=True)
 np.save(src/'cnbh.npy',v)
 write(out/'height-source.json',dict(x=x0,y=y0,n=n,sources=sources,credit='Wanben Wu, A first Chinese building height at 10 m resolution (CNBH-10 m), CC BY 4.0, https://doi.org/10.5281/zenodo.7064268',hash=hashlib.sha256(v).hexdigest(),source='10 m model grid at roof sample positions, rounded to whole meters. Used only if map heights and floor counts are absent.'))
if __name__=='__main__':main()
