"""Exercise the packaged Mac server through its HTTP endpoints, using a disposable database."""
import argparse, concurrent.futures, contextlib, hashlib, http.cookiejar, json, os, pathlib, secrets, socket, subprocess, tempfile, time
import sqlite3
import urllib.request as req, urllib.parse as url, urllib.error as err
parser=argparse.ArgumentParser()
parser.add_argument('release',type=pathlib.Path)
args=parser.parse_args();root=args.release.resolve()
with socket.socket() as s:
 s.bind(('127.0.0.1',0));port=s.getsockname()[1]
base=f'http://127.0.0.1:{port}'
records=[]
def check(name,condition):
 if not condition:raise AssertionError(name)
 records.append(name)
def client():
 return req.build_opener(req.ProxyHandler({}),req.HTTPCookieProcessor(http.cookiejar.CookieJar()))
def call(c,path,form=None,j=None):
 h={};body=None
 if form is not None: body=url.urlencode(form).encode();h['Origin']=base
 if j is not None: body=json.dumps(j).encode();h.update({'Content-Type':'application/json','Origin':base})
 try:
  with c.open(req.Request(base+path,data=body,headers=h),timeout=35) as r:return r.status,r.read()
 except err.HTTPError as e:return e.code,e.read()
def data(c,path,**kwargs):
 status,content=call(c,path,**kwargs)
 if status not in (200,201):raise ValueError((status,content[:300]))
 return json.loads(content)
source=(root/'data/reference.csv').read_bytes()
def start(env):
 p=subprocess.Popen(['node',str(root/'server.mjs')],env=env,stdout=subprocess.DEVNULL)
 try:
  for _ in range(160):
   if p.poll() is not None:raise AssertionError('Startup failed')
   try:
    if call(client(),'/healthz')[0]==200:return p
   except OSError:pass
   time.sleep(.15)
  raise AssertionError('No health response')
 except BaseException:p.terminate();p.wait();raise
