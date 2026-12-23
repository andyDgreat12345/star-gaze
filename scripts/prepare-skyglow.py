"""Build the portable float grids and GIS downloads from the GFZ World Atlas GeoTIFF.

Usage: python prepare-skyglow.py World_Atlas_2015.tif
Offline build dependencies: numpy, rasterio. The running Mac app requires only Node.
"""
import gzip
import json
import math
import sys
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.windows import Window, from_bounds, transform

root = Path(__file__).resolve().parents[1]
public = root / 'public' / 'lighting'
runtime = root / 'data' / 'skyglow'
runtime.mkdir(parents=True, exist_ok=True)
metadata = json.loads((public / 'atlas.json').read_text())
index = {}
nodata = -9999.0

def export(src, key, bounds, pixel):
    # Snap to original pixel edges. The published GeoTIFF has a fractional latitude origin.
    w = from_bounds(*bounds, transform=src.transform)
    col,row = max(0,round(w.col_off)), max(0,round(w.row_off))
    factor = round(pixel / src.res[0])
    cols = min(round(w.width/factor), (src.width-col)//factor)
    rows = min(round(w.height/factor), (src.height-row)//factor)
    window = Window(col,row,cols*factor,rows*factor)
    native = transform(window, src.transform)
    west,north,pixel = native.c,native.f,native.a*factor
    south,east = north-rows*pixel,west+cols*pixel
    shape = rows,cols
    values = src.read(1, window=window, out_shape=shape, masked=True, resampling=Resampling.average)
    if np.any(values.compressed() < 0):
        raise ValueError('Undeclared negative luminance in the source')
    values = np.ma.masked_invalid(values) * (2 * math.pi)
    array = np.ascontiguousarray(values.filled(nodata), dtype='<f4')
    with gzip.GzipFile(str(runtime / (key+'.f32.gz')), 'wb', compresslevel=6, mtime=0) as writer:
        writer.write(array.data)
    with rasterio.open(public / (key+'-skyglow.tif'), 'w', driver='GTiff', width=shape[1],
                       height=shape[0], count=1, crs='EPSG:4326', dtype='float32', nodata=nodata,
                       transform=from_origin(west,north,pixel,pixel), compress='deflate', predictor=3,
                       tiled=True) as out:
        out.write(array, 1)
        out.set_band_description(1, 'Modeled artificial skyglow illuminance (millilux)')
        out.update_tags(UNITS='millilux',SOURCE=metadata['dataset_doi'],METHOD=metadata['method_paper'],
                        EPOCH=metadata['source_epoch'],LICENSE=metadata['license'],ATTRIBUTION=metadata['input'])
    index[key] = dict(west=west,north=north,east=east,south=south,step=pixel,
                      width=shape[1],height=shape[0],nodata=nodata)

with rasterio.open(sys.argv[1]) as src:
    assert src.crs.to_epsg() == 4326 and abs(src.res[0] - 1/120)<1e-8
    export(src,'world',(-180,-60,180,80),0.1)
    export(src,'shenzhen',(112.0,21.0,116.0,24.0),1/120)
(runtime / 'grids.json').write_text(json.dumps(index,indent=2)+'\n')
print(json.dumps(index))
