import fs from 'node:fs/promises';
import {freezeBlock} from '../lib/block-verification.mjs';
const csv=await fs.readFile(new URL('../data/reference.csv',import.meta.url),'utf8');
const source={id:'32f0bfe9685a0df6440252862f1988128cd1b0d1ae000a1afa00f3c91da2a29f',name:'star_eye_data 11.csv',source_type:'field_sensor',utc_offset:8,device_id:'star-eye-legacy'};
const locations=[['A','Road edge',22.60209542,114.00979334],['B','Entrance',22.60191555,114.00951083],['C','Pedestrian plaza',22.60155583,114.00988422],['D','Residential street',22.60083637,114.01040046],['E','Other outdoor location',22.60000,114.00805]];
const plan={name:'Shenzhen perimeter survey',center:{latitude:22.60156,longitude:114.00949},radius_m:250,date:'2026-08-15',hourStart:20,hourEnd:24,tolerance_lx:2,mount_height_m:1.5,mount_record:'Rehearsal assumption of a level 1.5 m mount. The historical campaign did not document mounting height.',checkpoints:locations.map(([id,kind,latitude,longitude])=>({id,kind,label:kind+' candidate',latitude,longitude}))};
const frozen=freezeBlock(source,csv,plan);
await fs.writeFile(new URL('../data/block-example.json',import.meta.url),JSON.stringify(frozen));
console.log(frozen.digest,frozen.frozen.checkpoints.map(c=>[c.id,c.prediction.support_class,c.prediction.value]));
