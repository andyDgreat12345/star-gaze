# Star Gaze Data Lab · Conrad demonstration

**Start here on the destination Mac.** Unzip the whole package, install Node.js 24 or newer, then double-click `Start.command`. Open http://127.0.0.1:5187/ on that Mac. The first launch creates a persistent database and loads five public Shenzhen campaigns. The runnable app includes its dependencies. A GPU, paid inference API and domain are optional for this rehearsal. [Node.js downloads](https://nodejs.org/en/download)

**To hand this to Codex on the other Mac**, give it this entire extracted folder and ask it to run `python3 source/scripts/acceptance.py .` from this folder, start the lab and walk through `/field-guide`. When you are ready to publish, give it the hostname and instructions for your existing reverse proxy. Code, data and installation commands are all in this folder.

Select a field campaign on the observation map and open **Inspection report**. Use **Print / Save PDF** for a one-page copy of the current date, hours and coverage mode. The Shenzhen example is in **Example data/Shenzhen inspection report.pdf**.

## Public map test flight on a Mac

Install Node.js 24 or newer and the macOS build of cloudflared for the host's processor. Run `install-service.command` once, then double-click `Public Test Flight.command`. Start with the observation map on a phone, tablet or computer. On a phone, **Map layers** opens the controls and **View map** returns to the same location.

The test flight shares the whole website over HTTPS. Guests can explore published campaigns. Contributors sign in to upload privately and can submit their CSV for publication. The local default stores measurements in PostgreSQL (PGlite) and accounts and reviews in SQLite. Cloudflare forwards website traffic to the Mac.

Run `./"Public Test Flight.command" status` in the extracted folder to see the current address. A replacement tunnel gets a new address. The active link is also in `~/Library/Application Support/Star Gaze/public-test-flight-url.txt` with default storage. Run `./"Public Test Flight.command" stop` to end public access. Keep the host logged in, connected to power and the internet, with the lid open. The app and tunnel start at login. Move the private database using the offline backup procedure under **Operations** when switching hosts.

## Explore the lighting map

The Observation map opens on annual VIIRS nighttime radiance. Select **World** for the global overview, **Fit observations** for the route, or **Street detail** for the local illuminance gradient in lux. Click inside a surveyed corridor or supported perimeter to inspect its estimate and spatial support. Use **Field coverage** to compare Outdoor area with Street survey only. **Planning context** can show 2020 WorldPop residents and accepted nighttime MODIS temperature cells together. **Raw readings** shows each observation, including possible transient peaks. The historical modeled skyglow overlay is available from **Official context overlay**.

Open **VIIRS and DarkMap sources** to map annual satellite radiance worldwide and at native resolution around the Shenzhen survey (2012–2025), download the multiband GeoTIFFs, or open the publisher’s original stargazing viewer for clouds, visibility, modeled sky quality, and recommended places. **Download combined lighting data** exports the selected observations with the corresponding regional skyglow and annual radiance values, dated municipal summaries, units, sources and reuse terms. The World Atlas derivatives follow CC BY-NC 4.0. The EOG annual radiance series follows CC BY 4.0. The pilot also includes archived regional ECMWF IFS cloud cover and visibility, and Copernicus CAMS aerosol optical depth at 550 nm for the matching UTC hour. The catalog links the original requests, and the map offers recent UTC-hour Himawari-9 infrared imagery.

## Three-minute judges’ walkthrough

1. **Collect and export.** Point the device upward, record mounting and time zone, then export the readings to a phone through the team's current hardware workflow. For a rehearsal, use `Example data/star_eye_data 11.csv`. It is the supplied hardware export. Its example times use UTC+08.
2. **Upload and inspect.** On the map choose **Sign in to upload → Create account → Upload data**. Select the CSV and confirm the device ID, time offset and any calibration record. All 567 source rows should appear in the library. Choose **View map** to see the geotagged subset. There are 508 rows with coordinates and 59 retained without usable positions. The map can show fewer markers when points overlap or filters exclude flags.
3. **Choose who sees it.** From **My contributions**, choose the precise-location publication checkbox and submit the file. In a separate browser profile, the designated reviewer opens **My contributions → Open publication queue**, downloads the original and approves or declines it. A signed-out visitor can browse and download an approved release. The rehearsal file already has a public reference copy. Releasing the same file with the original name and metadata keeps one public copy. For a visibly new campaign, collect a short new field export. Private sites can stop after step 2.
4. **Use the evidence.** Open **Recommendations**. The default August 15, 2026 evening slice has 482 acquisition-usable lux observations. The ambient light screen flags 22 possible short transients, leaving 460 readings across 309 sampled cells for interpolation. Rank a bounded survey area and download ten proposed visits. When the lab reports insufficient repeat measurements, the defensible next action is to revisit matched cells at a comparable hour. In **Data library → Government sources**, show the historical municipal bulletin and the separate quality-screened satellite layer.

## Run the four analyses

