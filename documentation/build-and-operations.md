# Star Gaze · Shenzhen

Open the desktop package for the local site. The standalone HTML includes the field analyzer, city map, 3D buildings, population lookup and modeled streets. It has its own browser storage. The full server runs the accounts, publication review, private surveys, ingestion API, verification tools and classic lab.

## Rebuild from the source package

From the folder containing this README, use Node 24 with npm and Python 3. The prepared assets are included. The frontend build needs only esbuild from the package lock and the Python standard library.

```sh
npm ci
export PATH="$PWD/node_modules/.bin:$PATH"
python3 frontend/app/build.py
cp frontend/app/dist/index.html frontend/app/dist/city.css frontend/app/dist/city.js frontend/app/dist/tiles.json frontend/app/dist/MapLibre-LICENSE.txt city/
node scripts/check-city.mjs frontend/app/district.json
node frontend/atlas/validate.mjs
node frontend/atlas/streets-test.mjs --all
npm run build
node --test scripts/*.test.mjs
python3 scripts/testing-acceptance.py release
python3 scripts/device-feed-acceptance.py release
PORT=5197 PUBLIC_ORIGIN=http://127.0.0.1:5197 STAR_GAZE_STORAGE=embedded STAR_GAZE_DATA="$PWD/state" node release/server.mjs
```

The browser bundle and single-file edition are written to `frontend/app/dist/`. Keep the server's state directory separate from both the source archive and any public files. The archive contains a public example, prepared public map extracts and test reports. It excludes private user files, browser storage, saved accounts and credentials.

## Where to edit

* The masthead and skyline are inline vector drawings in `frontend/app/index.html`. The typography and spacing are in `frontend/app/atlas/edition.css`. The main map and district locator share the same boundaries. Edit `inset.js` for the locator and `data.js` for the map colors.
* The supplemental layout checks in `frontend/design/` run in Chrome with Playwright Core. Run them from `frontend` with `QA_PORT=5197` against the local site. Their recorded results are in `evidence/design/`.

* `frontend/app/atlas/` contains the map, satellite retrieval and verification, regional heat scale, population grid, street models and citywide priority scoring. `frontend/atlas/README.md` gives the detailed rebuild and attribution notes. `frontend/app/cartography/` holds the vendored MapLibre, worker, tile reader and licenses.
* `frontend/app/testing.js` manages uploads, accounts, selected survey and live device monitoring. `frontend/app/main.js`, `routes.js` and `scene.js` contain the survey explorer, road routing and Three.js models. `frontend/app/index.html` is the shell.
* Server analysis is in `lib/` and `src/`. The standalone app uses a snapshot of four modules under `frontend/app/engine/`. Copy the matching modules over after changing the analysis. Original survey data are in `data/reference.csv`. The street index and CSV in the frontend are local copies.
* To rebuild the Futian corridor from the included map, height, population and selected survey cells, install Shapely 2.2.0 and run `python3 frontend/prepare.py`. The source checker recomputes the selected cells from the actual survey. Run the frontend build again afterward.
* `evidence/` contains the release checks on local, isolated test data. Browser tests use desktop Chrome and device-size emulation. Physical calibration and remote deployment remain outside those checks.

## Explore and test



Star Gaze  /  Shenzhen field testing

Extract the complete Mac folder. Install Node.js 24 or newer if needed.
Double-click Open Star Gaze.command, then leave its Terminal window open.
Open http://127.0.0.1:5197/city and press Control-C in Terminal when done.

EXPLORE SHENZHEN

Start with the entire city. Select a district or zoom with the wheel or
two fingers. Automatic by zoom switches from satellite pixels to regional
gradients, subdistricts and then 3D buildings. Select a roof to check its
height source. Right-drag to rotate. Citywide fits all Shenzhen again.
Select the small district locator, when visible, to return to Shenzhen.

The layer menu switches between the seven saved VIIRS night scenes,
daytime true color, the 2025 annual radiance grid and population. The
circular arrow checks for new NASA imagery. Date labels are product days
in UTC. Clouds, gap filling and service delays affect what you see. For the
December snapshot, try Dec 14 for clearer daytime imagery. The regional
percentage counts valid pixels at or above 20 nW/cm²/sr. This is a
comparison threshold. Satellite radiance and street lux have different
units and meanings. Compare districts exports the underlying area values.

Select a date on the seven-night line to see its map. The dots show the
share of bright pixels for the current area. Missing nights break the line.
On a phone, open the legend with the arrow beside the city or district.

Select a road or a roof, then Explore street. You can also use the Street
button for the selected area. Drag to look around. Use Play, the slider or
the arrow keys to move. Street models use local road and building geometry
on flat ground. Road widths, lights and trees are illustrative. The camera
starts near the chosen position, where a mapped road is available. The
viewer reports the distance from that position. A field lux value requires
a measured cell within 25 m of the camera. Satellite and WorldPop readings
come from the camera's grid cells. WorldPop estimates are for 2020.
Repeated values from one cell must not be summed.

