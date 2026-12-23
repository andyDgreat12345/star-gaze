import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {auditField} from '../lib/field-audit.mjs';
import {distance,parseCSV} from '../lib/science.mjs';
import {campaignRows} from '../lib/block-verification.mjs';
import {fieldSites} from '../lib/field-gradient.mjs';

const reference=readFileSync(new URL('../data/reference.csv',import.meta.url),'utf8');
const meta={id:'test',source_type:'field_sensor',device_id:'F01',utc_offset:8};
const minimal='timestamp,latitude,longitude,lux\n';
const time=(seconds=0,day=15,hour=14)=>new Date(Date.UTC(2026,7,day,hour,0,seconds)).toISOString();
const sample=(t,value=2,lat=22.554,lon=114.045)=>[t,lat,lon,value].join(',');
const survey=(day,value,hour=14)=>minimal+[0,60,120].map(t=>sample(time(t,day,hour),value)).join('\n');
const flags=(audit,code)=>audit.issues.find(f=>f.code===code)?.count??0;

test('real CSV and the installed map use the same 20 m cells and QC counts',()=>{
  const a=auditField(reference,meta);
  assert.deepEqual([a.quality.total,a.quality.unique,a.quality.mapped,a.quality.eligible,a.quality.excluded,a.quality.transients,a.quality.duplicates],
                   [567,567,508,460,85,22,0]);
  assert.equal(flags(a,'missing_or_invalid_gps'),59);
  assert.equal(flags(a,'few_satellites'),84);
  assert.equal(flags(a,'possible_transient'),22);
  assert.equal(a.quality.calibrated,false);
  assert.equal(a.sites.length,309);
  assert.deepEqual(a.sites.map(({timestamp,segment,last_timestamp,...site})=>site),fieldSites(campaignRows(meta,reference)));
  assert.equal(a.sites.reduce((n,s)=>n+s.samples,0),460);
  assert.equal(a.environment.lux.count,460);
  assert.equal(a.validation.tested,420);
  assert.ok(Math.abs(a.validation.ridge_mae_lux-6.51591)<.0001);
  assert.ok(Math.abs(a.validation.idw_mae_lux-7.61071)<.0001);
  assert.equal(a.validation.surface.tested,296);
  assert.ok(Math.abs(a.validation.surface.mae_lux-6.69045)<.0001);
  assert.equal(a.anomalies.length,25);
  assert.equal(a.anomalies.length,flags(a,'unusual_lux'));
  assert.ok(a.anomalies.every(item=>a.rows[item.id-2].status==='eligible'));
  assert.ok(a.sites.every((p,i)=>!i||a.sites[i-1].segment!==p.segment||distance(a.sites[i-1],p)<120));
  assert.ok(a.sites.some(p=>p.segment>0));
  assert.ok(a.rows.every(row=>row.flags.every(code=>a.issues.some(issue=>issue.code===code))));
  assert.deepEqual(JSON.parse(JSON.stringify(a)),a);
});

test('mixed health checks keep original row numbers and explain duplicates, jumps, out-of-order data, and sensor issues',()=>{
  const records=[
    [time(3),22.55,114.1,2,'OK',2,12,20,22,75,20],
    [time(3),22.55,114.1,2,'OK',2,12,20,22,75,20],
    [time(5),22.95,114.1,2,'OK',2,12,20,22,75,20],
    [time(7),22.55,114.1,3,'OK',2,12,20,22,75,20],
    [time(1),'',114.1,-1,'OK',2,12,20,22,75,20],
    [time(8),22.55,114.1,2,'POSSIBLE_SATURATION',2,12,20,22,75,20],
    [time(10),22.55,114.1,2,'OK',2,12,20,22,75,65535],
    [time(11),22.55,114.1,2,'OK',8,3,2201,22,75,20],
    [time(12),22.55,114.1,2,'OK',1,5,20,95,112,-7],
    [time(13),22.55,114.1,2,'SENSOR_ERROR',1,5,20,25,60,2],
    ['2026-02-30T00:00:00Z',22.55,114.1,'NaN','OK',2,12,20,22,75,20],
    [time(14),22.55,114.1,2,'OK',-3,12,20,22,75,20],
    [time(15),22.55,114.1,2,'OK',1,12,20,22,75,20,7],
  ];
  const csv='timestamp,latitude,longitude,lux,status,gps_hdop,gps_satellites,gps_fix_age_ms,temperature_c,humidity_percent,f1_415nm\n'+records.map(r=>r.join(',')).join('\n');
  const a=auditField(csv,{deviceId:'F01',calibrationId:'ref',utcOffset:8});
  assert.equal(a.quality.eligible,3);
  assert.equal(a.quality.calibrated,true);
  assert.equal(a.quality.duplicates,1);
  assert.equal(a.rows[1].duplicateOf,2);
  assert.equal(a.rows[1].status,'duplicate');
  assert.equal(a.rows[2].status,'excluded');
  assert.ok(a.rows[2].flags.includes('gps_spike'));
  assert.equal(a.rows[8].status,'eligible');
  assert.equal(a.environment.temperature.count,2);
  for(const reason of ['clock_order','invalid_lux','missing_lux','missing_or_invalid_gps','invalid_time','device_status_POSSIBLE_SATURATION',
    'possible_spectral_saturation','poor_gps_geometry','stale_gps','few_satellites','invalid_temperature','invalid_humidity',
    'invalid_spectral_counts','sensor_failure','invalid_gps_diagnostics','extra_fields'])assert.equal(flags(a,reason),1,reason);
  const q=a.quality;
  assert.equal(q.eligible+q.excluded+q.transients+q.duplicates,records.length);
});