Open `/recommendations` and select a campaign, or choose **Recommendations** from `/data` to open its latest mapped survey date. The report covers measurement quality and coverage, the light environment, changes between repeat visits, and where to survey next. It includes the campaign IDs, source row counts, date, hour window, model validation and official context when a date is selected. The survey plan considers ground coverage across all accessible campaigns.

For a read-only check of the running example, run `python3 source/scripts/check-example.py http://127.0.0.1:5187`. It independently computes medians from the original field CSV, checks the downloaded bytes, and verifies the four analyses and official sources. The municipal station status depends on the team's subscription. Run `node --test source/scripts/field-analysis.test.mjs` to exercise a controlled repeat-visit change and the handling of saturation flags on older exports.

## Give the team a reviewer

Create the reviewer account in the lab first and confirm the username with the teammate. In Terminal, inside the extracted folder, replace `TEAM_USERNAME` with that username and run the following command.

```sh
node reviewer.mjs grant TEAM_USERNAME
```

Use `revoke` to remove the role. If you configured `STAR_GAZE_DATA` in a custom `service.env`, use the same file for the command, for example `node --env-file="$HOME/Library/Application Support/Star Gaze/service.env" reviewer.mjs grant TEAM_USERNAME`. The operator controls reviewer assignment. Public signup uses a local username and password. Email verification and password recovery are outside this pilot.

## How it works

| Component | What it does |
| --- | --- |
| Hardware and phone | Export timestamped readings to CSV. Current field acquisition is manual. |
| Web application | A React and Leaflet map runs in the browser. Node serves the public catalog, private imports, review queue, original downloads and analytical endpoints. The open map checks for changes every 15 seconds. |
| Measurements | The default embedded PostgreSQL engine (PGlite) persists original CSVs, normalized readings, device metadata and analysis results on disk. Five released campaigns seed the catalog. Owner-scoped rows and explicit approval control access. |
| Accounts and review | SQLite on the host stores salted password hashes, sessions, moderation decisions and the public tile cache. The public and private web pages access storage through the application. |
| Analysis | Checks position, time, flags, calibration and coverage. The map estimates values only where nearby cells support inverse-distance weighting. The model lab tests a ridge regression on geographically held-out lux observations. Repeat visits support change screening. Gaps take priority in fieldwork ranking. |
| Government context | NASA POWER supplies regional air temperature and humidity. Hong Kong Observatory supplies neighboring current weather. NASA MOD11A2 supplies eight-day surface temperatures with per-cell quality flags. VIIRS displays nighttime radiance. The municipal heat-island bulletin supplies annual and summer citywide comparisons. Shenzhen’s lighting catalog includes the Shenzhen–Wuhan atlas announcement, historical Xichong night-sky figures and annual road-lighting infrastructure counts. Open the atlas in Government sources for the official publication and data request link. Xichong has a community locator on the map. The two numerical releases can be downloaded as JSON with their source and units. |

The raw blue-channel share is an instrument proxy. The supplied CSV has no calibrated sky-brightness magnitude field. The map gives municipal and facilities teams evidence for where to survey lighting next. Foot traffic, property value and revenue each require additional data.

The Shenzhen bureau reported citywide heat-island intensities of **0.75 °C in 2025** and **0.77 °C in 2024**. For June–August, the respective figures were **0.30 °C** and **0.49 °C**. The lab includes those published figures and a link to the report’s maps. The separate Futian daily station connector awaits the team's application key and subscription. The lab labels fetched and saved data. For the August 13–20, 2026 MODIS sample, 16 of 121 nighttime cells passed the strict screen. No daytime cells passed. No field readings shared a reported clear-sky day in the accepted overlapping cells. [Shenzhen monitoring bulletin](https://weather.sz.gov.cn/qixiangfuwu/qihoufuwu/qihouguanceyupinggu/chengshiredaojiance/content/post_12722342.html) · [Station subscription](https://opendata.sz.gov.cn/data/api/toApiDetails/29200_00903511) · [NASA MODIS service](https://modis.ornl.gov/data/modis_webservice.html)

## Public hosting when the team is ready

