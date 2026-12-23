"""Archive hourly ECMWF and CAMS forecasts for the pilot's Shenzhen reference point."""
import json
from datetime import datetime,timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

root=Path(__file__).resolve().parents[1]
point={'latitude':22.57,'longitude':114.02}
day='2026-08-15'
providers={
    'ifs':('ECMWF IFS HRES','https://historical-forecast-api.open-meteo.com/v1/forecast',
           {'hourly':'cloud_cover,visibility','models':'ecmwf_ifs'},'https://open-meteo.com/en/docs/ecmwf-api'),
    'cams':('Copernicus Atmosphere Monitoring Service global forecast','https://air-quality-api.open-meteo.com/v1/air-quality',
            {'hourly':'aerosol_optical_depth','domains':'cams_global'},'https://open-meteo.com/en/docs/air-quality-api')
}
out={'date_utc':day,'requested_location':point,'attribution':'ECMWF IFS, Copernicus Atmosphere Monitoring Service (CAMS), distributed by Open-Meteo.','license_url':'https://creativecommons.org/licenses/by/4.0/','providers':{}}
for key,(provider,base,params,docs) in providers.items():
    url=base+'?'+urlencode({**point,**params,'start_date':day,'end_date':day,'timezone':'GMT'})
    with urlopen(url,timeout=35) as r: data=json.load(r)
    assert data['utc_offset_seconds']==0 and len(data['hourly']['time'])==24
    assert all(len(data['hourly'][var])==24 for var in params['hourly'].split(','))
    out['providers'][key]={'provider':provider,'source':url,'documentation':docs,'latitude':data['latitude'],
                          'longitude':data['longitude'],'units':data['hourly_units'],'hourly':data['hourly']}
out['retrieved_at']=datetime.now(timezone.utc).isoformat()
p=root/'public/lighting/shenzhen-atmosphere.json';p.write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