Find survey follows the selected GPS readings. Futian 3D opens a detailed
model of the 1.19 km measured corridor. It includes 63 eligible readings at
49 stops. New eligible measurements in the same model area can replace
this route. Other Shenzhen surveys appear on the city and street models.

    City         http://127.0.0.1:5197/city
    Districts    http://127.0.0.1:5197/city#tab=city&layer=regions
    Population   http://127.0.0.1:5197/city#tab=city&layer=population
    Nanshan 3D   http://127.0.0.1:5197/city#tab=city&region=4&stage=3d
    Buji street  http://127.0.0.1:5197/city#tab=city&zone=25&stage=street
    Futian route http://127.0.0.1:5197/city#stop=25&view=street&pop=1

TEST THE PRODUCT

Choose Upload CSV to test your data, Futian sample for a working 567-row
example, or CSV template for the field names. Keep diagnostic and status
columns when available. A file can contain up to 5,000 source records and
1.5 MB. Local timestamps default to UTC+8. Use a stable meter ID.

    Upload       http://127.0.0.1:5197/city#tab=upload
    Analysis     http://127.0.0.1:5197/city#tab=analysis
    Next tests   http://127.0.0.1:5197/city#tab=plan
    Devices      http://127.0.0.1:5197/city#tab=devices
    Meter guide  http://127.0.0.1:5197/device-guide.txt
    Data Lab     http://127.0.0.1:5197/map?extent=field
    Verification http://127.0.0.1:5197/verify

Review the preview before saving. Analyze once keeps the upload in this
tab. Sign in or create an account to save the original and report privately.
The survey selector below the map switches between your tests and the
published examples. Keep the state folder private and back it up while
the server is stopped. This pilot supports 12,000 source rows and 10,000
unique readings per account. Publishing requires a separate review.

Devices issues a key per meter. Copy it into a secure store. Follow the
meter guide for CSV delivery, retries and revocation. Use Follow on map
to select new deliveries automatically. Batches usually appear within
12 seconds while the tab is visible. This server listens only on this Mac.
Physical devices need a local relay or a reachable HTTPS deployment.
Never expose a key in a URL or CSV.

Analysis shows GPS, clock, sensor, duplicate and possible transient issues.
Click a check for affected rows and suggested actions. AI cross-check
compares readings against a ridge model and nearby samples with spatial
blocks held out of training. It can abstain on sparse data. Choose Inspect
model results to review evidence and locate the original points on the
map. Export JSON or CSV. Compare visits by the same meter. Statistical
review cannot establish physical calibration or guarantee credibility.

Next tests suggests nearby rechecks. Shenzhen priorities ranks one
subdistrict per district using night brightness, estimated population and
unvisited area in the selected survey. Select an area to explore it. Export
a GeoJSON test plan and check site access before a field visit.

OFFLINE AND SOURCES

The separate standalone HTML can check uploads, explore the city in 3D
and export reports and plans. Save in this browser uses local storage if
permitted. It is independent of the Mac server. Back up originals
separately. Accounts, direct device delivery and the full Data Lab require
the server. WebGL 2 enables 3D. The basic map also has a 2D fallback.

The classic Data Lab can use external map and environmental feeds.
A local street extract covers the survey corridor if those tiles fail.
The info button in the city has detailed credits and data downloads.
City streets and outlines © OpenStreetMap contributors via Overture,
ODbL 1.0. https://www.openstreetmap.org/copyright
Imagery from NASA GIBS. Population from WorldPop and CIESIN via Esri.
Height estimates from Wanben Wu, CNBH 2020. See the map guide for
coverage, attribution, geographic inputs and software licenses.


# Star Gaze Shenzhen server

This package contains the Node.js 24 server, the original analysis and fieldwork source, and the compiled city map and 3D browser assets under `city/`. Replace `city/index.html`, `city/city.js`, `city/city.css`, `city/tiles.json` and `city/MapLibre-LICENSE.txt` together to update the map. Its JavaScript and styles load from the same origin. The complete distribution includes editable frontend source.

Run the following commands from this folder with Node.js 24, npm, and Python 3.

```sh
npm ci
npm run build
node --test scripts/*.test.mjs
python3 scripts/acceptance.py release
python3 scripts/verification-acceptance.py release
PORT=5197 PUBLIC_ORIGIN=http://127.0.0.1:5197 STAR_GAZE_DATA="$PWD/state" STAR_GAZE_STORAGE=embedded node release/server.mjs
```

Use http://127.0.0.1:5197/ or /city for the citywide satellite map, /city#tab=analysis for field analysis, /city#tab=devices for delivery, and /map for the original observation map. Historical campaign links at /?extent=field and /?campaign=… continue to use the classic lab. The state folder is private and stays outside the release. The two acceptance scripts create isolated disposable databases.

The historical operator scripts in this source tree target the original Mac installation. For an isolated preview use the explicit environment variables above or the preview launcher's Mac package.

With the editable 3D project available, run `node scripts/check-city.mjs /path/to/district.json` from the server source folder. It compares survey medians and counts against the original CSV, checks population-cell assignments and validates building height bounds.
