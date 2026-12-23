# Shenzhen data and model

The prepared data under `../app/atlas` are enough to build the site, including a network-independent standalone version. This folder contains the optional data builders. They do not read account data.

## Check the packaged data

With Node 24, run these commands from this folder. They use local inputs and write JSON reports here.

```sh
node validate.mjs
node streets-test.mjs --all
```

The first check reconciles the geography, two satellite time scales, attribution, dates, population, mobile survey and site selection rule. The second computes an eye-level model from the road and roof tiles for each regional starting point and all original survey cells. It compares the WorldPop lookup along the path, samples the camera track for building intersections and checks that each selected start is in the intended area. These geometry checks are independent of the renderer. They cannot verify road conditions on the ground.

## How to interpret the layers

* The city opens on the latest accepted NOAA-20 VIIRS corrected, gap-filled DNB frame. Daily brightness is an interval from the NASA GIBS display palette. The last band is open at the top, beginning at 38.2 nW/cm²/sr. Corrected and gap-filled pixels can include older information. The true-color reflectance imagery is a separate daytime product that can be obscured by clouds. See [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) and [Black Marble](https://viirsland.gsfc.nasa.gov/Products/NASA/BlackMarble.html).
* Regional percentages count valid pixel centers at or above 20 nW/cm²/sr. This is a comparison threshold. The 2025 Earth Observation Group VNL v2.2 annual grid supplies an independent numeric baseline. All display interpolation is separate from statistics.
* Boundaries cover Shenzhen's nine districts and Dapeng New District, with 74 subdistricts. Intersections of the Overture land and administrative layers approximate the shoreline. The map omits water outside the shore. City totals use the regional mask, including a small number of coastal pixels outside any subdistrict. See [Overture attribution](https://docs.overturemaps.org/attribution/) and [OpenStreetMap](https://www.openstreetmap.org/copyright). Geometry is supplied under ODbL 1.0. MapLibre GL JS reads the local vector tiles. The portable pack contains base64 gzip MVT by z/x/y. The guide exports the road and building database and source provenance.
* The map uses [WorldPop and CIESIN 2020](https://doi.org/10.5258/SOTON/WP00645) via Esri under CC BY 4.0. Each cell holds estimated residents. Missing data use a sentinel of 65535. The stored city values are in tenths of one person. The surface provides context for planning and cannot count people directly exposed to light.
* Roof model priority is a mapped height, a floor count times 3.15 m, the median positive value inside the exterior footprint from Wanben Wu's [CNBH 2020 model](https://doi.org/10.5281/zenodo.7064268) or 9 m as an illustrative fallback. Very small buildings can use one central sample. Qian Shi et al. building outlines, [2023](https://doi.org/10.5281/zenodo.8174931), and the CNBH raster are CC BY 4.0. Tile-edge features are sometimes repeated. Do not use the number of tile records as a building count. Terrain uses Copernicus WorldDEM-30 and ESA WorldCover via Overture. See the in-app credits for details.
* The city street viewer projects the selected location onto nearby, connected local road segments and clips movements that enter a building footprint at eye level. It can represent major roads. It is unsuitable as walking or driving guidance. The geometry is flattened and has no bridge or tunnel level model. Facades, lights, trees and widths are illustrative. The inset shows the camera, route and nearby field samples. Field labels require an eligible survey cell within 25 m of the viewer. A separate Futian scene follows the actual surveyed positions.
* The planner averages valid bright shares across up to seven daily frames, weights brightness at 40%, population percentile at 30%, and the unvisited share of satellite cells at 30%. It uses the active survey. Repeated visits in the same satellite pixel count once. The highest score per district is shown. The numerical validation models and the nearby field recommendations are separate.

## Rebuild geospatial inputs

Optional, with a network connection, curl, Python 3.12 and at least 1.5 GB to spare for local caches. These instructions apply to the pinned release and the included annual and Futian inputs. New NASA scenes will have new values. Overture archives require HTTP range support and availability of the selected release. Do this in a copy to preserve the distributed snapshot.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python fetch_overture.py divisions 12
python fetch_overture.py base 11
python - <<'PY'
from fetch_overture import fetch
import mercantile
nw=mercantile.ul(833,442,10)
se=mercantile.ul(841,450,10)
fetch('base',10,[nw.lng+.0001,se.lat+.0001,se.lng-.0001,nw.lat-.0001])
PY
python fetch_overture.py buildings 14
python fetch_overture.py transportation 14
python coast.py
python regions.py
python terrain_fetch.py
python relief.py
python height.py
python vectors.py
python centers.py
python context.py
python population.py
python satellite.py
python dayframes.py
python prepare.py
python street_heights.py
python ../prepare.py
node validate.mjs
node streets-test.mjs --all
```

The satellite download checks the product and actual observation date returned in NASA's response headers. Both halves of each scene must match. The daytime suggestion uses visible brightness to identify a clearer recent candidate. This heuristic does not measure meteorological cloud fraction. In the browser, refresh retrieves public images directly, without sending observations, account cookies or positions to the satellite service. The city tiles and field survey remain local.

The included decoder is bundled from Mapbox Vector Tile, Point Geometry and Pbf. Their licenses are in `../app/cartography/Vector-LICENSE.txt`. Run `python decoder.py` only to regenerate this reader using esbuild on PATH. MapLibre is bundled separately.

The browser validation scripts in this folder expect Playwright Core and a local installation of Google Chrome on macOS. Set QA_PORT to the preview server's port. For example, run `QA_PORT=5197 node suite.mjs`, `node suite.mjs file phone` and `QA_PORT=5197 node eye.mjs full`. The file tests use the standalone built at ../app/dist/Star Gaze.html and explicitly disable network access.
