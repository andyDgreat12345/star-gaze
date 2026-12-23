"""Exercise the packaged testing endpoints on an isolated, disposable embedded server."""
import argparse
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
checks=[]

with socket.socket() as sock:
    sock.bind(('127.0.0.1',0))
    base='http://127.0.0.1:'+str(sock.getsockname()[1])


def check(name,ok):
    if not ok:raise AssertionError(name)
    checks.append(name)


def client():
    return request.build_opener(request.ProxyHandler({}),request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def send(c,path,*,j=None,form=None,body=None,key=None):
    headers={}
    if form is not None:
        body=parse.urlencode(form).encode()
        headers.update({'Origin':base,'Content-Type':'application/x-www-form-urlencoded'})
    if j is not None:
        body=json.dumps(j).encode()
        headers.update({'Origin':base,'Content-Type':'application/json'})
    if key:
        headers['Authorization']='Bearer '+key
        if body is not None:headers['Content-Type']='text/csv'
    req=request.Request(base+path,headers=headers,data=body)
    try:
        with c.open(req,timeout=40) as r:return r.status,r.read(),r.headers
    except error.HTTPError as e:return e.code,e.read(),e.headers


def get(c,path,**kw):
    status,data,h=send(c,path,**kw)
    if status not in (200,201):raise AssertionError(f'{path.split("?")[0]} returned HTTP {status}')
    return json.loads(data)


def start(folder):
    env={**os.environ,'PORT':base.split(':')[-1],'PUBLIC_ORIGIN':base,'STAR_GAZE_STORAGE':'embedded',
         'STAR_GAZE_DATA':str(folder),'STAR_GAZE_PREVIEW_OPEN':'0'}
    p=subprocess.Popen(['node',str(app/'server.mjs')],env=env,stdout=subprocess.DEVNULL)
    try:
        for _ in range(220):
            if p.poll() is not None:raise AssertionError('Unexpected server exit')
            try:
                if send(client(),'/healthz')[0]==200:return p
            except OSError:pass
            time.sleep(.15)
        raise AssertionError('Timed out waiting for server')
    except BaseException:
        p.terminate();p.wait(timeout=30)
        raise


def stop(p):
    if p.poll() is None:
        p.terminate()
        p.wait(timeout=30)


testing='/api/testing'
session='/api/session'
lab='/api/lab'
def details(id,prev=None):
    return testing+'?id='+id+('&previous='+prev if prev else '')


def private(c):
    return [s['id'] for s in get(c,testing)['surveys'] if s['access']=='Private']


def survey(text,name='test.csv',device='test-sensor-A',cal=None):
    return {'action':'import','name':name,'csv':text,'deviceId':device,'utcOffset':8,'calibrationId':cal}


def repeat(day,value,hour=21,minutes=(0,1,2)):
    return 'timestamp,latitude,longitude,lux\n'+''.join(
        f'2026-08-{day:02} {hour:02}:{minute:02}:00,22.554,114.045,{value}\n' for minute in minutes)


def saved(folder,id):
    # This is a read-only connection to the test's own fresh database.
    with sqlite3.connect((folder/'accounts.sqlite').as_uri()+'?mode=ro',uri=True) as store:
        record=store.execute('SELECT body FROM upload_reports WHERE dataset=?',(id,)).fetchone()
    return json.loads(record[0]) if record else {}


with TemporaryDirectory(prefix='stargaze-testing-api-') as tmp:
    folder=Path(tmp)
    p=start(folder)
    try:
        visitor,owner,other=client(),client(),client()
        status,raw,headers=send(visitor,testing)
        public=json.loads(raw)
        check('Public index is read-only and includes only published surveys',
              status==200 and public['account'] is None and not public['reviewer'] and public['surveys'] and
              all(d['access']=='Published' for d in public['surveys']))
        check('Survey names and session state cannot be cached', 'no-store' in headers['Cache-Control'] and 'private' in ','.join(headers.get_all('Cache-Control')))
        check('Public list omits row details and owner identifiers',
              all(not set(item).intersection({'raw_csv','owner_id','audit','rows'}) for item in public['surveys']))
        seed=next(d for d in public['surveys'] if d['name']=='star_eye_data 11.csv')
        public_result=get(visitor,details(seed['id']))
        reference=public_result['audit']
        check('Real survey audit has the expected quality counts',
              [reference['quality'][k] for k in ('total','mapped','eligible','excluded','transients','sites')]==[567,508,460,85,22,309])
        check('Real survey reports held-out comparisons and spatial validation',
              reference['validation']['tested']==420 and reference['validation']['surface']['tested']==296 and
              6.68<reference['validation']['surface']['mae_lux']<6.70)
        check('Anomalies point to retained source rows',len(reference['anomalies'])==25 and
              all(reference['rows'][v['id']-2]['status']=='eligible' for v in reference['anomalies']))
        ranked=reference['next']['candidates']
        check('New locations are ranked and include an explanation, action and coordinates',
              bool(ranked) and all(c['rank']==i+1 and c['reason'] and c['action'] and
              abs(c['latitude'])<=90 and abs(c['longitude'])<=180 for i,c in enumerate(ranked))
              and all(a['score']>=b['score'] for a,b in zip(ranked,ranked[1:])))
        check('The curated Shenzhen survey includes mapped street candidates',any(c['kind']=='checkpoint' for c in ranked))
        check('Unknown survey unavailable',send(visitor,details('a'*64))[0]==404)
        check('Signed-out CSV import blocked',send(visitor,lab,j=survey(repeat(14,4)))[0]==401)
        password=secrets.token_urlsafe(24)
        credentials={'name':'tester','password':password}
        check('Invalid login rejected',send(visitor,session,form={**credentials,'action':'login'})[0]==400)
        signed=get(owner,session,form={**credentials,'action':'register'})
        check('Session API creates a contributor',signed['signedIn'] and get(owner,testing)['account']=='tester')
        get(other,session,form={'action':'register','name':'other','password':secrets.token_urlsafe(24)})
        check('New private account starts empty',private(owner)==private(other)==[])
        check('Rejected CSV is not listed',
              send(owner,lab,j=survey('timestamp,latitude,longitude\n2026-08-14 20:30:00,22,114'))[0]==400 and not private(owner))
        upload=survey(source.decode(),'enclosed field run.csv','meter-42')
        res=get(owner,lab,j=upload)
        id=res['id']
        stored=saved(folder,id)
        check('Full audit persisted automatically before any survey report was requested',
              res['automatic']['status']=='ready' and stored.get('audit',{}).get('quality',{}).get('eligible')==460)
        status,body,h=send(owner,details(id))
        details_web=json.loads(body)
        check('Saved audit is exactly the one returned to the uploader',
              status==200 and details_web['audit']==stored['audit'] and details_web['generated']==stored['created_at'] and 'no-store' in h['Cache-Control'])
        check('Testing list updates without a server restart',private(owner)==[id] and details_web['survey']['deviceId']=='meter-42')
        check('New field data are private',id!=seed['id'] and id not in private(other) and
              send(visitor,details(id))[0]==send(other,details(id))[0]==404)
        check('Public CSV catalog unchanged after a private upload',get(visitor,testing)==public)
        check('Saved campaign is byte-for-byte recoverable by the owner',
              send(owner,lab+'?action=raw&id='+id)[1]==source)
        check('Reupload preserves generation time and original dataset',
              get(owner,lab,j=upload)['alreadyImported'] and get(owner,details(id))==details_web and private(owner)==[id])
        check('Older report view and testing dashboard share the same saved analysis',
              get(owner,lab+'?action=survey-report&dataset='+id)['report']['audit']==stored['audit'])
        check('A different owner cannot infer results through previous-survey comparison',
              send(other,details(seed['id'],id))[0]==send(visitor,details(seed['id'],id))[0]==400)
        check('Comparison with the same survey is not accepted',send(owner,details(id,id))[0]==400)
        sample=('timestamp,latitude,longitude,lux,status\n'
                '2026-08-15 20:15:00,22.55,114.04,0,OK\n'
                '2026-08-15 20:15:00,22.55,114.04,0,OK\n'
                '2026-08-15 20:15:01,22.55,114.04,48,POSSIBLE_SATURATION\n'
                '2026-08-15 20:15:02,,,5,OK\n'
                '2026-08-15 20:15:03,22.56,114.04,2,SENSOR_ERROR\n')
        mixed=get(owner,lab,j=survey(sample,'mixed.csv'))['id']
        audit=get(owner,details(mixed))['audit']
        check('Quality review retains zero lux and explains duplicates, GPS loss, saturation and sensor errors',
              audit['quality']['eligible']==1 and audit['quality']['duplicates']==1 and audit['quality']['excluded']==3 and
              audit['sites'][0]['value']==0 and audit['rows'][1]['duplicateOf']==2 and
              {'device_status_POSSIBLE_SATURATION','missing_or_invalid_gps','sensor_failure'}<=set(i['code'] for i in audit['issues']))
        check('Exclusion details and actions survive persistence',all(i['label'] and i['action'] for i in audit['issues']))
        bad=get(owner,lab,j=survey('timestamp,latitude,longitude,lux\n2026-08-15 20:15:01,,,31\n','no-gps.csv'))['id']
        blocked=get(owner,details(bad))['audit']
        check('No usable survey produces no estimated route, validation or fieldwork targets',
              blocked['quality']['eligible']==0 and not blocked['sites'] and not blocked['next']['candidates'] and
              blocked['validation']['status']=='insufficient_data')
        before=get(owner,lab,j=survey(repeat(14,4),'earlier.csv'))['id']
        after=get(owner,lab,j=survey(repeat(15,8),'later.csv'))['id']
        standalone=get(owner,details(after))
        comparison=get(owner,details(after,before))
        delta=comparison['audit']['changes']
        check('Previous-survey comparison matches one device, clock window and 100 m cell',
              comparison['previous']==before and delta['status']=='screened' and delta['comparable_cells']==1 and
              delta['dateA']=='2026-08-14' and delta['dateB']=='2026-08-15' and delta['hourStart']==20)
        check('Known three-minute synthetic repeat returns the exact candidate delta',
              len(delta['candidates'])==1 and delta['candidates'][0]['delta']==4 and delta['candidates'][0]['percent']==100)
        check('Comparison does not alter the cached independent report',
              standalone['audit']['changes']['status']=='insufficient_data' and get(owner,details(after))==standalone)
        for label,prior in [('wrong meter',survey(repeat(14,4),device='test-sensor-B')),
                            ('wrong calibration',survey(repeat(14,4),cal='lab-reference')),
                            ('wrong clock window',survey(repeat(14,4,17))),
                            ('insufficient minutes',survey(repeat(14,4,minutes=(0,1))))]:
            pid=get(owner,lab,j=prior)['id']
            changes=get(owner,details(after,pid))['audit']['changes']
            check('Comparison handles '+label,changes['status']=='insufficient_data' and changes['reason'] and not changes['candidates'])
        device=get(owner,'/api/device',j={'action':'create','name':'meter for testing','mounting':'stationary'})
        token=device['token']
        feed=get(visitor,'/api/device/upload?name=drive.csv',body=repeat(16,10).encode(),key=token)
        did=feed['id']
        check('Meter delivery is analyzed before opening the dashboard',saved(folder,did)['audit']['quality']['eligible']==3)
        check('New device campaign appears at the top of the owner’s test list',
              private(owner)[0]==did and get(owner,'/api/device')['devices'][0]['lastDataset']==did)
        document=get(owner,details(did))
        check('Device audit carries the correct meter identity and lux summary',
              document['survey']['deviceId']==device['device']['id'] and document['audit']['environment']['lux']['median']==10)
        check('Upload key grants no dashboard read access',
              send(visitor,details(did),key=token)[0]==404 and get(visitor,testing,key=token)==public)
        check('Meter survey not exposed to other accounts',send(other,details(did))[0]==404 and not private(other))
        retry=get(visitor,'/api/device/upload?name=retry.csv',body=repeat(16,10).encode(),key=token)
        check('Device retries do not create another audit',retry['id']==did and retry['alreadyImported'] and get(owner,details(did))==document)
        recent=get(visitor,'/api/device/upload',body=repeat(17,15).encode(),key=token)['id']
        pair=get(owner,details(recent,did))['audit']['changes']
        check('Two meter deliveries support a new comparison',pair['status']=='screened' and pair['candidates'][0]['delta']==5)
        check('Different device origins cannot be compared as one meter',
              get(owner,details(recent,after))['audit']['changes']['status']=='insufficient_data')
        names=private(owner)
        stop(p)
        p=start(folder)
        check('Restart retains test index and session',private(owner)==names and get(owner,testing)['account']=='tester')
        check('Restart returns the identical web and meter audit documents',get(owner,details(id))==details_web and get(owner,details(did))==document)
        check('Saved surveys still support comparisons after restart',get(owner,details(after,before))==comparison)
        check('Logout removes dashboard access',not get(owner,session,form={'action':'logout'})['signedIn'] and
              get(owner,testing)==public and send(owner,details(id))[0]==404)
        check('Logging in restores only the contributor’s private library',get(owner,session,form={**credentials,'action':'login'})['signedIn'] and
              private(owner)==names and get(owner,details(id))==details_web and not private(other))
    finally:
        stop(p)
print(json.dumps({'passed':True,'scope':'Isolated disposable local server. Real 567-row survey and synthetic comparison records. Meter delivery simulated over HTTP.','checks':checks},indent=2))
