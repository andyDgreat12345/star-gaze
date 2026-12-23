"""Verify immutable block studies and publication on an isolated packaged Mac server."""
import argparse, hashlib, json, os, secrets, socket, subprocess, tempfile, time
from http.cookiejar import CookieJar
from pathlib import Path
from urllib import request, parse, error

pa=argparse.ArgumentParser();pa.add_argument('release',type=Path);release=pa.parse_args().release.resolve()
with socket.socket() as s:
 s.bind(('127.0.0.1',0));port=s.getsockname()[1]
origin=f'http://127.0.0.1:{port}'
def client():return request.build_opener(request.ProxyHandler({}),request.HTTPCookieProcessor(CookieJar()))
def call(c,path,body=None,form=None,expected=200):
 headers={};payload=None
 if body is not None:payload=json.dumps(body).encode();headers={'Origin':origin,'Content-Type':'application/json'}
 if form is not None:payload=parse.urlencode(form).encode();headers={'Origin':origin}
 try:r=c.open(request.Request(origin+path,data=payload,headers=headers),timeout=30)
 except error.HTTPError as ex:r=ex
 data=r.read();assert r.status==expected,(path,r.status,expected,data[:200])
 return json.loads(data) if 'json' in r.headers.get('Content-Type','') else data
def start(env):
 p=subprocess.Popen(['node',release/'server.mjs'],env=env,stdout=subprocess.DEVNULL)
 for _ in range(180):
  try:
   if call(client(),'/healthz')['ready']:return p
  except OSError:pass
  if p.poll() is not None:raise RuntimeError('Test server stopped.')
  time.sleep(.12)
 p.terminate();p.wait();raise RuntimeError('No health response.')