The existing public pilot is available independently. The Mac package adds open registration and a team review queue. It starts with its own copy of the public campaigns. New Mac publications appear on the Mac site. [Existing public pilot](https://star-gaze-data-lab.gulumunum.chatgpt.site)

1. Select the measurement store **before collecting new private campaigns**. The default `STAR_GAZE_STORAGE=embedded` keeps measurements on this Mac. For both sites to share approved releases, configure `STAR_GAZE_STORAGE=supabase`, an absolute separate `STAR_GAZE_DATA` folder and a fresh Star Gaze server secret in `STAR_GAZE_SUPABASE_SECRET`. Only the project `mfpdzdginhpbuzzsxfpx` and its existing lab RPCs are used. The Mac still owns its contributor identities and private review decisions. Existing local measurements require an explicit migration. The shared cloud mode requires a reachability and authenticated write test on the destination before relying on it. Rotate the previously shared database password in the project dashboard before using the cloud store for team uploads.
2. Create the protected settings file using the example below. Set `PUBLIC_ORIGIN` to the actual external HTTPS origin. Set `STAR_GAZE_SHENZHEN_APP_KEY` only after obtaining the municipal subscription. Keep the file on the host.
3. Stop the foreground process with Control-C. Run `install-service.command` once from the extracted package. This registers a user LaunchAgent for the signed-in hosting account. Keep the Mac awake and arrange recovery after logout or reboot appropriate to the team's service. Confirm the route locally before adding the public hostname.
4. In the team's existing reverse proxy or tunnel, route the chosen lab hostname to `http://127.0.0.1:5187`. A product website can use another hostname and port on the same Mac. An example Caddy configuration is included for teams already using Caddy. An HTTPS tunnel can provide the public route when inbound ports are unavailable. [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
5. From a phone on cellular data, open the external hostname, register a contributor, upload a **fresh field file**, check its privacy signed out, approve it as the reviewer, then download the public CSV in a fresh session. Compare the download with the phone’s original and reopen after a service restart. This is the final deployment acceptance check.

Run once from the extracted folder to create the settings file. The copy command preserves an existing configuration.

```sh
setup_dir="$HOME/Library/Application Support/Star Gaze"
mkdir -p "$setup_dir"
chmod 700 "$setup_dir"
cp -n service.env.example "$setup_dir/service.env"
chmod 600 "$setup_dir/service.env"
```

**Operations.** The default storage and logs live in `~/Library/Application Support/Star Gaze/`. Use `launchctl print "gui/$(id -u)/org.stargaze.datalab"` to see service state. For an embedded backup, use `launchctl bootout "gui/$(id -u)/org.stargaze.datalab"` (or Control-C for a foreground run), then back up the entire data folder to a protected destination. Restore the complete folder while the service is stopped. Start the installed service again with `launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/org.stargaze.datalab.plist"`. Review decisions, sessions and private ownership depend on the account database. Supabase-backed measurements also need the project’s database backup. Keep service secrets and backups private.

**Pilot capacity.** Each import accepts up to 5,000 rows and 1.5 MB. The import transaction enforces 12,000 source rows and 10,000 unique observations per owner, including the shared publication owner. Plan pagination and larger-scale load testing before opening a citywide collection campaign.

## Tests and source

From the extracted folder, run `python3 source/scripts/acceptance.py .` for the real CSV workflow, moderation, restart, private and public access checks. The test uses a disposable data directory. Run `./install-service.command --validate` to check the LaunchAgent layout without installing it.

The recorded local HTTP, Chrome and hosted public checks are in `verification/`. To repeat the isolated Chrome rehearsal on a Mac with Google Chrome installed, open Terminal in `verification/`, run `npm ci`, then `node rehearse.mjs ..`. It creates disposable accounts and removes its test database when it exits.

The runnable files are at the top level. The editable Mac implementation and pinned package lock are in `source/`. Run `npm ci` and `npm run build` there to recreate `source/release/`. The included `managed-site-source.zip` is the separate existing cloud implementation. No operator account, key or private upload is included.

## Verify an outdoor block
Open **Observation map → Verify a block** or visit `/verify`. The public Shenzhen example starts with frozen predictions and zero independent readings. **Reveal rehearsal readings** demonstrates comparisons with explicitly simulated meter and headlight data. The field protocol is in **Field guide → Verify a block with a second team**.

For an actual survey, sign in, create a block with preselected checkpoints, download the blind field sheet, freeze the drive predictions and import the independent records. The contributor can download the report, GIS checkpoints and fingerprints. Once the source campaign is public, reopen the same frozen study and submit it for reviewer approval. The offline kit is in public/downloads/StarGaze-block-field-kit.zip. Run the isolated block workflow with `python3 source/scripts/verification-acceptance.py .` from the package root. Each Mac host stores its verification studies with its accounts in `accounts.sqlite` within `STAR_GAZE_DATA`. Back up that directory with the service stopped. The transfer ZIP includes the public example and software. Existing accounts, private observations and saved studies belong to their host.


## Automatic survey analysis

A field upload saves its analysis on the host and opens the latest usable four-hour window. The server scores quality, screens brief spikes, saves median lux per 20 m cell, checks comparable evening revisits and matches street geometry. The observation map draws the supported lux gradient from those cells. Opening “Plan nearby checks” brings mapped features into the block plan. The example on /verify retains its five historical, manually proposed rehearsal sites.

The bundled local street index covers the Shenzhen survey corridor. The app reads geometry on the Mac without sending private upload coordinates to a geocoding service. To index another region, run `python3 source/scripts/prepare-street-context.py --help` and build the replacement from a regional OSM PBF, Overpass JSON or ohsome GeoJSON. Build into a temporary file, stop the host, replace `public/downloads/StarGaze-street-context.sqlite`, and restart. Include the original source URL, date, WGS84 bounds, OpenStreetMap attribution and ODbL licence. The next request rebuilds a saved report if its map version has changed. Back up the measurement store and accounts.sqlite together.