test('a copy can carry a warning but cannot launder saturation or create extra light support',()=>{
  const row=sample(time());
  for(const pair of [['OK','POSSIBLE_SATURATION'],['POSSIBLE_SATURATION','OK']]){
    const report=auditField('timestamp,lat,lng,illuminance_lux,status\n'+pair.map(s=>row+','+s).join('\n'));
    assert.equal(report.quality.eligible,0);assert.equal(report.quality.duplicates,1);
    assert.equal(report.rows[0].status,'excluded');assert.ok(report.rows[0].flags.includes('device_status_POSSIBLE_SATURATION'));
    assert.equal(report.sites.length,0);assert.equal(report.next.candidates.length,0);
    assert.equal(report.validation.status,'insufficient_data');assert.equal(report.validation.idw_mae_lux,null);
  }
});

test('quoted records, zeros and explicit timestamps are preserved; unusable or malformed data never fabricate a target',()=>{
  const csv='\uFEFF"timestamp",lat,lon,lux,notes\r\n2026-01-02 06:20:00,0,1,0,"first line,\nsecond line"\n\n'+sample(time(2),'  ')+',empty';
  assert.equal(parseCSV(csv).length,2);
  const a=auditField(csv,{utcOffset:5.5});
  assert.equal(a.rows[0].timestamp,'2026-01-02T00:50:00.000Z');
  assert.equal(a.rows[1].timestamp,time(2));
  assert.equal(a.rows[0].lux,0);assert.equal(a.rows[1].lux,null);
  assert.equal(a.sites.length,1);assert.equal(a.sites[0].value,0);
  assert.ok(a.next.candidates.length>0);assert.match(a.next.reason,/Sparse/i);
  assert.equal(a.validation.ridge_mae_lux,null);
  const b=auditField(minimal+sample(time(),0,'','',''));
  assert.equal(b.quality.eligible,0);assert.deepEqual(b.next.candidates,[]);
  assert.throws(()=>auditField('timestamp,lat,lon\n1,2,3'),/lux/);
  assert.throws(()=>auditField(minimal+'"unclosed'),/quote/i);
  assert.throws(()=>auditField('timestamp,lat,lon,lux,lux\n1,2,3,4,5'),/Duplicate/);
  assert.throws(()=>auditField(minimal+'1,2,3,4',{utcOffset:23}),/offset/);
  assert.throws(()=>auditField(minimal+'1,2,3,4\n'.repeat(5001)),/5,000/);
  assert.throws(()=>auditField(','.repeat(257)),/256/);
  assert.throws(()=>auditField('x'.repeat(2000001)),/2 MB/);
});

