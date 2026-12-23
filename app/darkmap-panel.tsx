import {useState} from 'react';
import catalog from '../public/lighting/darkmap-sources.json';

export function DarkMapViewer(){
 const [open,setOpen]=useState(false);
 return <section className="darkmap-view"><div>
  <button className="text-button" onClick={()=>setOpen(!open)} aria-expanded={open}>{open?'Close DarkMap':'Open DarkMap stargazing viewer'}</button>
  <a href={catalog.viewer} target="_blank" rel="noreferrer">Open on DarkMap ↗</a></div>
  {open&&<><p>DarkMap provides the controls, forecast dates and observing-site recommendations below.</p>
   <iframe title="DarkMap official stargazing viewer" src={catalog.viewer} referrerPolicy="no-referrer" allowFullScreen/></>}
 </section>;
}
export function DarkMapSources({onYear}:{onYear:(year:number)=>void}){
 const [year,setYear]=useState(2025);
 const v=catalog.annual_radiance,years=Array.from({length:14},(_,i)=>2025-i);
 const file='https://data-geo.baobabtech.app/vnl/'+(year<2022?'v21':'v22')+'/'+year+'/average_masked.tif';
 return <div className="lighting-detail"><table><caption>DarkMap sources and access</caption><thead><tr><th>Product</th><th>Available through</th><th>Coverage</th></tr></thead>
  <tbody>{catalog.catalog.map(item=><tr key={item.name}><td><a href={item.source} target="_blank" rel="noreferrer">{item.name} ↗</a></td><td>{item.access}</td><td>{item.detail}</td></tr>)}</tbody></table>
  <p><a download href="/downloads/StarGaze-lighting-data.zip">Download the full Star Gaze lighting dataset (ZIP) ↓</a></p>
  <h3>Annual VIIRS radiance</h3><p>{v.period} The world map shows 0.5° area-weighted averages. The Shenzhen survey window preserves 15-arcsecond pixels. Both report nighttime radiance in {v.unit}.</p>
  <div className="catalog-tools"><label>Radiance year <select value={year} onChange={e=>setYear(Number(e.target.value))}>{years.map(y=><option key={y}>{y}</option>)}</select></label><button className="secondary" onClick={()=>onYear(year)}>Map annual radiance →</button></div>
  <div className="atlas-downloads"><a download href={v.world_file}>World overview · 14-band GeoTIFF ↓</a><a download href={v.regional_file}>Shenzhen · 14-band GeoTIFF ↓</a><a href={file}>Worldwide {year} GeoTIFF (COG mirror) ↗</a><a download href="/lighting/darkmap-sources.json">Source catalog (JSON) ↓</a></div>
  <p><a download href={catalog.regional_atmosphere.url}>Download Shenzhen hourly atmosphere (JSON) ↓</a> · Archived ECMWF cloud cover and visibility, plus CAMS aerosol optical depth for August 15, 2026. Distributed by Open-Meteo.</p>
  <p>{v.notice} The <a href={v.mirror} target="_blank" rel="noreferrer">Baobab COG mirror</a> supplies the pixels. <a href={v.license_url} target="_blank" rel="noreferrer">{v.license} ↗</a></p><DarkMapViewer/>
 </div>;
}
