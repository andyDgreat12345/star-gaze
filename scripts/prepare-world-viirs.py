"""Aggregate the mirror's EOG area and radiance-times-area bands into a 0.5° world overview."""
import gzip
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
import rasterio
from affine import Affine

root=Path(__file__).resolve().parents[1]
cache=Path(sys.argv[1])
cache.mkdir(exist_ok=True,parents=True)
out=root/'data'/'vnl'
out.mkdir(exist_ok=True)
years=list(range(2012,2026))
def create(year):
    release='v21' if year<2022 else 'v22'
    url=f'https://data-geo.baobabtech.app/vnl/{release}/pyramid/{year}/10km.tif'
    src=cache/f'{year}.tif'
    if not src.exists():
        part=cache/f'{year}.tmp'
        with urllib.request.urlopen(url,timeout=120) as response, part.open('wb') as dest:
            while chunk:=response.read(1024*1024):
                dest.write(chunk)
            assert part.stat().st_size==int(response.headers['Content-Length'])
        os.replace(part,src)
    with rasterio.open(src) as d:
        assert d.descriptions[0].startswith('sum of v*a') and d.descriptions[1].startswith('sum of a, valued')
        assert d.crs.to_epsg()==4326 and d.count==6 and abs(d.res[0]-1/12)<1e-6
        # Sum numerators and valid pixel areas before division. Zero radiance is valid.
        # Pad the last partially populated block instead of dropping the source edge.
        nr,nc=d.shape
        h,w=(nr+5)//6,(nc+5)//6
        def total(band):
            data=d.read(band,masked=True).filled(0)
            padded=np.pad(data,((0,h*6-nr),(0,w*6-nc)))
            return padded.reshape(h,6,w,6).sum(axis=(1,3))
        numerator,areas=total(1),total(2)
        values=np.full((h,w),-9999,dtype='<f4')
        np.divide(numerator,areas,out=values,where=areas>0)
        affine=d.transform*Affine.scale(6,6)
    with gzip.GzipFile(str(out/f'world-{year}.f32.gz'),'wb',mtime=0) as dest:dest.write(values.data)
    print(year,values.shape,float(values.max()),flush=True)
    return year,values,affine,url
with ThreadPoolExecutor(max_workers=3) as pool:
    result=list(pool.map(create,years))
_,first,t,_=result[0]
h,w=first.shape
geometry=dict(coverage_north=75.,coverage_south=-65.,west=t.c,north=t.f,east=t.c+t.a*w,south=t.f+t.e*h,step=t.a,width=w,height=h,nodata=-9999)
(out/'world-grid.json').write_text(json.dumps(geometry,indent=2)+'\n')
with rasterio.open(root/'public/lighting/world-viirs-2012-2025.tif','w',driver='GTiff',width=w,height=h,count=14,crs='EPSG:4326',
                   transform=t,dtype='float32',nodata=-9999,compress='deflate',predictor=3,tiled=True) as dest:
    for band,(year,arr,affine,url) in enumerate(result,1):
        assert affine.almost_equals(t) and arr.shape==(h,w)
        dest.write(arr,band)
        dest.set_band_description(band,f'{year} area-weighted masked radiance · nW/cm²/sr')
        dest.update_tags(band,YEAR=year,MIRROR=url)
    dest.update_tags(SOURCE='https://eogdata.mines.edu/products/vnl/',LICENSE='CC BY 4.0',
                     NOTICE='Source: EOG, Colorado School of Mines',CHANGES='Area-weighted aggregation from Baobab 20-by-20 sums; 2012 starts in April.')
