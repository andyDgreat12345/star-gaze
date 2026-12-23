"""Read Shenzhen windows of EOG VNL from Baobab's public COG mirror, leaving native pixels intact."""
import gzip
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from rasterio.windows import from_bounds, transform

root = Path(__file__).resolve().parents[1]
public = root / 'public' / 'lighting'
out = root / 'data' / 'vnl'
out.mkdir(exist_ok=True)
years = list(range(2012, 2026))
notice = 'Source: EOG, Colorado School of Mines. VIIRS Nighttime Lights V2.1 and V2.2, Earth Observation Group, Payne Institute for Public Policy.'
def fetch(year):
    release = 'v21' if year<=2021 else 'v22'
    url = f'https://data-geo.baobabtech.app/vnl/{release}/{year}/average_masked.tif'
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_TIMEOUT='45', GDAL_HTTP_MAX_RETRY='2'):
        with rasterio.open('/vsicurl/'+url) as src:
            assert src.crs.to_epsg()==4326 and abs(src.res[0]-1/240)<1e-7
            window=from_bounds(113.7,22.4,114.7,22.95,src.transform).round_offsets().round_lengths()
            pixels=src.read(1,window=window,masked=True)
            a=np.ascontiguousarray(np.ma.masked_invalid(pixels).filled(-9999), dtype='<f4')
            t=transform(window,src.transform)
    with gzip.GzipFile(str(out/f'{year}.f32.gz'),'wb',mtime=0) as f:
        f.write(a.data)
    print(year,a.shape,float(a.max()),flush=True)
    return year,url,a,t
with ThreadPoolExecutor(max_workers=3) as pool:
    result=list(pool.map(fetch,years))
first=result[0]
shape=first[2].shape
t=first[3]
descriptor=dict(west=t.c,north=t.f,east=t.c+t.a*shape[1],south=t.f+t.e*shape[0],
                step=t.a,width=shape[1],height=shape[0],nodata=-9999)
with rasterio.open(public/'shenzhen-viirs-2012-2025.tif','w',driver='GTiff',width=shape[1],height=shape[0],
                   count=len(years),crs='EPSG:4326',transform=t,dtype='float32',nodata=-9999,compress='deflate',predictor=3) as dst:
    for band,(year,url,array,affine) in enumerate(result,1):
        assert array.shape==shape and affine.almost_equals(t,precision=1e-7)
        dst.write(array,band)
        dst.set_band_description(band,f'{year} · average masked radiance (nW/cm²/sr)')
        dst.update_tags(band,YEAR=year,MIRROR=url,VERSION='2.1' if year<=2021 else '2.2')
    dst.update_tags(SOURCE='https://eogdata.mines.edu/products/vnl/',NOTICE=notice,LICENSE='CC BY 4.0',
                    CHANGES='Native-grid geographic subset. 2012 starts in April.')
(out/'grid.json').write_text(json.dumps(descriptor,indent=2)+'\n')
