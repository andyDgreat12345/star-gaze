import metadata from '../public/lighting/atlas.json';

export function SkyglowLegend({year}:{year?:number}){
 return <div className="sky-legend"><strong>{year?'VIIRS radiance':'Skyglow illuminance'} <small>· {year?'nW/cm²/sr':'millilux'}</small></strong>
  <div className="sky-scale"/><div className="sky-ticks"><span>≤0.001</span><span>0.01</span><span>0.1</span><span>1</span><span>10</span><span>100</span><span>≥1k</span></div>
  <small>{year?'EOG annual · '+year:'Modeled · 2014 satellite inputs'}</small></div>;
}
export function AtlasDownloads(){
 return <div className="lighting-detail"><p>{metadata.interpretation}</p>
  <p>The Shenzhen and Pearl River Delta download preserves 30-arcsecond cells (about 0.9 km). The worldwide download averages valid source cells into a 0.1° grid, from about 60°S to 80°N. Both GeoTIFFs contain millilux in WGS84.</p>
  <div className="atlas-downloads">{metadata.grids.map(g=><a key={g.id} download href={g.download}>{g.label} GeoTIFF ↓</a>)}<a href={metadata.full_resolution_download}>Original worldwide grid (653 MiB) ↗</a><a download href="/lighting/atlas.json">Source and units (JSON) ↓</a></div>
  <p>Falchi et al. (2016) modeled artificial zenith luminance. Star Gaze applied the published Seymoure et al. conversion of 2π millilux per mcd/m². The conversion depends on sky conditions and light distribution.</p>
  <div className="atlas-downloads"><a href={metadata.atlas_paper} target="_blank" rel="noreferrer">Atlas paper ↗</a><a href={metadata.method_paper} target="_blank" rel="noreferrer">Illuminance method ↗</a><a href={metadata.license_url} target="_blank" rel="noreferrer">CC BY-NC 4.0 ↗</a></div>
 </div>;
}

export function RadianceHistory({values,grid}:{values:Record<string,number|null>,grid:string}){
 const years=Object.entries(values).sort(([a],[b])=>Number(a)-Number(b));
 const valid=years.flatMap(([,v])=>v===null?[]:[v]);
 if(!valid.length)return null;
 const maximum=Math.max(...valid);
 return <details className="radiance-history"><summary>Annual satellite record · {years[0][0]}–{years.at(-1)![0]}</summary>
  <p>EOG average masked radiance · nW/cm²/sr · {grid==='shenzhen'?'15-arcsecond cell':'0.5° area-weighted cell'}</p>
  <table><thead><tr><th>Year</th><th>Radiance</th></tr></thead><tbody>
   {years.map(([year,value])=><tr key={year}><th scope="row">{year}</th>
    <td><span className="annual-bar" aria-hidden="true" style={{width:`${maximum>0&&value!==null?65*value/maximum:0}%`}}/>{value===null?'No data':value.toLocaleString(undefined,{maximumFractionDigits:2})}</td></tr>)}
  </tbody></table></details>;
}