checks=[]
with tempfile.TemporaryDirectory(prefix='stargaze-freeze-') as tmp:
 env={**os.environ,'STAR_GAZE_DATA':tmp,'PORT':str(port),'PUBLIC_ORIGIN':origin,'STAR_GAZE_STORAGE':'embedded'};p=start(env)
 try:
  guest,owner,other,review=[client() for _ in range(4)]
  for user,c in [('collector',owner),('neighbor',other),('verifier',review)]:call(c,'/register',form={'name':user,'password':secrets.token_urlsafe(18)})
  subprocess.run(['node',release/'reviewer.mjs','grant','verifier'],env=env,stdout=subprocess.DEVNULL,check=True)
  path='/api/blocks'
  demo=call(guest,path+'?id=example');sim=call(guest,path+'?id=example&rehearsal=1');f=demo['frozen']
  assert demo['report']['overall']['count']==0 and sim['kind']=='synthetic_rehearsal' and sim['report']['visits'][0]['id']=='C'
  assert sim['lamps'][0]['counts']['missed']==sim['lamps'][0]['counts']['false_alarm']==1
  assert call(guest,path+'?id=example')['digest']==sim['digest'] and call(guest,path)['list']==[]
  checks.append('Public rehearsal reveal is isolated from real reports and the untouched frozen example.')
  source=(release/'data/reference.csv').read_text()
  plan={**f,**f['filters'],**f['acquisition'],**f['matching'],'name':'QA block','dataset':f['campaign']['id'],'checkpoints':[{k:c[k] for k in ['id','kind','label','latitude','longitude']} for c in f['checkpoints']]}
  freeze={'action':'freeze','plan':plan,'request_key':secrets.token_hex(16)}
  call(guest,path,freeze,expected=401);d=call(owner,path,freeze,expected=201);assert d['digest']!=demo['digest']
  assert call(owner,path,freeze)['id']==d['id'];call(owner,path,{**freeze,'plan':{**plan,'name':'Changed'}},expected=409)
  get=path+'?id='+d['id'];call(guest,get,expected=404);call(other,get,expected=404);assert call(other,path)['list']==[]
  checks.append('Account-scoped freeze, idempotent retries, changed-request rejection and private reads.')
  immutable=d['digest']
  def mutation(action,**opts):return {'action':action,'version':d['version'],'id':d['id'],**opts}
  refs=sim['references']
  keys=['checkpoint_id','timestamp','latitude','longitude','lux','meter_id','calibration_ref','height_m','orientation']
  csv=','.join(keys)+'\n'+'\n'.join(','.join(str(r['reading'][k]) for k in keys) for r in refs)
  call(owner,path,mutation('reference',csv=csv,independent=False),expected=400)
  call(other,path,mutation('reference',csv=csv,independent=True),expected=404)
  d=call(owner,path,mutation('reference',csv=csv,independent=True));assert d['report']['overall']['count']==3
  assert call(owner,path,mutation('reference',csv=csv,independent=True))['version']==d['version']
  call(owner,path,mutation('reference',csv=csv.replace('SIMULATED-CAL','changed'),independent=True),expected=400)
  call(owner,path,{**mutation('reference',csv=csv,independent=True),'version':1},expected=409)
  assert call(owner,get)['digest']==immutable and len(call(owner,get)['references'])==3
  checks.append('Independent references import atomically, deduplicate retries and preserve immutable predictions.')
  inspection='/inspection?'+parse.urlencode({'campaign':f['campaign']['id'],'date':f['filters']['date'],'from':20,'to':24,'range':'area'})
  public_page=call(guest,inspection)
  assert b'6.69 lx' in public_page and b'7.16 lx' in public_page and b'Independent accuracy is unverified' in public_page and public_page.count(b'class="number"')==3
  assert b'No eligible outdoor readings' in call(guest,inspection.replace(f['filters']['date'],'2000-01-01'))
  assert b'5.90 lx' in call(guest,inspection.replace('range=area','range=street'))
  call(guest,inspection.replace('from=20','from=99'),expected=400)
  explicit=inspection+'&study='+d['id']
  call(guest,explicit,expected=404);call(other,explicit,expected=404)
  call(owner,explicit.replace('range=area','range=street'),expected=404)
  call(guest,inspection+'&study=example&rehearsal=1',expected=404)
  assert b'3 matched checkpoints' in call(owner,explicit) and b'Private working copy' in call(owner,explicit)
  checks.append('Printed inspection respects selected dates and coverage, private evidence, empty slices and rehearsal isolation.')
  ref_file=get+'&kind=reference&file='+hashlib.sha256(csv.encode()).hexdigest()
  assert call(owner,ref_file)==csv.encode()
  call(other,ref_file,expected=404);call(guest,ref_file,expected=404)
  from datetime import datetime, timezone, timedelta
  t=lambda i:(datetime(2026,8,15,13,tzinfo=timezone.utc)+timedelta(seconds=i*2)).isoformat()
  trace='timestamp,latitude,longitude,lux\n'+'\n'.join(f'{t(i)},22.60156,114.00949,{v}' for i,v in enumerate([1,1,1,12,1,1,1,1,9,9,9,9,1,1,1,12,1,1,1,1]))
  labels='start,end,state\n'+'\n'.join(f'{t(a)},{t(b)},{st}' for a,b,st in [(2,3,'off'),(3,4,'on'),(4,8,'off'),(8,12,'on'),(12,18,'off')])
  d=call(owner,path,mutation('parked',parked=True,sensor_csv=trace,label_csv=labels))
  assert call(owner,path,mutation('parked',parked=True,sensor_csv=trace,label_csv=labels))['version']==d['version']
  originals={'reference':csv,'trace':trace,'labels':labels}
  files=call(owner,get)['files'];assert len(files)==len(originals)
  for file in files:
   contents=originals[file['kind']];assert file['sha']==hashlib.sha256(contents.encode()).hexdigest()
   assert call(owner,get+'&kind='+file['kind']+'&file='+file['sha'])==contents.encode()
  checks.append('All three original evidence CSVs download byte-for-byte for the owner, with idempotent imports and private-only access.')
  private=call(owner,'/api/lab',{'action':'import','name':'private.csv','csv':source,'deviceId':'new-device'},expected=201)
  secret_study=call(owner,path,{**freeze,'request_key':secrets.token_hex(16),'plan':{**plan,'dataset':private['id']}},expected=201)
  assert not secret_study['can_submit']
  call(owner,path,{'action':'submit','id':secret_study['id'],'version':1,'consent':True},expected=400)
  call(owner,'/submit',form={'id':private['id'],'consent':'yes'})
  assert not call(owner,path+'?id='+secret_study['id'])['can_submit']
  call(guest,inspection.replace(f['campaign']['id'],private['id']),expected=404)
  call(review,'/decide',form={'id':private['id'],'decision':'publish'})
  new_get=path+'?id='+secret_study['id'];eligible=call(owner,new_get)
  assert eligible['can_submit'] and eligible['digest']==secret_study['digest']
  call(guest,'/api/lab?action=raw&id='+eligible['public_campaign_id'])
  add=call(owner,path,{'action':'reference','id':eligible['id'],'version':eligible['version'],'independent':True,'csv':csv})
  pending=call(owner,path,{'action':'submit','id':add['id'],'version':add['version'],'consent':True})
  assert pending['state']=='pending' and pending['digest']==eligible['digest']
  call(guest,new_get,expected=404)
  checks.append('Private drives remain ineligible until the precise owner submission is released. The same frozen report can then enter review.')
  call(owner,path,mutation('submit',consent=False),expected=400);d=call(owner,path,mutation('submit',consent=True))
  assert d['state']=='pending' and call(review,get)['can_review'] and call(review,ref_file)==csv.encode()
  call(owner,path,mutation('reference',csv=csv,independent=True),expected=409)
  call(guest,get,expected=404);call(other,path,mutation('approve'),expected=404)
  call(review,path,mutation('decline'));d=call(owner,get);assert d['state']=='private'
  d=call(owner,path,mutation('submit',consent=True));d=call(review,path,mutation('approve'))
  public=call(guest,get);assert public['state']=='published' and public['digest']==immutable
  published_inspection=call(guest,inspection)
  assert b'3 matched checkpoints' in published_inspection and b'SIMULATED-METER' not in published_inspection
  checks.append('The inspection includes matched error when real-study records are published; test fixtures stay on the disposable server.')
  assert 'files' not in public;call(guest,ref_file,expected=404);call(review,ref_file,expected=404)
  assert all('meter_id' not in r['reading'] and 'calibration_ref' not in r['reading'] for r in public['references'])
  checks.append('Consent, reviewer return and approval, post-submit lock and public evidence redaction.')
  p.terminate();p.wait(timeout=25);p=start(env)
  assert call(guest,get)['digest']==immutable and call(owner,get)['report']['overall']['count']==3
  assert call(owner,ref_file)==csv.encode()
  assert len(call(guest,path)['list'])==1 and len(call(owner,path)['list'])==2
  checks.append('Reports, visibility and scored independent readings survive a server restart.')
 finally:p.terminate();p.wait(timeout=25)
print(json.dumps({'passed':True,'scope':'Disposable accounts and synthetic check readings. No writes to live records.','checks':checks},indent=2))