with tempfile.TemporaryDirectory(prefix='stargaze-acceptance-') as tmp:
 env={**os.environ,'STAR_GAZE_DATA':tmp,'STAR_GAZE_STORAGE':'embedded','PORT':str(port),'PUBLIC_ORIGIN':base}
 p=start(env)
 try:
  public,owner,reviewer,other=[client() for _ in range(4)]
  credentials={}
  for name,c in [('observer',owner),('reviewer',reviewer),('privateuser',other)]:
   credentials[name]=secrets.token_urlsafe(20)
   check(name+' can register through public form',call(c,'/register',form={'name':name,'password':credentials[name]})[0]==200)
  subprocess.run(['node',str(root/'reviewer.mjs'),'grant','reviewer'],env=env,check=True,stdout=subprocess.DEVNULL)
  before=data(public,'/api/lab?action=snapshot')
  check('Public catalog has five seed files and 1926 unique readings',len(before['datasets'])==5 and before['quality']['unique']==1926)
  for path in ['/lab.js','/lab.css','/leaflet.css','/leaflet.js','/account','/']:
   check('Public HTTP '+path,call(public,path)[0]==200)
  for page in ['/','/city','/city?sample=5']:
   with public.open(base+page,timeout=10) as response:
    check('3D page with local assets and UTF-8 '+page,response.getheader('Content-Type')=='text/html;charset=utf-8' and "connect-src 'self' blob:" in response.getheader('Content-Security-Policy','') and response.read()==(root/'city.html').read_bytes())
  for asset,mime in [('city.js','text/javascript'),('city.css','text/css')]:
   with public.open(base+'/'+asset,timeout=10) as response:
    check('Exact 3D asset and MIME type '+asset,response.getheader('Content-Type').split(';')[0]==mime and response.read()==(root/'public'/asset).read_bytes())
  for page in ['/map','/?extent=field','/?campaign=abc','/data','/recommendations','/analysis','/official-data','/model']:
   status,markup=call(public,page)
   check('Classic lab accessible '+page,status==200 and b'/lab.js' in markup and b'data-account="no"' in markup)
  check('Verification stays separate',b'/verify.js' in call(public,'/verify')[1])
  check('Signed-in lab retains upload permission',b'data-account="yes"' in call(owner,'/map')[1])
  check('Classic map links to the 3D streets page',b'/city' in call(public,'/lab.js')[1])
  upload={'action':'import','name':'star_eye_data 11.csv','csv':source.decode(),'deviceId':'star-eye-legacy','utcOffset':8}
  check('Anonymous writes require an account',call(public,'/api/lab',j=upload)[0]==401)
  d=data(owner,'/api/lab',j=upload);id=d['id']
  check('Contributor imports 567 rows, including 508 geotagged rows',d['rows']==567 and d['mapped']==508)
  with sqlite3.connect('file:'+str(pathlib.Path(tmp)/'accounts.sqlite')+'?mode=ro',uri=True) as store:
   cached=json.loads(store.execute('SELECT body FROM upload_reports WHERE dataset=?',(id,)).fetchone()[0])
  check('Automatic analysis saved before any report read',cached['quality']=={'unique':567,'eligible':460,'transients':22,'excluded':85} and d['automatic']['default_date']=='2026-08-15' and d['automatic']['hour_start']==20)
  auto='/api/lab?action=survey-report&date=2026-08-15&hourStart=20&hourEnd=24&dataset='+id
  first=data(owner,auto);places=first['places']
  check('Saved field surface and tagged candidates derive from the upload',len(cached['surface']['sampled_cells'])==309 and len(places['candidates'])>0 and all(c['osm'].startswith(('node/','way/')) for c in places['candidates']))
  check('Other people cannot read private upload analysis',call(public,auto)[0]==call(other,auto)[0]==404)
  check('Wrong time window yields no checkpoint markers',data(owner,auto.replace('2026-08-15','2026-08-20'))['places']['candidates']==[])
  check('Repeated uploads reuse one persisted analysis',data(owner,'/api/lab',j=upload)['alreadyImported'] and data(owner,auto)['report']['created_at']==cached['created_at'])
  check('Another contributor cannot retrieve the private original',call(other,'/api/lab?action=raw&id='+id)[0]==404)
  check('Public cannot retrieve private file',call(public,'/api/lab?action=raw&id='+id)[0]==404)
  check('Publication consent is required',call(owner,'/submit',form={'id':id})[0]==400)
  check('Contributor submits the original for review',call(owner,'/submit',form={'id':id,'consent':'yes'})[0]==200)
  check('Non-reviewer cannot publish',call(other,'/decide',form={'id':id,'decision':'publish'})[0]==403)
  check('Reviewer can inspect authorized original bytes',call(reviewer,'/review-file?id='+id)==(200,source))
  check('Reviewer can approve and remove a pending item',call(reviewer,'/decide',form={'id':id,'decision':'publish'})[0]==200 and ('name="id" value="'+id+'"').encode() not in call(reviewer,'/review')[1])
  check('Repeated release of existing field file is idempotent',len(data(public,'/api/lab?action=datasets')['datasets'])==5)
  extra={'action':'import','name':'acceptance-only.csv','csv':'timestamp,latitude,longitude,lux\n2026-08-15T21:38:58+08:00,22.599,114.009,7.7'}
  fresh=data(owner,'/api/lab',j=extra)['id']
  call(owner,'/submit',form={'id':fresh,'consent':'yes'})
  check('Unpublished new campaign is absent for a visitor',len(data(public,'/api/lab?action=datasets')['datasets'])==5)
  check('Approval adds a new campaign through the review form',call(reviewer,'/decide',form={'id':fresh,'decision':'publish'})[0]==200)
  after=data(public,'/api/lab?action=snapshot')
  released=next(x for x in after['datasets'] if x['name']==extra['name'])
  check('Reviewer release has its own public automatic report',data(public,'/api/lab?action=survey-report&dataset='+released['id'])['report']['dataset']==released['id'])
  check('Public can download the new approved CSV and see its measurement',call(public,'/api/lab?action=raw&id='+released['id'])==(200,extra['csv'].encode()) and after['quality']['unique']==1927)
  with sqlite3.connect('file:'+str(root/'public/downloads/StarGaze-street-context.sqlite')+'?mode=ro',uri=True) as osm:
   entries=osm.execute("select coords,tags from feature where osm like 'node/%' and json_extract(tags,'$.entrance') in ('main','yes')").fetchall()
   coords=next(json.loads(c)[0] for c,t in entries if not set(json.loads(t)).intersection({'level','indoor','access','foot','location','tunnel'}))
  def drive(date,value,longitude=coords[0],latitude=coords[1]):
   csv='timestamp,latitude,longitude,lux\n'+'\n'.join(f'{date}T21:0{i}:00+08:00,{latitude},{longitude},{value}' for i in range(3))
   return data(owner,'/api/lab',j={'action':'import','name':'synthetic-'+date+'.csv','csv':csv,'deviceId':'isolated-test-meter'})
  d1=drive('2026-09-01',1);d2=drive('2026-09-02',4)
  repeat=data(owner,'/api/lab?action=survey-report&dataset='+d2['id'])['report']
  check('Synthetic drive at a real tagged door yields an entrance candidate with its source ID',any(p['kind']=='Entrance' and p['osm'].startswith('node/') for p in repeat['places']['candidates']))
  check('New upload automatically compares eligible evening visits from the same device',repeat['changes']['comparable_cells']==1 and repeat['changes']['candidates'][0]['delta']==3)
  outside=drive('2026-09-03',4,-122.42,37.77)
  distant=data(owner,'/api/lab?action=survey-report&dataset='+outside['id'])['report']
  check('Outside the index a usable light report returns zero tagged places',distant['quality']['eligible']==3 and distant['places']['covered_sites']==0 and not distant['places']['candidates'])
  call(owner,'/submit',form={'id':d2['id'],'consent':'yes'});call(reviewer,'/decide',form={'id':d2['id'],'decision':'publish'})
  pub2=next(x for x in data(public,'/api/lab?action=datasets')['datasets'] if x['name']=='synthetic-2026-09-02.csv')
  check('Public release recalculates change evidence without the private comparison night',not data(public,'/api/lab?action=survey-report&dataset='+pub2['id'])['report']['changes']['comparable_cells'])
  exp=data(owner,'/api/lab',j={'action':'analyze','filters':{'date':'2026-08-15','hourStart':20,'hourEnd':24}})
  check('Model evaluates a held-out sample and stores private results',exp['report']['validation']['tested']>0 and data(public,'/api/lab?action=runs')['runs']==[])
  check('Official numeric satellite respects the period and quality flags',data(public,'/api/lab?action=satellite&date=2026-08-15')['night']['summary']['accepted']==16)
  gov=data(public,'/api/lab?action=government&date=2026-08-15')
  check('Weather feeds and Shenzhen access status distinguish data availability',len(gov['power']['hourly'])>=24 and gov['shenzhen']['status']=='access_required')
  bulletin=gov['municipal_bulletin']
  check('Shenzhen annual and summer intensities retain municipal attribution and year',bulletin['observation_year']==2025 and [r['year_2025'] for r in bulletin['periods']]==[0.75,0.30] and bulletin['source_url'].startswith('https://weather.sz.gov.cn/'))
  insights=data(public,'/api/lab?action=insights&date=2026-08-15&hourStart=20&hourEnd=24')
  check('Fieldwork and change modules process the released dataset',len(insights['next']['candidates'])==10 and 'status' in insights['changes'])
  p.terminate();p.wait(timeout=20)
  # Simulate a power loss after the measurement was committed but before its report was saved.
  with sqlite3.connect(pathlib.Path(tmp)/'accounts.sqlite') as store:
   dataset=outside['id'];who=store.execute('SELECT owner FROM upload_reports WHERE dataset=?',(dataset,)).fetchone()[0]
   store.execute('DELETE FROM upload_reports WHERE dataset=?',(dataset,))
   store.execute('INSERT INTO survey_import_work VALUES(?,?,?)',(who,dataset,int(time.time()*1000)))
  p=start(env)
  with sqlite3.connect(pathlib.Path(tmp)/'accounts.sqlite') as store:
   check('Restart recovers interrupted analysis with no report request',store.execute('SELECT count(*) FROM upload_reports WHERE dataset=?',(dataset,)).fetchone()[0]==1 and store.execute('SELECT count(*) FROM survey_import_work WHERE dataset=?',(dataset,)).fetchone()[0]==0)
  check('The upload analysis survives restart',data(owner,auto)['report']['created_at']==cached['created_at'])
  check('Private account and public release survive service restart',call(owner,'/api/lab?action=raw&id='+id)==(200,source) and len(data(public,'/api/lab?action=datasets')['datasets'])==7)
  check('Sign out closes the private session',call(owner,'/logout',form={})[0]==200 and call(owner,'/api/lab?action=raw&id='+id)[0]==404)
  check('Returning contributor signs in and retrieves the same private CSV',call(owner,'/login',form={'name':'observer','password':credentials['observer']})[0]==200 and call(owner,'/api/lab?action=raw&id='+id)==(200,source))
  declined=data(other,'/api/lab',j={**extra,'name':'decline-only.csv'})['id']
  call(other,'/submit',form={'id':declined,'consent':'yes'})
  check('A declined original stays private',call(reviewer,'/decide',form={'id':declined,'decision':'decline'})[0]==200 and call(other,'/api/lab?action=raw&id='+declined)[0]==200 and call(public,'/api/lab?action=raw&id='+declined)[0]==404 and len(data(public,'/api/lab?action=datasets')['datasets'])==7)
 finally:
  p.terminate();p.wait(timeout=20)
print(json.dumps({'scope':'Temporary local Mac process, packaged HTTP app, embedded PostgreSQL, three real accounts. No writes to cloud.','csv_sha256':hashlib.sha256(source).hexdigest(),'checks':records,'passed':True},indent=2))
