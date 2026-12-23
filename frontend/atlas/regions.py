"""Resolve clipped Overture administrative tiles on their shared XYZ grid."""
import math, json, os
from pathlib import Path
import shapely, mercantile, numpy as np
from shapely.geometry import shape, mapping, box, Point, Polygon, MultiPolygon
from shapely.ops import transform
from collections import defaultdict, Counter
from fetch_overture import src, base, unpack, release, url
out=base/'built';out.mkdir(exist_ok=True)
def write(p,record):
 p.write_text(json.dumps(record,ensure_ascii=False,allow_nan=False,separators=(',',':')))
def tiles(layer,z):
 for p in sorted((src/layer/str(z)).glob('*.pbf')):
  x,y=map(int,p.stem.split('-'))
  yield mercantile.Tile(x,y,z),unpack(p)
def cvt(pts):
 a=pts.copy()
 a[:,0]=pts[:,0]*360-180
 a[:,1]=np.arctan(np.sinh(np.pi*(1-2*pts[:,1])))*180/np.pi
 return a
def wgs(tile,side,g):
 return shapely.transform(g,lambda p:cvt((p/side+np.array([tile.x,tile.y]))/(2**tile.z)))
def polygons(g):
 if g.is_empty:return
 if g.geom_type=='Polygon':yield g
 if hasattr(g,'geoms'):
  for a in g.geoms:yield from polygons(a)
def clean(g):
 if not g.is_valid:g=shapely.make_valid(g)
 return g
def as_poly(g,minArea=1e-9):
 return shapely.union_all([p for p in polygons(clean(g)) if p.area>=minArea])
def centroid(g):
 p=shapely.point_on_surface(max(polygons(g),key=lambda a:a.area))
 return [round(p.x,5),round(p.y,5)]
def simple(g,eps=0.000025):
 return mapping(shapely.set_precision(shapely.simplify(g,eps),0.000001))
names={'宝安区':"Bao’an",'南山区':'Nanshan','福田区':'Futian','罗湖区':'Luohu','盐田区':'Yantian','龙岗区':'Longgang','龙华区':'Longhua','光明区':'Guangming','坪山区':'Pingshan','大鹏新区':'Dapeng'}
order=['光明区','宝安区','龙华区','南山区','福田区','罗湖区','龙岗区','盐田区','坪山区','大鹏新区']
def extract(z=12):
 pieces=defaultdict(list); labels=defaultdict(set);source_ids=set()
 for tile,data in tiles('divisions',z):
  ar=data.get('division_area',{})
  for f in ar.get('features',[]):
   p=f['properties'];n=p.get('@name','')
   if not (n in names or n=='深圳市' or n.endswith('街道')) or p.get('country')!='CN':continue
   g=shape(f['geometry'])
   if not p.get('is_land'):continue
   labels[n].add((p.get('subtype'),p.get('class')))
   grid=ar['extent']
   g=as_poly(g,0.01).intersection(box(0,0,grid,grid))
   if g.is_empty:continue
   pieces[n].append(wgs(tile,grid,g))
   for item in json.loads(p.get('sources','[]')):
    if 'property' not in item or item['property'] in ['','/geometry']:source_ids.add((n,item.get('record_id'),item.get('dataset')))
 comb={k:as_poly(shapely.union_all(v,grid_size=1e-7),1e-8) for k,v in pieces.items()}
 write(out/'boundaries-data.json',{k:mapping(g) for k,g in comb.items() if k in names or k=='深圳市'})
 for n in list(names)+['深圳市']:
  g=comb.get(n)
  if g is None: print('missing',n);continue
  print(n,labels[n],tuple(round(v,4) for v in g.bounds),round(g.area*11400,2),centroid(g),len(list(polygons(g))))
 whole=shape(json.loads((out/'coast.json').read_text()))
 for n in names:
  for m in names:
   if n>m and n in comb and m in comb and comb[n].intersection(comb[m]).area*11400>.01:print('intersect',n,m,comb[n].intersection(comb[m]).area*11400)
 print('pieces',len(pieces),'city',whole.area*11400,sorted({t[2] for t in source_ids if t[2]}))
 if '大鹏新区' in comb:comb['龙岗区']=as_poly(comb['龙岗区'].difference(comb['大鹏新区']))
 for n in names:comb[n]=as_poly(clean(comb[n]).intersection(whole),1e-8)
 union=shapely.union_all([comb[n] for n in names])
 print('combined',union.area*11400,'diff',union.symmetric_difference(whole).area*11400)
 subs=[(n,g) for n,g in comb.items() if n.endswith('街道') and union.contains(g.representative_point())]
 print(len(subs),'subdistricts',sorted([n for n,g in subs]))
 roman='Dongxiao Donghu Dongmen Guangming Gongming Fenghuang Huafu Huaqiangbei Nanyuan Nantou Nanshan Nanhu Nanwan Nan’ao Jihua Yuanshan Yuanling Bantian Kengzi Pingdi Pingshan Dalang Dapeng Baolong Buji Pinghu Zhaoshang Xin’an Xinqiao Xinhu Songgang Guiyuan Taoyuan Meilin Meisha Henggang Minzhi Shajing Shatou Shatoujiao Shahe Haishan Qingshuihe Yanluo Yutang Yantian Shijing Shiyan Biling Fubao Fucheng Fuyong Fuhai Futian Sungang Yuehai Cuizhu Hangcheng Liantang Lianhua Kuichong Shekou Xili Xixiang Guanhu Guanlan Xiangmihu Maluan Matian Huangbei Longhua Longcheng Longgang Longtian'.split()
 assert len(roman)==len(subs)==74
 boundaries=sorted([(n,as_poly(g.intersection(union),1e-8)) for n,g in subs],key=lambda a:a[0])
 print('subdistrict gap',union.difference(shapely.union_all([g for n,g in boundaries])).area*11400)
 print('subdistrict overlap',(sum(g.area for n,g in boundaries)-shapely.union_all([g for n,g in boundaries]).area)*11400)
 write(out/'regional.json',{'type':'FeatureCollection','features':[{'type':'Feature','id':i+1,'properties':{'id':i+1,'zh':n,'en':names[n],'pin':centroid(comb[n])},'geometry':simple(comb[n])} for i,n in enumerate(order)]})
 write(out/'subdistricts.json',{'type':'FeatureCollection','features':[{'type':'Feature','id':i+1,'properties':{'name':n,'en':roman[i],'pin':centroid(g),'parent':order.index(max(names,key=lambda k:comb[k].intersection(g).area))+1},'geometry':simple(g,0.00005)} for i,(n,g) in enumerate(boundaries)]})
 write(out/'division-credit.json',{'release':release,'url':url('divisions'),'features':sorted([v for v in source_ids if v[0] in names])})
if __name__=='__main__':extract()

