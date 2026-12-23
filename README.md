# Star Gaze

Star Gaze helps field teams measure outdoor light in Shenzhen and decide where to test next. It connects a citywide satellite map with modeled streets, readings from the team's meter, and a report that shows how each reading was checked.

**[Open the interactive demo](https://andydgreat12345.github.io/star-gaze/)** · [Survey analysis](https://andydgreat12345.github.io/star-gaze/#tab=analysis) · [Next tests](https://andydgreat12345.github.io/star-gaze/#tab=plan)

![Shenzhen at night, showing the district boundaries and the Futian survey](documentation/screens/Shenzhen.png)

## Try it

1. Start with the full Shenzhen map. Select a district to compare its neighborhoods, or zoom in for 3D buildings and modeled streets.
2. Open **Futian 3D** to follow the measured route. Switch on **Population** to see estimates from the WorldPop grid.
3. Open **Analysis** to see which measurements passed the checks. The included survey has 567 readings, 460 usable readings, and 309 sampled cells.
4. Open **Next tests** for suggested locations, the evidence behind each recommendation, and a GeoJSON download.
5. Select **Upload CSV** to try your own survey. The demo includes a template and example. Saved uploads in the demo stay in your browser.

The GitHub Pages demo checks survey data in the browser. The full server adds accounts, shared survey storage, meter ingestion, contribution review, and the Data Lab.

## Run the full server

Use Node.js 24 or newer and npm from the repository root. The included map build and prepared data let you start without rebuilding the map tiles.

```sh
npm ci
npm run build
PORT=5197 PUBLIC_ORIGIN=http://127.0.0.1:5197 STAR_GAZE_STORAGE=embedded STAR_GAZE_DATA="$PWD/state" node release/server.mjs
```

Open [the local map](http://127.0.0.1:5197/city) or [the local Data Lab](http://127.0.0.1:5197/map). The [build and operations guide](documentation/build-and-operations.md) covers the editable frontend, launch options, verification, and rebuilding the geographic assets. The [device guide](documentation/Device-guide.txt) gives the CSV and meter upload format.

## Source and verification

| Folder | Contents |
| --- | --- |
| `frontend/app/` | Shenzhen map, 3D and street views, survey analysis, upload, and test planning |
| `src/`, `lib/`, `app/` | Server, data processing, and the Data Lab |
| `data/`, `frontend/app/atlas/` | Example survey, imagery metadata, population, and street and building assets |
| `supabase/` | Optional database schema |
| `scripts/`, `evidence/` | Build scripts, acceptance tests, and recorded results |
| `docs/` | GitHub Pages output |

Run `node --test scripts/*.test.mjs` for the unit tests. The [recorded local release checks](evidence/product-tests.json) include city zoom, street navigation, CSV analysis, and simulated meter delivery.

## Data sources

The citywide layer uses NASA GIBS VIIRS satellite radiance. Field measurements are reported in lux. Street-level population figures are estimates from the 2020 WorldPop grid. Roads and building footprints use OpenStreetMap and Overture data. The map guide labels the sources and distinguishes measured building details from modeled ones.

[Map data, licenses, and preparation notes](frontend/atlas/README.md) · [Street data and tile attributions](frontend/app/cartography/Vector-LICENSE.txt)
