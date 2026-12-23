"""Test a fresh copy of the packaged device API with private disposable accounts."""
import argparse
import concurrent.futures
import hashlib
import http.cookiejar
import json
import os
from pathlib import Path
import secrets
import socket
import sqlite3
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib import error,parse,request

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('release',type=Path)
app=parser.parse_args().release.resolve()
source=(app/'data/reference.csv').read_bytes()
with socket.socket() as probe:
    probe.bind(('127.0.0.1',0))
    port=probe.getsockname()[1]
base='http://127.0.0.1:'+str(port)
public='/api/device'
upload=public+'/upload'
checks=[]
def check(label,passed):
    if not passed:raise AssertionError(label)
    checks.append(label)
def client():
    return request.build_opener(request.ProxyHandler({}),request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def send(c,path,token=None,j=None,form=None,raw=None,mime='text/csv',origin=None):
    h={}
    if j is not None:
        raw=json.dumps(j).encode()
        mime='application/json'
        if origin is None:origin=base
    if form is not None:
        raw=parse.urlencode(form).encode()
        mime='application/x-www-form-urlencoded'
        origin=base
    if raw is not None:h['Content-Type']=mime
    if origin:h['Origin']=origin
    if token:h['Authorization']='Bearer '+token
    try:
        with c.open(request.Request(base+path,headers=h,data=raw),timeout=40) as resp:
            return resp.status,resp.read(),resp.headers
    except error.HTTPError as e:return e.code,e.read(),e.headers
def read(c,path,**kwargs):
    status,data,_=send(c,path,**kwargs)
    if status not in (200,201):raise ValueError('Unexpected HTTP '+str(status)+' for '+path.split('?')[0])
    return json.loads(data)
def launch(env):
    proc=subprocess.Popen(['node',str(app/'server.mjs')],env=env,stdout=subprocess.DEVNULL)
    try:
        for n in range(220):
            if proc.poll() is not None:raise AssertionError('Early server exit.')
            try:
                if send(client(),'/healthz')[0]==200:return proc
            except OSError:pass
            time.sleep(.15)
        raise AssertionError('Timed out waiting for service')
    except BaseException:
        proc.terminate()
        proc.wait(timeout=30)
        raise

with TemporaryDirectory(prefix='stargaze-device-test-') as tmp:
    env={**os.environ,'STAR_GAZE_DATA':tmp,'STAR_GAZE_STORAGE':'embedded','PORT':str(port),
         'STAR_GAZE_PREVIEW_OPEN':'0','PUBLIC_ORIGIN':base}
    p=launch(env)
    try:
        visitor,owner,other=client(),client(),client()
        check('Fresh server rejects an unregistered key',send(visitor,upload,'sgu_'+secrets.token_urlsafe(32),raw=source)[0]==401)
        check('Public visitor cannot list devices',send(visitor,public)[0]==401)
        new={'action':'create','name':'Survey meter 01','mounting':'roof'}
        check('Public visitor cannot issue keys',send(visitor,public,j=new)[0]==401)
        for c,name in [(owner,'tester'),(other,'neighbor')]:
            check('Disposable contributor '+name,send(c,'/register',form={'name':name,'password':secrets.token_urlsafe(22)})[0]==200)
        check('Cross-origin device creation denied',send(owner,public,j=new,origin='https://example.invalid')[0]==403)
        check('Device name required',send(owner,public,j={'action':'create'})[0]==400)
        status,raw,headers=send(owner,public,j=new)
        check('Private device registration and non-cacheable response',status==201 and 'no-store' in headers.get('Cache-Control',''))
        issued=json.loads(raw)
        token=issued['token']
        device=issued['device']
        check('Fresh upload key returned once',len(token)==47 and token.startswith('sgu_') and device['active'] and not device['lastDataset'])
        listing=read(owner,public)
        check('Owner listing omits key and digest',listing['devices']==[device] and token not in json.dumps(listing) and hashlib.sha256(token.encode()).hexdigest() not in json.dumps(listing))
        check('Other contributor cannot list another device',read(other,public)['devices']==[])
        check('Key alone cannot access management',send(visitor,public,token)[0]==401)
        check('Cookie alone cannot deliver device batches',send(owner,upload,raw=source)[0]==401)
        check('GET cannot ingest sensor data',send(visitor,upload,token)[0]==405)
        check('Cross-origin device submission denied',send(visitor,upload,token,raw=source,origin='https://example.invalid')[0]==403)
        check('Incorrect content type rejected',send(visitor,upload,token,raw=source,mime='text/plain')[0]==415)
        check('Owner override rejected',send(visitor,upload+'?owner=stargaze-reference',token,raw=source)[0]==400)
        check('Invalid UTC offset rejected',send(visitor,upload+'?utcOffset=15',token,raw=source)[0]==400)
        check('Invalid filename rejected',send(visitor,upload+'?name=..%2Ffile.csv',token,raw=source)[0]==400)
        check('Missing lux column rejected',send(visitor,upload,token,raw=b'timestamp,latitude,longitude\n2026-01-01T00:00:00,22,114')[0]==422)
        check('Invalid recording rejected',send(visitor,upload,token,raw=b'timestamp,latitude,longitude,lux\nwrong,22,114,none')[0]==422)
        check('Mismatched fields rejected',send(visitor,upload,token,raw=b'timestamp,latitude,longitude,lux\n2026-08-15 22:30:15,22,114,4,5')[0]==422)
        check('Broken header rejected',send(visitor,upload,token,raw=b'timestamp,latitude,longitude,lux,"notes\n2026-08-15 22:30:15,22,114,4,value"')[0]==422)
        check('Invalid UTF-8 rejected',send(visitor,upload,token,raw=b'timestamp,latitude,longitude,lux,notes\n2026-08-15 22:30:15,22,114,4,\xff')[0]==422)
        check('Oversized CSV rejected',send(visitor,upload,token,raw=b'z'*1500001)[0]==413)
        check('Rejected imports leave device empty',read(owner,public)['devices'][0]['lastUploadAt'] is None)
        status,result,_=send(visitor,upload+'?name=futian.csv',token,raw=source)
        check('Valid device delivery without a browser or Origin',status==201)
        receipt=json.loads(result)
        dataset=receipt['id']
        check('Automatic survey analysis runs on import',receipt['automatic']['status']=='ready' and receipt['rows']==567 and receipt['mapped']==508 and not receipt['alreadyImported'])
        report='/api/lab?action=survey-report&dataset='+dataset
        download='/api/lab?action=raw&id='+dataset
        check('Byte-exact owner download',send(owner,download)[1]==source)
        check('Key cannot read the batch it sent',send(visitor,download,token)[0]==404)
        check('Visitor and second contributor cannot read survey',send(visitor,report)[0]==send(other,report)[0]==404)
        check('Quality exclusions saved in survey report',read(owner,report)['report']['quality']['eligible']==460)
        who=read(owner,public)['devices'][0]
        check('Device shows latest uploaded dataset',who['lastDataset']==dataset and who['lastUploadAt'])
        retry=read(visitor,upload+'?name=renamed.csv&utcOffset=8',token=token,raw=source)
        check('Renamed retry reuses campaign',retry['alreadyImported'] and retry['id']==dataset and retry['rows']==567)
        row=next(d for d in read(owner,'/api/lab?action=datasets')['datasets'] if d['id']==dataset)
        check('Owner-bound device identity and original filename persisted',row['device_id']==device['id'] and row['name']=='futian.csv' and row['source_type']=='field_sensor')
        with sqlite3.connect('file:'+str(Path(tmp)/'accounts.sqlite')+'?mode=ro',uri=True) as db:
            found=db.execute('SELECT token_hash FROM device_upload_keys WHERE id=?',(device['id'],)).fetchone()
            check('Only a token digest is persisted',found==(hashlib.sha256(token.encode()).hexdigest(),) and all(token.encode() not in f.read_bytes() for f in Path(tmp).glob('accounts.sqlite*')))
        another=read(owner,public,j=new)
        check('Second sensor receives distinct identity',another['device']['id']!=device['id'] and another['token']!=token)
        p.terminate()
        p.wait(timeout=30)
        p=launch(env)
        check('Restart retains device and delivery receipt',read(owner,public)['devices'][1]==who)
        payload=b'timestamp,latitude,longitude,lux\n2026-08-16 21:45:00,22.56,114.04,10.21\n2026-08-16 21:45:02,,,3.3\n'
        def submit(k):
            return send(client(),upload+'?name=repeat'+str(k)+'.csv',token,raw=payload)
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            calls=list(pool.map(submit,range(2)))
        items=[json.loads(reply[1]) for reply in calls]
        check('Concurrent retries persist exactly one survey',sorted([r[0] for r in calls])==[200,201] and len(set(d['id'] for d in items))==1)
        check('Missing GPS retained and flagged',items[0]['rows']==2 and items[0]['mapped']==1 and read(owner,'/api/lab?action=survey-report&dataset='+items[0]['id'])['report']['quality']['excluded']==1)
        fresh=read(visitor,upload,token=another['token'],raw=payload)
        check('Same payload on another sensor keeps distinct campaign',fresh['id']!=items[0]['id'])
        check('Stale retry cannot replace latest survey',read(visitor,upload,token=token,raw=source)['alreadyImported'] and read(owner,public)['devices'][1]['lastDataset']==items[0]['id'])
        rev={'action':'revoke','id':device['id']}
        check('Cannot revoke a different account’s sensor',send(other,public,j=rev)[0]==404)
        check('Owner can revoke device',read(owner,public,j=rev)['revoked'] and not read(owner,public)['devices'][1]['active'])
        check('Revocation blocks new deliveries',send(visitor,upload,token,raw=source)[0]==401)
        check('Revocation preserves private records',send(owner,download)[1]==source)
        check('Other device remains active',read(visitor,upload,token=another['token'],raw=payload)['alreadyImported'])
        check('Public library unchanged',len(read(visitor,'/api/lab?action=datasets')['datasets'])==5)
        check('Guide available',send(visitor,'/device-guide.txt')[0]==200)
    finally:
        if p.poll() is None:p.terminate();p.wait(timeout=30)
print(json.dumps({'passed':True,'scope':'Direct HTTP simulation, disposable local database, no physical meter or public network.','checks':checks},indent=2))
