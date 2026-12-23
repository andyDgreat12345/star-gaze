const attribution = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · ODbL';

export function addPreviewBasemap(leaflet: any, map: any, setNotice: (message: string) => void) {
 let cancelled = false, offline = false;
 const online = leaflet.tileLayer('/api/tiles?source=osm&z={z}&x={x}&y={y}',{maxZoom:19,attribution});
 let timeout: ReturnType<typeof setTimeout>;
 let showCoverage: (() => void) | undefined;
 map.once('unload',() => {
  cancelled = true;
  clearTimeout(timeout);
  if(showCoverage)map.off('moveend',showCoverage);
 });
 const fallback=async () => {
  if(cancelled||offline)return;
  offline = true;
  clearTimeout(timeout);
  online.remove();
  try {
   const response = await fetch('/offline-streets.json');
   if(!response.ok)throw new Error('Offline streets unavailable');
   const streets = await response.json();
   if(cancelled)return;
   const [west,south,east,north] = streets.bbox;
   const bounds = leaflet.latLngBounds([south,west],[north,east]);
   const pane = map.createPane('offline-streets');
   pane.style.zIndex = '230';
   pane.style.pointerEvents = 'none';
   const major = new Set(['primary','secondary','tertiary']);
   leaflet.rectangle(bounds,{pane:'offline-streets',interactive:false,color:'#79857e',opacity:.65,weight:1,dashArray:'4 5',fill:false}).addTo(map);
   leaflet.geoJSON(streets,{pane:'offline-streets',interactive:false,style:(feature:any) => {
    const highway = feature.properties.highway;
    const main = major.has(highway);
    return {color:main?'#695950':'#6d7c71',weight:main?2:1,opacity:main?.88:.58};
   }}).addTo(map);
   map.attributionControl?.addAttribution(attribution);
   showCoverage = () => setNotice(map.getBounds().intersects(bounds)
    ? 'Offline street map · Shenzhen survey corridor only.'
    : 'Offline streets are only bundled for the Shenzhen survey corridor. Lighting data can still display here.');
   map.on('moveend',showCoverage);
   showCoverage();
  } catch {
   if(!cancelled)setNotice('Street map unavailable. Measurement locations and analysis are still available.');
  }
 };
 // Failing or stalled upstream tiles must not block a measured-street preview.
 timeout=setTimeout(fallback,3500);
 online.once('tileload',()=>clearTimeout(timeout));
 online.once('tileerror',fallback);
 online.addTo(map);
}
