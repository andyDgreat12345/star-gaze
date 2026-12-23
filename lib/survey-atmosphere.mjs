import archive from '../public/lighting/shenzhen-atmosphere.json' with {type:'json'};
import {distance} from './science.mjs';

// This pilot comparison uses one published reference location and the field timestamp's UTC hour.
export function surveyAtmosphere(latitude,longitude,observedAt){
 if(!observedAt||!Number.isFinite(latitude)||!Number.isFinite(longitude))return null;
 const timestamp=Date.parse(observedAt);
 if(!Number.isFinite(timestamp))return null;
 const site={latitude,longitude},meters=distance(site,archive.requested_location);
 if(meters>10000)return null;
 const hour=new Date(timestamp).toISOString().slice(0,13)+':00';
 const {ifs,cams}=archive.providers;
 const i=ifs.hourly.time.indexOf(hour),j=cams.hourly.time.indexOf(hour);
 if(i<0||j<0)return null;
 return {valid_hour_utc:hour+':00Z',reference_distance_m:Math.round(meters),
  cloud_cover_pct:ifs.hourly.cloud_cover[i],visibility_m:ifs.hourly.visibility[i],
  aerosol_optical_depth_550nm:cams.hourly.aerosol_optical_depth[j]};
}
