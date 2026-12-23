from pathlib import Path
from concurrent.futures import ThreadPoolExecutor,as_completed
import xml.etree.ElementTree as et
import re,subprocess,hashlib
base=Path(__file__).resolve().parent
dest=base/'src';dest.mkdir(exist_ok=True);dd=dest/'dem';dd.mkdir(exist_ok=True)
def src(i):
 n=f'Copernicus_DSM_COG_10_N22_00_E{i}_00_DEM'
 return 'https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/'+n+'/'+n+'.tif'
sources=[(113,36641041,'3be116df63270073e418b98de7555d21'),(114,25030462,'d5f15f41941d3cb909551ddd5e6bdec4')]
if __name__=='__main__':
 def get(i,start,length):
  p=dd/f'{i}-{start}'
  if not p.is_file() or p.stat().st_size!=length:
   for t in range(3):
    res=subprocess.run(['curl','--range',f'{start}-{start+length-1}','-fsSL','--max-time',str(30+t*25),src(i)],capture_output=True)
    if not res.returncode and len(res.stdout)==length:
     p.write_bytes(res.stdout);break
   else:raise ValueError((i,start,length,len(res.stdout),res.stderr[:90]))
  return p
 stride=524288
 with ThreadPoolExecutor(max_workers=9) as ex:
  tasks=[ex.submit(get,i,a,min(stride,n-a)) for i,n,_ in sources for a in range(0,n,stride)]
  print('fetching',len(tasks),flush=True)
  for j,t in enumerate(as_completed(tasks)):
   try:t.result()
   except Exception as e:print(e,flush=True)
   if (j+1)%10==0:print(j+1,'loaded',flush=True)
 for i,n,md in sources:
  data=b''.join((dd/f'{i}-{a}').read_bytes() for a in range(0,n,stride))
  assert len(data)==n and hashlib.md5(data).hexdigest()==md
  (dest/f'cop{i}.tif').write_bytes(data)
  print('verified',i,n,md)