test('a same-meter comparison requires distinct minutes in the same local clock window and matching calibration',()=>{
  const newer=survey(15,8),older=survey(14,4);
  const compare=(csv=older,dataset=meta)=>auditField(newer,meta,{previous:{csv,dataset}}).changes;
  const changes=compare();
  assert.equal(changes.status,'screened');
  assert.equal(changes.dateA,'2026-08-14');assert.equal(changes.dateB,'2026-08-15');
  assert.equal(changes.previous_start,time(0,14));assert.equal(changes.current_end,time(120));
  assert.equal(changes.candidates[0].delta,4);assert.equal(changes.candidates[0].percent,100);
  assert.equal(compare(survey(14,4,8)).status,'insufficient_data');
  assert.equal(compare(older,{...meta,device_id:'F02'}).status,'insufficient_data');
  assert.equal(compare(older,{...meta,calibration_id:'different'}).status,'insufficient_data');
  assert.equal(compare(newer).status,'insufficient_data');
  assert.equal(compare(older.split('\n').slice(0,3).join('\n')).status,'insufficient_data');
  assert.equal(auditField(older+'\n'+newer.split('\n').slice(1).join('\n'),meta).changes.candidates[0].delta,4);
});

test('suggestions follow the actual survey, accept a mapped checkpoint, reject unknown ground and honor spacing',()=>{
  const places=[{name:'Outside the survey',latitude:-3,longitude:10},{name:'Measured street',latitude:22.598292,longitude:113.999961}];
  const {next,sites}=auditField(reference,meta,{places,now:'2026-11-15T00:00:00Z'});
  assert.ok(next.candidates.some(c=>c.label==='Measured street'));
  assert.ok(!next.candidates.some(c=>c.label==='Outside the survey'));
  assert.ok(next.candidates.some(c=>c.kind==='recheck'));
  assert.ok(next.candidates.some(c=>c.kind==='gap'));
  assert.ok(new Set(next.candidates.map(p=>p.score)).size>1);
  next.candidates.forEach((p,i)=>{
    assert.equal(p.rank,i+1);assert.ok(!i||next.candidates[i-1].score>=p.score);
    assert.ok(p.action&&p.reason&&p.label);
    assert.ok(Math.min(...sites.map(s=>distance(s,p)))<=151);
    assert.ok(next.candidates.slice(0,i).every(q=>distance(q,p)>119));
  });
});

test('bounded model comparison retains every row and every site on a 5,000-row upload',()=>{
  const csv=minimal+Array.from({length:5000},(_,i)=>sample(time(i),9+i%6,22+i*.00024)).join('\n');
  const a=auditField(csv);
  assert.equal(a.quality.total,5000);assert.equal(a.sites.length,5000);
  assert.equal(a.validation.sampled,true);assert.equal(a.validation.evaluated_rows,900);
  assert.equal(a.validation.surface.sites,1200);
  assert.equal(a.validation.surface.sampled,true);
  assert.equal(a.validation.eligible,5000);
});

test('cross-check reports genuine withheld predictions and never removes a measurement',()=>{
 const original=auditField(reference,meta)
 const review=original.validation.review
 assert.equal(review.compared,420)
 assert.equal(review.cases.length,0)
 assert.equal(review.examples.length,5)
 for(const row of review.examples){
  const item=original.rows[row.row-2]
  assert.equal(item.status,'eligible')
  assert.equal(item.lux,row.actual)
  assert(row.neighbors>=3&&Number.isFinite(row.ridge)&&Number.isFinite(row.local))
  assert(row.fold>=0&&row.fold<=3)
 }
 // Controlled three-point perturbation in memory only. The row's own model
 // prediction must not depend on the held-out lux value.
 const rows=reference.trim().split(/\r?\n/)
 for(let i=475;i<478;i++){
  const fields=rows[i].split(',')
  fields[10]='5000.123'
  rows[i]=fields.join(',')
 }
 const measured=auditField(rows.join('\n'),meta)
 assert.equal(measured.quality.eligible,original.quality.eligible)
 const finding=measured.validation.review.cases.find(p=>p.row===476)
 assert(finding)
 assert.equal(finding.actual,5000.123)
 assert.equal(finding.direction,'brighter')
 assert.equal(measured.rows[474].status,'eligible')
 const unaltered=review.examples.find(p=>p.row===476)
 assert.equal(finding.ridge,unaltered.ridge)
 assert.equal(finding.local,unaltered.local)
})
test('cross-check abstains on sparse observations',()=>{
 const r=auditField(minimal+sample(time()),meta).validation.review
 assert.equal(r.status,'insufficient_data')
 assert.deepEqual(r.cases,[])
 assert.deepEqual(r.examples,[])
 assert.equal(r.threshold_log,null)
})
