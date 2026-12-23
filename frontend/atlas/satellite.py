"""Package dated NASA GIBS imagery and a separate numeric EOG baseline."""
import pathlib,json,gzip,base64,datetime,hashlib,subprocess,re,io
from concurrent.futures import ThreadPoolExecutor
import xml.etree.ElementTree as ET
import numpy as np
from PIL import Image
from regions import src,out,base,write
def encoded(a):return base64.b64encode(a).decode()
stem='https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/'
night='VIIRS_NOAA20_GapFilled_BRDF_Corrected_DayNightBand_Radiance'
day='VIIRS_NOAA20_CorrectedReflectance_TrueColor'
lutURL='https://gibs.earthdata.nasa.gov/colormaps/v1.3/VIIRS_DayNightBand_At_Sensor_Radiance.xml'
def url(light,d,r):
 return stem+(day if light else night)+'/default/'+d+('/250m/8/'+str(r+59)+'/261.jpg' if light else '/500m/7/'+str(r+29)+'/130.png')
def fetch(light,d,r):
 u=url(light,d,r)
 fp=src/('day' if light else 'night')/(d+'-'+str(r));fp.parent.mkdir(exist_ok=True)
 header=fp.with_suffix('.headers')
 if not fp.is_file() or d=='default':
  result=subprocess.run(['curl','-fsSL','--retry','2','--max-time','30','-D',str(header),u],capture_output=True)
  if result.returncode:raise ValueError((u,result.stderr[:130]))
  fp.write_bytes(result.stdout)
 h=header.read_text()
 actual=re.search(r'(?im)^layer-time-actual:\s*([\d-]+)',h)[1]
 layer=re.search(r'(?im)^layer-identifier-actual:\s*(\S+)',h)[1]
 if d!='default':assert actual==d,(u,actual)
 assert layer.startswith(day if light else night),(u,layer)
 im=Image.open(fp);assert im.size==(512,512)
 data=fp.read_bytes()
 return np.asarray(im.convert('RGBA')),dict(date=actual,layer=layer,url=url(light,actual,r),sha256=hashlib.sha256(data).hexdigest(),retrieved=header.stat().st_mtime)
def pair(light,d):
 top,bottom=pool.map(lambda i:fetch(light,d,i),[0,1])
 assert top[1]['date']==bottom[1]['date'] and top[1]['layer']==bottom[1]['layer']
 a=np.vstack([top[0],bottom[0]])
 dst=[top[1],bottom[1]]
 if light:
  crop=a[284:588]
  assert np.mean(np.max(crop[:,:,:3],axis=2)>7)>.84
  stream=io.BytesIO()
  Image.fromarray(crop[:,:,:3]).save(stream,'WEBP',quality=94)
  data='data:image/webp;base64,'+encoded(stream.getvalue())
  preview=Image.fromarray(crop)
 else:
  crop=a[398:550,256:]
  valid=(crop[:,:,3]>0)
  assert valid.mean()>.75
  assert (crop[valid,0]==crop[valid,1]).all() and (crop[valid,0]==crop[valid,2]).all()
  g=crop[:,:,0]
  assert not set(np.unique(g[valid]))-set(lut)
  data=encoded(np.where(valid,g,0).astype('uint8').tobytes())
  preview=Image.fromarray(crop)
 print(top[1]['date'],top[1]['layer'],len(data),flush=True)
 preview.save(src/(('daylight' if light else 'night')+'-check.png'))
 return {'date':top[1]['date'],'data':data,'layer':top[1]['layer']},dst
if __name__=='__main__':
 if not (src/'color.xml').is_file():
  content=subprocess.check_output(['curl','-fsSL','--retry','2','--max-time','35',lutURL])
  ET.fromstring(content)
  (src/'color.xml').write_bytes(content)
 entries=[e.attrib for e in ET.parse(src/'color.xml').findall('.//ColorMapEntry') if e.get('transparent')=='false']
 lut={int(e['rgb'].split(',')[0]):float(e['value'].split(',')[0][1:]) for e in entries}
 assert len(lut)==180 and lut[255]==38.2
 with ThreadPoolExecutor(max_workers=4) as pool:
  latest,primary=pair(False,'default')
  daytime,daymeta=pair(True,'default')
  recent=[latest];sourced=primary+daymeta
  for i in (1,2,3,4,5,6):
   d=datetime.date.fromisoformat(latest['date'])-datetime.timedelta(days=i)
   try:
    a,b=pair(False,d.isoformat());recent.append(a);sourced.extend(b)
   except Exception as e:print('Skip',d,e)
 vnl=base.parent/'integration/code/data/vnl'
 if not vnl.exists():vnl=base.parent.parent/'data/vnl'
 meta=json.loads((vnl/'grid.json').read_text())
 raw=gzip.decompress((vnl/'2025.f32.gz').read_bytes())
 a=np.frombuffer(raw,dtype='<f4').reshape((meta['height'],meta['width']))
 annual=dict(**meta,year=2025,data=encoded(raw),url='https://data-geo.baobabtech.app/vnl/v22/2025/average_masked.tif')
 write(out/'satellite.json',dict(day=daytime,recent=recent,annual=annual,lut=lut,palette=lutURL,nightLayer=night,dayLayer=day,stem=stem,x0=113.625,y0=24.75-398*2.25/512,step=2.25/512,width=256,height=152))
 write(out/'satellite-sources.json',dict(assets=sourced,palette=lutURL,paletteHash=hashlib.sha256((src/'color.xml').read_bytes()).hexdigest(),eog=annual['url'],observedMaxFloat=float(a.max()),numericBaselineSHA256=hashlib.sha256(raw).hexdigest()))

