import {cityPriorities,exportPriorities} from './atlas/priorities.js'
import {createAtlas} from './atlas/index.js'
import {auditField} from './engine/field-audit.mjs'
import {buildRoute,projectLocation} from './routes.js'
import {renderOverview} from './overview.js'
import icons from './icons.json'
import exampleCSV from './reference.csv'
import {browserWorkspace as local, hostedDemo} from './environment.js'

const $=id=>document.getElementById(id)
const initial=new URLSearchParams(location.hash.slice(1))
const seed={id:'32f0bfe9685a0df6440252862f1988128cd1b0d1ae000a1afa00f3c91da2a29f',name:'star_eye_data 11.csv',deviceId:'star-eye-legacy',utcOffset:8,calibrationId:null,access:local?'Example':'Published',count:567}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const fmt=(n,d=2)=>Number.isFinite(n)?n.toLocaleString('en-US',{maximumFractionDigits:d}):'—'
const gps=c=>c.latitude.toFixed(5)+', '+c.longitude.toFixed(5)
const stamp=(date,off)=>date?new Date(Date.parse(date)+Number(off)*36e5).toISOString().slice(0,19).replace('T',' '):'—'
const option=(id,name,selected=false)=>'<option value="'+esc(id)+'" '+(selected?'selected':'')+'>'+esc(name)+'</option>'
const btn=(id,label,ic='',kind='')=>'<button type="button" class="btn '+kind+'" id="'+id+'">'+(icons[ic]||'')+label+'</button>'
const jump=(path,label)=>'<a class="btn" href="'+esc(path)+'">'+label+icons['arrow-up-right']+'</a>'
const on=(id,fn)=>{if($(id))$(id).onclick=fn}
const tag=(s,kind='')=>'<span class="badge '+kind+'">'+esc(s)+'</span>'
const card=(title,icon,content,extra='')=>'<section class="card"><div class="line"><h3>'+icons[icon]+title+'</h3>'+extra+'</div>'+content+'</section>'
const label=(name,str)=>'<label>'+name+str+'</label>'
const keyStore=()=>new Promise((resolve,reject)=>{
 const r=indexedDB.open('StarGaze-FieldTests',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('surveys',{keyPath:'id'})
 r.onerror=()=>reject(r.error)
 r.onsuccess=()=>resolve(r.result)
})
async function storage(method,argument){
 const db=await keyStore()
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction('surveys',method==='getAll'?'readonly':'readwrite')
  const req=tx.objectStore('surveys')[method](argument)
  tx.oncomplete=()=>resolve(req.result)
  tx.onabort=()=>reject(tx.error)
 })}finally{db.close()}
}
async function request(url,body){
 const session=body instanceof URLSearchParams
 const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(60000),...(body?{method:'POST',headers:{'Content-Type':session?'application/x-www-form-urlencoded':'application/json'},body:session?body:JSON.stringify(body)}:{})})
 let data
 try{data=await response.json()}catch{throw Error('The testing server did not return data. Check the connection and try again.')}
 if(!response.ok||data.error)throw Error(data.error||'Request failed. Check your account.')
 return data
}
const here=()=>new Date().toISOString()
const browserAudit=(csv,d,previous)=>auditField(csv,d,{now:here(),previous})
const text=(id,s)=>$(id).textContent=s
const announce=(s,delay=5500)=>{
 clearTimeout(announce.timer);text('notice',s);$('notice').hidden=false
 announce.timer=setTimeout(()=>$('notice').hidden=true,delay)
}
function bindForm(id,handler){
 const form=$(id)
 form.onsubmit=async e=>{
  e.preventDefault()
  const b=form.querySelector('button[type=submit]'), err=form.querySelector('.errors'),title=b.textContent
  b.disabled=true;b.textContent='Working…';err.textContent=''
  try{await handler(Object.fromEntries(new FormData(form)),form)}
  catch(e){err.textContent=e.message||'Please try again.'}
  finally{b.disabled=false;b.textContent=title}
 }
}
const send=title=>'<div class="errors" role="alert"></div><button type="submit" class="btn fill">'+title+'</button>'
const input=(name,title,props='')=>label(title,'<input name="'+name+'" '+props+'>')
const utc=v=>'UTC'+(v>=0?'+':'')+v
const template='timestamp,latitude,longitude,lux,gps_hdop,gps_satellites,gps_fix_age_ms,status\r\n'
const accessRemote=d=>!local&&!d.local
const parts=[['eligible','Usable','good'],['excluded','Excluded','bad'],['transients','Passing light','orange'],['duplicates','Duplicates','muted']]
function breakdown(q){
 return '<div class="breakdown" aria-hidden="true">'+parts.map(([k,l,c])=>'<i class="'+c+'" style="width:'+100*q[k]/q.total+'%"></i>').join('')+'</div><div class="quantities">'+parts.map(([k,label,c])=>'<span class="'+c+'"><b>'+fmt(q[k])+'</b>'+label+'</span>').join('')+'</div>'
}
export function initTesting(api){
 const modal=$('toolDialog'),body=$('toolContent'),panel=$('workspace')
 let current=seed, catalog=[seed], saved=[], account=null, reviewer=false, pending=null
 let audit=browserAudit(exampleCSV,seed),route,tab='city'
 let follow=null
 let rank=1,cleanup,seq=0,fetchSeq=0,prior='',issued=0,changed=0,generated=null
 const active=()=>current.id===seed.id
 const canMap=()=>api.ready&&(active()||!!route?.samples.length)
 const reason=()=>!api.ready?'3D needs a browser with WebGL 2. The full field report and test plan are available here.':!audit.sites.length?'The 3D map needs usable readings with GPS coordinates.':'These readings are outside the Futian street model. City map shows Shenzhen readings and Next tests covers the full survey.'
 const atlas=createAtlas({
  announce,dialog,close,download:api.download,showSource:api.showSource,
  openRoute(street,xy,population){
   go(street?'street':'aerial')
   if(xy&&!active()&&route?.segments.length>1){
    const closest=route.segments.map(run=>run.reduce((d,p)=>Math.min(d,Math.hypot((p.lon-xy[0])*102693,(p.lat-xy[1])*111195)),Infinity))
    const choice=String(closest.indexOf(Math.min(...closest)))
    if($('runs').value!==choice){$('runs').value=choice;$('runs').onchange()}
   }
   api.focusReading(xy,population)
  }
 })
 function pageLink(t){
  const hash=new URLSearchParams({tab:t})
  if(!active())hash.set('survey',current.id)
  if(t==='plan')hash.set('rank',rank)
  try{history.replaceState(null,'','#'+hash)}catch{}
 }
 function close(){modal.close();body.replaceChildren()}
 function dialog(title,html,wide=false){
  api.pause();modal.classList.toggle('wide',wide);text('toolTitle',title);body.innerHTML=html
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
 }
 on('cancelTool',close)
 modal.addEventListener('close',()=>{if(!modal.open){body.replaceChildren();if(['upload','devices','account'].includes(new URLSearchParams(location.hash.slice(1)).get('tab')))pageLink(tab)}})
 function following(device){
  follow=device
  $('stopFollow').hidden=!device
  $('stopFollow').title=device?'Stop following '+device.name:''
  document.body.classList.toggle('following',!!device)
 }
 on('stopFollow',()=>{following(null);announce('Automatic map updates stopped. New surveys will still appear in the list.')})
 async function receive(device){
  if(!device.active||!device.lastDataset||follow?.id!==device.id)return
  if(!catalog.some(d=>d.id===device.lastDataset&&d.access==='Private'&&d.deviceId===device.id))return
  const revision=seq,owner=account
  const incoming=await request('/api/testing?id='+encodeURIComponent(device.lastDataset))
  if(seq!==revision||follow?.id!==device.id||owner!==account||modal.open||$('guide').open)return
  await activate(device.lastDataset,'city',incoming.audit,incoming.generated)
  if(follow?.id!==device.id)return
  if(atlas.hasCells())atlas.show({action:'field'})
  announce(device.name+' · '+audit.quality.eligible+' usable rows · '+(atlas.hasCells()?'Map updated':'No eligible cells in Shenzhen. Check Analysis.'),6000)
 }
 function list(){
  const ordered=[...saved,...catalog]
  $('surveys').innerHTML=ordered.map(d=>option(d.id,d.name+' · '+d.count+' rows'+(d.access==='Private'?' · private':''),d.id===current.id)).join('')
  text('who',local?(hostedDemo?'Browser':'Offline'):account||'Sign in')
  $('identity').title=local?'Local storage':account?'Account details':'Sign in to save private uploads'
  const q=audit.quality
  text('access',current.access)
  text('surveyHealth',fmt(q.eligible)+' / '+fmt(q.total)+' usable'+(q.review?'  ·  '+q.review+' to review':''))
  $('surveyHealth').classList.toggle('warn',!q.eligible)
  for(const id of ['aerial','street']){$(id).disabled=!canMap();$(id).title=canMap()?'':reason()}
  if(api.ready&&audit.sites.some(s=>atlas.inside([s.longitude,s.latitude]))){
   $('street').disabled=false
   $('street').title='Explore the selected area at street level'
  }
  if(!local)for(const id of ['lab','labDialog'])$(id).href=accessRemote(current)?'/map?extent=field&campaign='+current.id:'/data'
 }
 async function refresh(poll=false){
  if(local)return
  const revision=++fetchSeq, res=await request('/api/testing')
  if(revision!==fetchSeq)return
  const old=account,newSurvey=res.surveys.find(s=>s.access==='Private'&&!catalog.some(d=>d.id===s.id))
  account=res.account;reviewer=res.reviewer;catalog=res.surveys
  if(!catalog.some(d=>d.id===seed.id))catalog.push(seed)
  if(old&&old!==account){
   following(null);close();pending=null;saved=[];await activate(seed.id,'analysis')
   announce('Account changed. Private surveys have been cleared from this view.')
  }else if(current.access==='Private'&&!catalog.some(d=>d.id===current.id))await activate(seed.id,'analysis')
  list()
  if(poll&&account&&follow&&tab==='city'&&!modal.open&&!$('guide').open){
   const watched=follow,devices=await request('/api/device')
   if(revision!==fetchSeq||follow!==watched||tab!=='city')return
   const d=devices.devices.find(d=>d.id===watched.id&&d.active)
   if(!d){following(null);announce('This device is no longer active.')}
   else if(d.lastDataset&&d.lastDataset!==current.id){await receive(d);return}
  }
  if(poll&&newSurvey&&old===account){
   announce('New survey received · '+newSurvey.name+'. Open it in the survey list.',10000)
   if($('deviceList')&&modal.open)loadDevices()
  }
 }
 function segments(){
  $('segmentTools').hidden=active()||!canMap()
  if(!canMap())return
  if(active()){api.changeSurvey(null);return}
  $('runs').innerHTML=route.segments.map((s,i)=>option(i,'Route '+(i+1)+' · '+s.length+' cells · '+fmt(s.at(-1).d,0)+' m')).join('')
  $('runs').hidden=route.segments.length<2
  text('extent',(route.total-route.outside-route.invalid)+' of '+route.total+' cells in Futian 3D')
  $('runs').onchange=()=>{
   const arr=route.segments[+$('runs').value]
   for(const s of arr)s.timestamp=stamp(audit.sites[s.sourceIndex].timestamp,current.utcOffset).slice(0,16)
   api.clearTarget();api.changeSurvey(arr,{name:current.name,date:arr[0].timestamp})
   if(tab==='street')api.openMap(true)
  }
  $('runs').onchange()
 }
 async function activate(id,t='analysis',given,knownDate=null){
  const key=++seq
  const item=[...saved,...catalog].find(s=>s.id===id)
  if(!item)throw Error('Survey unavailable. Check the selected account.')
  let result=given,date=knownDate
  if(!result&&accessRemote(item)){
   const res=await request('/api/testing?id='+encodeURIComponent(id))
   result=res.audit;date=res.generated
  }
  if(key!==seq)return
  if(!result)result=browserAudit(item.csv||exampleCSV,item)
  if(follow&&(item.deviceId!==follow.id||item.access!=='Private'))following(null)
  changed++;current=item;audit=result;generated=date
  route=buildRoute(audit.sites.map((s,i,all)=>({...s,breakBefore:i>0&&s.segment!==all[i-1].segment})))
  rank=1;prior=''
  list();segments();atlas.updateData(audit,canMap(),active(),current.utcOffset);go(t)
 }
 function go(t,r,cityOptions){
  if(!['city','aerial','street','analysis','plan'].includes(t))t='analysis'
  if((t==='aerial'||t==='street')&&!canMap()){announce(reason());t='analysis'}
  if(r&&audit.next.candidates.some(c=>c.rank===+r))rank=+r
  cleanup?.();cleanup=null
  api.pause();api.clearTarget();tab=t
  const page=t==='analysis'||t==='plan'
  document.body.classList.toggle('reporting',page);panel.hidden=!page
  document.body.classList.toggle('city-on',t==='city')
  $('citymap').inert=page||t==='city'
  if(t!=='city')atlas.hide()
  if(follow)$('stopFollow').querySelector('span').textContent=t==='city'?'Following · Stop':'Paused · Stop'
  for(const id of ['city','aerial','street','analysis','plan'])$(id).setAttribute('aria-pressed',t===id)
  panel.replaceChildren()
  if(t==='city'){
   if(!cityOptions?.first)pageLink(t)
   atlas.show(cityOptions||{action:'home'})
  }else if(page){
   pageLink(t);panel.scrollTop=0
   if(t==='analysis')analysis();else plan()
  }else{
   api.openMap(t==='street')
   if(!active()||local)pageLink(t)
  }
 }
 $('surveys').onchange=async e=>{
  const id=e.target.value
  following(null)
  try{await activate(id)}catch(e){list();announce(e.message)}
 }
 for(const id of ['city','aerial','street','analysis','plan'])on(id,()=>go(id))
 on('street',()=>{
  if(tab==='city')atlas.enterStreet()
  else if(canMap())go('street')
  else go('city',null,{action:'fieldStreet'})
 })
 on('surveyHealth',()=>go('analysis'))
 on('identity',()=>identity())
 on('upload',()=>upload())
 on('devices',()=>devices())
 function desktop(title){
  dialog(title,'<p>'+(hostedDemo?'This demo checks CSVs and stores saved surveys in your browser.':'This file can check CSVs, keep surveys in this browser and plan field tests offline.')+' The Mac server adds private accounts, device uploads and the full Data Lab.</p><p>Open <strong>Open Star Gaze.command</strong> in the Mac package. Then use the link below.</p>'+jump('http://127.0.0.1:5197/city#tab=devices','Open local testing server'))
 }
 function identity(done=null,create=false){
  if(local)return desktop(hostedDemo?'Browser workspace':'Offline workspace')
  if(account){
   dialog('Account','<h3>'+esc(account)+'</h3><p>Uploads stay private unless you submit a contribution and a reviewer approves it. Your surveys are stored on this server.</p><div class="row">'+btn('connect','Devices','radio')+jump('/contributions','Contributions')+(reviewer?jump('/review','Review queue'):'')+'</div><hr>'+btn('logout','Sign out','log-out'))
   on('connect',devices)
   on('logout',async()=>{try{await request('/api/session',new URLSearchParams({action:'logout'}));close();await refresh();announce('Signed out')}catch(e){announce(e.message)}})
   return
  }
  const title=create?'Create account':'Sign in'
  dialog(title,'<p>Save private field tests and connect meters on this server.'+(pending?' Your preview is ready to save.':'')+'</p><form id="loginForm">'+input('name','Username','autocomplete="username" pattern="[A-Za-z0-9_\\-]{3,40}" maxlength="40" required placeholder="3–40 letters, digits, - or _"')+input('password','Password','type="password" autocomplete="'+(create?'new':'current')+'-password" minlength="12" maxlength="128" placeholder="At least 12 characters" required')+send(title)+'</form>'+btn('switchLogin',create?'Use an existing account':'Create an account','','link'))
  on('switchLogin',()=>identity(done,!create))
  bindForm('loginForm',async values=>{
   await request('/api/session',new URLSearchParams({action:create?'register':'login',...values}))
   await refresh()
   if(done)done();else{close();if(tab==='analysis')analysis();announce('Signed in as '+account)}
  })
 }
 function upload(){
  pending=null
  dialog('Upload survey','<form id="importForm"><label class="drop" id="drop">'+icons['cloud-upload']+'<strong id="filename">Choose a CSV or drop it here</strong><span>UTF-8 · up to 5,000 readings and 1.5 MB</span><input id="file" type="file" name="file" accept=".csv,text/csv" aria-label="Sensor CSV" required></label><div class="row">'+btn('template','CSV template','download','link')+btn('sample','Futian sample','download','link')+'</div><p>Include timestamp or local_timestamp, latitude, longitude and lux. Keep diagnostic columns from your meter.</p><div class="fields">'+input('deviceId','Device ID','value="star-eye-01" required maxlength="100"')+input('utcOffset','UTC offset in hours','type="number" min="-12" max="14" step="0.25" value="8" required')+'</div>'+input('calibrationId','Calibration reference · optional','maxlength="150" placeholder="Certificate or calibration log ID"')+'<small>Use the same device ID for repeat surveys. The offset applies to timestamps without a zone. Your file is checked here before saving.</small>'+send('Check readings')+'</form>')
  on('template',()=>api.download('star-gaze-template.csv','text/csv',template))
  on('sample',()=>api.download(seed.name,'text/csv',exampleCSV))
  $('file').onchange=()=>text('filename',$('file').files[0]?.name||'Choose a CSV or drop it here')
  const drop=$('drop')
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')}
  drop.ondragleave=()=>drop.classList.remove('over')
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');if(e.dataTransfer.files.length){$('file').files=e.dataTransfer.files;$('file').onchange()}}
  bindForm('importForm',async({file,deviceId,utcOffset,calibrationId},form)=>{
   if(!file.size||file.size>1500000)throw Error('Choose a nonempty file up to 1.5 MB.')
   if(!deviceId.trim())throw Error('Provide a device ID.')
   if(file.name.length>180)throw Error('Shorten the filename to 180 characters or fewer.')
   const csv=await file.text()
   if(/[\0\ufffd]/.test(csv))throw Error('Export a UTF-8 CSV file from your meter.')
   const data={name:file.name,csv,deviceId:deviceId.trim(),utcOffset:Number(utcOffset),calibrationId:calibrationId.trim()||null}
   const report=browserAudit(csv,data)
   if(!form.isConnected)return
   pending={data,report};preview()
  })
 }
 function preview(){
  const {data,report}=pending,q=report.quality
  dialog('Review upload','<h3>'+esc(data.name)+'</h3><small>'+esc(data.deviceId)+' · '+utc(data.utcOffset)+'</small>'+breakdown(q)+'<p>'+esc(q.assessment)+'</p><div class="summaryFlags">'+report.issues.slice(0,4).map(i=>'<div class="line">'+esc(i.label)+tag(i.count)+'</div>').join('')+'</div><p>'+(local?'Save a copy in this browser or inspect once without storing. Browser data can be cleared.':account?'Saving to '+esc(account)+' keeps the original CSV and its report private.':'Sign in to save to the server, or inspect a temporary copy in this tab.')+'</p><form id="saveForm">'+send(local?'Save in this browser':account?'Save private survey':'Sign in to save')+'</form><div class="row">'+btn('once','Analyze once','activity','link')+btn('another','Choose another file','','link')+'</div>')
  on('another',upload)
  on('once',()=>keep(false))
  bindForm('saveForm',async()=>{
   if(!local&&!account)return identity(preview)
   if(local)return keep(true)
   const user=account,record=await request('/api/lab',{action:'import',...data})
   await refresh()
   if(user!==account)throw Error('Account changed. Sign in again.')
   await activate(record.id)
   close();pending=null
   announce(record.alreadyImported?'This survey was already saved. Opened its report.':'Survey saved privately · Report ready')
  })
 }
 async function keep(persist){
  const {data,report}=pending
  const d={...data,id:'local-'+(crypto.randomUUID?.()||Date.now()),local:true,created:here(),count:report.quality.total,access:persist?'Browser':'Temporary'}
  if(persist){
   const old=saved.find(s=>s.access==='Browser'&&s.csv===data.csv&&s.deviceId===data.deviceId&&s.calibrationId===data.calibrationId&&s.utcOffset===data.utcOffset)
   if(old){await activate(old.id);close();pending=null;announce('Already saved in this browser.');return}
   try{await storage('put',d)}catch{throw Error('Browser storage is unavailable. Use Analyze once or open the Mac server.')}
  }
  saved.unshift(d);await activate(d.id,'analysis',report);close();pending=null
  announce(persist?'Survey saved in this browser.':'Temporary analysis · Closing this tab clears the copy.')
 }

 function devices(){
  if(local)return desktop('Connect a meter')
  if(!account)return identity(devices)
  dialog('Device uploads','<p>Register one key per meter. Each CSV creates a private survey and a quality report. The survey list refreshes every 12 seconds while this tab is visible. After the first delivery, choose Follow on map to open each new batch automatically while City map is active.</p><div class="row">'+btn('newDevice','Register device','radio','fill')+jump('/device-guide.txt','Delivery guide')+'</div><hr><div id="deviceList">Loading devices…</div><hr><small>POST a CSV with the device key to the following endpoint. A physical meter needs a relay on this Mac or a reachable HTTPS server.</small><code>'+esc(location.origin)+'/api/device/upload</code>')
  on('newDevice',()=>{
   dialog('Register device','<form id="deviceForm">'+input('name','Meter name','required maxlength="100" placeholder="Star Eye 01"')+input('mounting','Mounting notes · optional','maxlength="200" placeholder="Roof, upward facing, 1.8 m"')+'<p>The key can upload surveys to this account. You can revoke it here at any time.</p>'+send('Create upload key')+'</form>')
   bindForm('deviceForm',async values=>{
    const {token,device}=await request('/api/device',{action:'create',...values})
    dialog('Save your upload key','<h3>'+esc(device.name)+'</h3><p>Shown once. Store this key privately on your meter or relay. Anyone with the key can submit data for this device.</p>'+label('Upload key','<input readonly id="newKey" autocomplete="off" value="'+esc(token)+'">')+btn('copyKey','Copy key','clipboard')+'<p>For manual uploads from this same meter, use the following device ID.</p><code>'+esc(device.id)+'</code><div class="row">'+btn('doneKey','Done','','fill')+jump('/device-guide.txt','Delivery guide')+'</div>')
    on('copyKey',async()=>{try{await navigator.clipboard.writeText(token);text('copyKey','Copied')}catch{$('newKey').select();text('copyKey','Select and copy the key')}})
    on('doneKey',devices)
   })
  })
  loadDevices()
 }
 async function loadDevices(){
  const list=$('deviceList'),rev=++issued
  try{
   const {devices:rows}=await request('/api/device')
   if(rev!==issued||!list.isConnected)return
   list.innerHTML=rows.map((d,i)=>'<article class="device"><div class="line"><h3>'+esc(d.name)+'</h3>'+tag(d.active?'Active':'Revoked',d.active?'good':'muted')+'</div><small>'+esc(d.mounting)+'</small><code>'+esc(d.id)+'</code><div class="line"><small>'+(d.lastUploadAt?'Last upload · '+esc(new Date(d.lastUploadAt).toLocaleString()):'Awaiting first upload')+'</small>'+(d.active?btn('revoke'+i,'Revoke','','link'):'')+'</div>'+'<div class="row">'+(d.lastDataset?btn('latest'+i,'Open latest survey','activity','link'):'')+(d.active&&d.lastDataset?btn('follow'+i,follow?.id===d.id?'Stop following':'Follow on map','radio'):'')+'</div></article>').join('')||'<p>No meters registered yet.</p>'
   rows.forEach((d,i)=>{
    on('follow'+i,async()=>{
     if(follow?.id===d.id){following(null);loadDevices();return}
     try{
      await refresh()
      if(!catalog.some(s=>s.id===d.lastDataset&&s.deviceId===d.id))throw Error('This device has no accessible survey. Reopen Devices to refresh.')
      following(d);close();await receive(d)
     }catch(e){following(null);announce(e.message)}
    })
    on('latest'+i,async()=>{try{await refresh();await activate(d.lastDataset);close()}catch(e){list.textContent=e.message}})
    on('revoke'+i,()=>{
     dialog('Revoke upload key','<p>This stops future submissions by '+esc(d.name)+'. Previously saved surveys will remain available.</p><form id="revokeForm">'+send('Revoke key')+'</form>'+btn('cancelRevoke','Cancel','','link'))
     on('cancelRevoke',devices)
     bindForm('revokeForm',async()=>{await request('/api/device',{action:'revoke',id:d.id});if(follow?.id===d.id)following(null);devices()})
    })
   })
  }catch(e){list.textContent=e.message}
 }
 function heading(title,actions){
  return '<div class="reportHead"><div><div class="eyebrow">'+esc(current.deviceId)+' &nbsp; / &nbsp; '+esc(current.name)+'</div><h2>'+title+'</h2></div><div class="row">'+actions+'</div></div>'
 }
 function checkRows(code=''){
  const issues=audit.issues
  const filter='<select id="filterRows" aria-label="Filter readings">'+option('','All readings')+option('!review','Usable with concerns',code==='!review')+['eligible','excluded','transient','duplicate'].map((k,i)=>option('!'+k,parts[i][1],code==='!'+k)).join('')+issues.map(i=>option(i.code,i.label+' ('+i.count+')',code===i.code)).join('')+'</select>'
  dialog('Reading inspector','<div class="line">'+filter+btn('exportRows','CSV','download')+'</div><p id="tip"></p><div class="scroll"><table><thead><tr><th>CSV row</th><th>Time · '+utc(current.utcOffset)+'</th><th>GPS</th><th>Lux</th><th>Result</th><th>Checks</th></tr></thead><tbody id="records"></tbody></table></div><div class="line pager">'+btn('earlier','Previous')+'<small id="shown"></small>'+btn('later','Next')+'</div>',true)
  let offset=0,subset=[]
  const page=40
  const show=()=>{
   const c=$('filterRows').value
   subset=audit.rows.filter(r=>!c||(c==='!review'?r.status==='eligible'&&issues.some(i=>i.severity==='review'&&r.flags.includes(i.code)):c.startsWith('!')?r.status===c.slice(1):r.flags.includes(c)))
   text('tip',issues.find(i=>i.code===c)?.action||'Row numbers include the header. A reading can trigger several checks.')
   $('records').innerHTML=subset.slice(offset,offset+page).map(r=>'<tr><td>'+r.row+'</td><td>'+esc(stamp(r.timestamp,current.utcOffset))+'</td><td>'+(Number.isFinite(r.latitude)&&Number.isFinite(r.longitude)?gps(r):'—')+'</td><td>'+fmt(r.lux,3)+'</td><td>'+tag(r.status,({eligible:'good',excluded:'bad',transient:'orange'})[r.status])+'</td><td>'+esc(r.flags.map(c=>issues.find(i=>i.code===c)?.label||c).join(' · ')||'—')+(r.duplicateOf?' · Row '+r.duplicateOf:'')+'</td></tr>').join('')
   text('shown',(subset.length?offset+1:0)+'–'+Math.min(offset+page,subset.length)+' of '+subset.length)
   $('earlier').disabled=offset===0;$('later').disabled=offset+page>=subset.length
   $('records').closest('.scroll').scrollTop=0
  }
  $('filterRows').onchange=()=>{offset=0;show()}
  on('earlier',()=>{offset-=page;show()});on('later',()=>{offset+=page;show()})
  on('exportRows',()=>api.download('Star-Gaze-readings.csv','text/csv','row,timestamp_utc,latitude,longitude,lux,status,flags,duplicate_of\r\n'+subset.map(r=>[r.row,r.timestamp,r.latitude,r.longitude,r.lux,r.status,r.flags.join('|'),r.duplicateOf].join(',')).join('\r\n')))
  show()
 }
 function metrics(items){
  return '<div class="stats">'+items.map(([title,value,unit])=>'<div><small>'+title+'</small><strong>'+esc(value)+' <em>'+esc(unit)+'</em></strong></div>').join('')+'</div>'
 }
 function validation(v){
  const values=[['Ridge regression',v.ridge_mae_lux],['Distance weighting',v.idw_mae_lux]]
  const bars=values.every(([,n])=>Number.isFinite(n))?'<p>Mean absolute error on '+fmt(v.tested)+' withheld readings. Lower is better.</p>'+values.map(([name,n])=>'<div class="errorMetric"><span>'+name+'</span><div><i style="width:'+100*n/Math.max(.001,...values.map(v=>v[1]))+'%"></i></div><b>'+fmt(n)+' lx</b></div>').join(''):''
  const surface=v.surface
  return card('Model validation','flask-conical',bars+'<p>'+esc(v.reason)+'</p><details><summary>How the model was tested</summary><p>'+esc(v.method)+'</p>'+(Number.isFinite(surface?.mae_lux)?'<p>The map was checked separately at '+surface.tested+' withheld cells. Mean error was '+fmt(surface.mae_lux)+' lx, compared with '+fmt(surface.median_baseline_mae_lux)+' lx for a median baseline.</p>':'')+'<small>Screening uses sensor rules and local outlier detection. Regression estimates are tested against withheld observations. Independent calibration and field checks are still required.</small></details>',tag(v.status==='evaluated'?'Evaluated':v.status==='limited_coverage'?'Limited':'Needs data',v.status==='evaluated'?'good':'orange'))
 }
 function repeat(){
  const c=audit.changes,ds=[...saved,...catalog].filter(d=>d.id!==current.id)
  return card('Repeat visits','refresh-cw',label('Compare with','<select id="compare">'+option('','Earlier visits in this survey')+ds.map(d=>option(d.id,d.name+' · '+d.deviceId,prior===d.id)).join('')+'</select>')+'<div id="comparison">'+(c.dateA&&c.dateB?'<p>'+esc(c.dateA)+' → '+esc(c.dateB)+' · '+fmt(c.comparable_cells)+' matched cells</p>':'')+c.candidates.map(p=>'<div class="line compareRow"><span>'+gps(p)+'</span><b>'+fmt(p.before)+' → '+fmt(p.after)+' lx</b></div>').join('')+'<p>'+esc(c.reason)+'</p><small>'+esc(c.limits||'Use the same device, calibration and two-hour window.')+'</small></div>',tag(c.status==='screened'?c.candidates.length+' shifts':'Needs data'))
 }
 async function compare(){
  const id=$('compare').value,key=++changed
  text('comparison','Comparing visits…')
  try{
   const other=[...saved,...catalog].find(d=>d.id===id)
   let changes
   if(accessRemote(current)&&(!other||accessRemote(other))){
    changes=(await request('/api/testing?id='+current.id+(other?'&previous='+other.id:''))).audit.changes
   }else{
    const raw=async d=>{
     if(d.csv)return d.csv
     if(d.id===seed.id)return exampleCSV
     const res=await fetch('/api/lab?action=raw&id='+d.id,{cache:'no-store'})
     if(!res.ok)throw Error('Could not read survey.')
     return res.text()
    }
    changes=browserAudit(await raw(current),current,other?{dataset:other,csv:await raw(other)}:undefined).changes
   }
   if(changed!==key)return
   prior=id;audit={...audit,changes}
   if(tab==='analysis'){$('compare').closest('.card').outerHTML=repeat();$('compare').onchange=compare}
  }catch(e){if($('comparison')&&changed===key)text('comparison',e.message)}
 }
 function evidence(v){
  const item=v.review
  if(!item||v.status!=='evaluated'){
   return card('AI cross-check','radar','<p>'+esc(v.reason||'There are too few supported measurements.')+'</p><small>Sensor, time, duplicate and GPS checks still apply.</small>',tag('Limited','muted'))
  }
  const n=item.cases.length
  const detail=n?n+' readings differ sharply from both predictions. Repeat them before drawing conclusions.':'No reading passed the strict threshold for both models. The largest differences are available for inspection.'
  return card('AI cross-check','radar','<p>'+fmt(item.compared)+' withheld readings were compared with a fitted ridge model and nearby measurements. '+detail+'</p><div class="row">'+btn('evidence','Inspect model results','scan-line')+'</div>',tag(n?n+' to revisit':'Evaluated',n?'orange':'good'))
 }
 function showEvidence(){
  const review=audit.validation.review
  const rows=review.cases.length?review.cases:review.examples
  const count=rows.length
  const body=rows.map(row=>{
   const d=audit.rows[row.row-2],link=Number.isFinite(d?.latitude)&&atlas.inside([d.longitude,d.latitude])
   return '<tr><td>'+row.row+'</td><td><b>'+fmt(row.actual,3)+'</b></td><td>'+fmt(row.ridge,3)+'</td><td>'+fmt(row.local,3)+'</td><td>'+row.neighbors+'</td><td>'+(link?'<button data-evidence="'+row.row+'" class="btn link" title="See row '+row.row+' on city map" aria-label="See row '+row.row+' on city map">'+icons['map-pin']+'</button>':'—')+'</td></tr>'
  }).join('')
  const desc=review.cases.length?'Review these readings. Both predictions differ substantially from the measured value.':'No additional model flags. These are the largest shared differences for inspection.'
  dialog('AI cross-check','<p>'+desc+' The model trained on different 100 m blocks from the readings shown. All light values are in lux.</p>'+(count?'<div class="scroll"><table><thead><tr><th>Row</th><th>Meter</th><th>Ridge</th><th>Local</th><th>Cells</th><th>Map</th></tr></thead><tbody id="modelRows">'+body+'</tbody></table></div>':'')+'<p>Local estimates use distance weighting. Cells counts the distinct nearby sampling cells supporting that estimate.</p><details><summary>Review threshold and limits</summary><p>'+esc(review.method)+'</p><p>'+esc(review.limits)+'</p></details><p>Check for headlights, temporary obstructions, changing meter orientation and calibration. Revisit at a similar hour before excluding a reading.</p>'+btn('modelCSV','Download comparisons','download'),true)
  if($('modelRows'))$('modelRows').onclick=e=>{
   const tap=e.target.closest('[data-evidence]');if(!tap)return
   const row=audit.rows[+tap.dataset.evidence-2]
   close();go('city',null,{xy:[row.longitude,row.latitude],reading:row})
  }
  on('modelCSV',()=>api.download('Star-Gaze-model-cross-check.csv','text/csv','row,meter_lux,ridge_lux,local_lux,nearby_cells,fold,direction,model_flag\r\n'+rows.map(p=>[p.row,p.actual,p.ridge,p.local,p.neighbors,p.fold,p.direction,review.cases.length?'review':'example'].join(',')).join('\r\n')))
 }
 function showCityPriorities(){
  const p=cityPriorities(audit.sites)
  const entries=p.rows.map(r=>'<button data-priority="'+r.id+'"><span class="rank">'+r.rank+'</span><span><strong>'+esc(r.name)+' · '+esc(r.region)+'</strong><small>'+fmt(r.bright_pct,1)+'% bright · '+fmt(r.residents_2020,0)+' est. residents · '+fmt(r.field_cells,0)+' field cells</small></span><b>'+fmt(r.score,1)+'</b>'+icons['chevron-right']+'</button>').join('')
  dialog('Shenzhen priorities','<p>One area per district, ranked across '+p.evaluated+' subdistricts. Select an area to explore the map.</p><p class="atlasPlanLabel">VIIRS '+esc(p.from)+' to '+esc(p.to)+' · WorldPop 2020 · Selected survey</p><div id="cityCandidates" class="queue">'+entries+'</div><details><summary>How the scores work</summary><p>'+esc(p.method)+'</p><p>A bright pixel is at least 20 nW/cm²/sr. The scores are planning weights on a 0–100 scale. No street light value is inferred from orbit.</p></details><p>'+esc(p.limits)+'</p>'+btn('exportCityPlan','Export areas · GeoJSON','download','fill'),true)
  $('cityCandidates').onclick=e=>{
   const target=e.target.closest('[data-priority]');if(!target)return
   const item=p.rows.find(r=>r.id===+target.dataset.priority)
   if(!item)return
   close();go('city',null,{zone:item.id,region:item.district,layer:'regions'})
  }
  on('exportCityPlan',()=>api.download('Shenzhen-priority-areas.geojson','application/geo+json',JSON.stringify(exportPriorities(p))))
 }

 function analysis(){
  const {quality:q,issues,environment:env,validation:v}=audit, pct=fmt(q.eligible/q.total*100,1)
  const head=heading('Survey analysis',btn('exportReport','Report','download')+btn('toPlan','Next tests','map-pinned','fill'))
  const overview=card('Data quality','shield-check','<div class="quality"><b>'+pct+'<em>%</em></b><p>of readings usable<br><strong>'+fmt(q.eligible)+' of '+fmt(q.total)+'</strong></p></div>'+breakdown(q)+'<p>'+esc(q.assessment)+'</p><div class="row">'+btn('inspect','Inspect readings','scan-line')+(q.review?btn('reviewFlagged','Review '+q.review,'triangle-alert','link'):'')+'</div>',tag(q.review||!q.eligible||!q.calibrated?'Review needed':'Screened',q.review||!q.eligible||!q.calibrated?'orange':'good'))
  const readings=card('Field measurements','activity',metrics([['Median light',fmt(env.lux.median,3),'lx'],['Maximum',fmt(env.lux.max,3),'lx'],['20 m cells',fmt(q.sites),''],['GPS fixes',fmt(q.mapped),''],['Median temp.',fmt(env.temperature.median,1),'°C'],['Humidity',fmt(env.humidity.median,1),'%']])+'<p>'+(canMap()?active()?'3D follows 49 surveyed cells along 1.19 km in Futian. Next tests covers the full survey.':fmt(route.total-route.outside-route.invalid)+' of '+fmt(route.total)+' sampled cells fall inside the Futian model.':reason())+'</p><div class="row">'+(canMap()?btn('seeMap','3D map','box'):'')+(atlas.hasCells()?btn('seeCity','City map','map'):'')+btn('allMap','Full survey map','map-pinned','link')+'</div>')
  const checks=card('Issues to inspect','triangle-alert','<p>Select a check to see the original row numbers. Counts can overlap.</p><div class="checks">'+issues.map((i,k)=>'<button data-issue="'+k+'"><div>'+tag(i.count,({exclude:'bad',review:'orange',info:'muted'})[i.severity])+'<div><strong>'+esc(i.label)+'</strong><small>'+esc(i.action)+'</small></div></div>'+icons['chevron-right']+'</button>').join('')+'</div>'+(issues.length?'':'<p>No automatic flags. Confirm the meter calibration and survey conditions separately.</p>'),tag(issues.length+' checks flagged'))
  const files=card('Survey record','database','<p>'+esc(current.name)+' · '+esc(current.deviceId)+' · '+utc(current.utcOffset)+'</p><small>Calibration · '+esc(current.calibrationId||'Undocumented')+'<br>'+esc(audit.engine)+(generated?' · '+esc(new Date(generated).toLocaleString()):'')+'</small><div class="row">'+(accessRemote(current)?jump('/api/lab?action=raw&id='+current.id,'Original CSV')+jump('/inspection?campaign='+current.id,'Inspect blocks')+jump('/data','Data Lab')+(current.access==='Private'?jump('/contributions','Contribute'):''):btn('raw','Original CSV','download')+(current.local?btn('forget','Remove copy','trash-2','link'):''))+'</div>')
  panel.innerHTML='<div class="sheet">'+head+'<div class="reportGrid"><div class="stack">'+overview+evidence(v)+checks+'</div><div class="stack">'+readings+validation(v)+repeat()+files+'</div></div></div>'
  on('evidence',showEvidence)
  on('inspect',()=>checkRows());on('reviewFlagged',()=>checkRows('!review'))
  for(const b of panel.querySelectorAll('[data-issue]'))b.onclick=()=>checkRows(issues[+b.dataset.issue].code)
  on('raw',()=>api.download(current.name,'text/csv',current.csv||exampleCSV))
  on('forget',()=>{
   dialog('Remove local survey','<p>Remove the stored copy of '+esc(current.name)+' from this browser? The original file on disk stays in place.</p><form id="forgetForm">'+send('Remove copy')+'</form>')
   bindForm('forgetForm',async()=>{if(current.access==='Browser')await storage('delete',current.id);saved=saved.filter(d=>d.id!==current.id);await activate(seed.id);close()})
  })
  on('seeCity',()=>go('city',null,{action:'field'}))
  on('seeMap',()=>go('aerial'));on('allMap',()=>go('plan'));on('toPlan',()=>go('plan'))
  on('exportReport',()=>{const {csv,...survey}=current;api.download('Star-Gaze-report.json','application/json',JSON.stringify({survey,generated:generated||here(),previous:prior||null,audit},null,2))})
  $('compare').onchange=compare
 }

 function plan(){
  const {next,sites}=audit,choices=next.candidates
  const list=choices.map(c=>'<button data-rank="'+c.rank+'"><span class="rank">'+c.rank+'</span><span><strong>'+esc(c.label)+'</strong><small>'+esc(c.reason)+' · '+fmt(c.nearest_m,0)+' m to sample</small></span><b>'+fmt(c.score,0)+'</b></button>').join('')
  const head=heading('Next testing areas',btn('goAnalysis','Analysis','activity')+btn('cityPlan','Shenzhen priorities','map')+(choices.length?btn('exportPlan','Export GeoJSON','download','fill'):''))
  const lead='<div class="planIntro"><span>'+fmt(sites.length)+' sampled cells</span><span>'+choices.length+' suggested tests</span><span>WGS84 coordinates</span></div>'
  const queue=card('Test priorities','map-pinned','<div class="queue">'+list+'</div><details><summary>How areas are ranked</summary><p>'+esc(next.method)+'</p></details>',tag('Score'))
  panel.innerHTML='<div class="sheet">'+head+lead+'<div class="planGrid"><div class="stack"><div id="overview"></div><div id="pick"></div></div><div class="stack">'+(choices.length?queue:card('No test areas yet','radar','<p>'+esc(next.reason)+'</p>'+btn('fix','Inspect readings')))+'<div class="limits">'+esc(next.limits)+(accessRemote(current)?'<br>'+jump('/recommendations?campaign='+current.id,'Data Lab recommendations'):'')+'</div></div></div></div>'
  on('cityPlan',showCityPriorities)
  on('fix',()=>checkRows());on('goAnalysis',()=>go('analysis'))
  let mapCleanup
  const highlight=(r,draw=true)=>{
   rank=r
   const c=choices.find(p=>p.rank===r)
   if(!c)return
   pageLink('plan')
   const inModel=canMap()&&projectLocation(c.latitude,c.longitude)
   $('pick').innerHTML=card('Test '+r+' · '+esc(c.reason),'locate-fixed','<h4>'+esc(c.label)+'</h4><p>'+esc(c.action)+'</p><small>'+fmt(c.support_cells)+' nearby cells · '+fmt(c.nearest_m,0)+' m to nearest sample</small><div class="row">'+btn('copyGps',gps(c),'clipboard')+(inModel?btn('locate','Locate in 3D','box','fill'):atlas.inside([c.longitude,c.latitude])?btn('locateCity','View on city map','map'):'')+'</div>',tag('Priority '+c.score,'good'))
   for(const b of panel.querySelectorAll('[data-rank]'))b.setAttribute('aria-pressed',+b.dataset.rank===rank)
   on('copyGps',async()=>{try{await navigator.clipboard.writeText(gps(c));announce('Coordinates copied')}catch{dialog('Coordinates','<input id="coords" readonly value="'+gps(c)+'">');$('coords').select()}})
   on('locateCity',()=>go('city',null,{xy:[c.longitude,c.latitude],candidate:c}))
   on('locate',()=>{go('aerial');api.focusTest(c)})
   if(draw)drawMap()
  }
  const drawMap=()=>{
   mapCleanup?.()
   mapCleanup=renderOverview($('overview'),{sites,candidates:choices,selectedRank:rank,onSelect:r=>highlight(r)})
  }
  if(sites.length)drawMap();else $('overview').innerHTML='<div class="empty">No usable GPS locations to plot</div>'
  cleanup=()=>mapCleanup?.()
  highlight(rank,false)
  for(const b of panel.querySelectorAll('[data-rank]'))b.onclick=()=>{highlight(+b.dataset.rank);if(innerWidth<810)$('overview').scrollIntoView({block:'start'})}
  on('exportPlan',()=>{
   const data={type:'FeatureCollection',name:'Star Gaze · Proposed measurements',features:choices.map(({latitude,longitude,...properties})=>({type:'Feature',properties:{...properties,proposed:true,survey:current.name},geometry:{type:'Point',coordinates:[longitude,latitude]}}))}
   api.download('Star-Gaze-test-plan.geojson','application/geo+json',JSON.stringify(data,null,2))
  })
 }
 const mapParams=params=>({first:true,region:params.get('region'),zone:params.get('zone'),stage:params.get('stage'),layer:params.get('layer')})
 async function start(){
  list()
  const t=initial.get('tab')||(initial.has('stop')||initial.get('view')?initial.get('view')==='street'?'street':'aerial':'city'),id=initial.get('survey')
  atlas.updateData(audit,canMap(),true)
  if(!id){
   if(['plan','analysis','aerial','street'].includes(t))go(t,+initial.get('rank'))
   else go('city',null,mapParams(initial))
  }
  try{
   if(local){
    try{saved=(await storage('getAll')).sort((a,b)=>b.created.localeCompare(a.created))}catch{}
    list()
   }else await refresh()
   if(id)await activate(id,t)
   else if(!local){
    const before=seq
    const result=await request('/api/testing?id='+seed.id)
    if(before===seq&&active()){
     audit=result.audit;generated=result.generated;list()
     if(tab==='analysis')analysis()
     else if(tab==='plan'){cleanup?.();plan()}
     if(atlas.differs(audit))atlas.updateData(audit,canMap(),active(),current.utcOffset)
    }
   }
  }catch(e){announce(e.message)}
  if(id&&id!==current.id&&active())go('city',null,mapParams(initial))
  else if(id&&t==='plan'&&initial.get('rank'))go('plan',+initial.get('rank'))
  else if(id&&t==='city')go('city',null,mapParams(initial))
  if(t==='upload')upload()
  if(t==='devices')devices()
  if(t==='account')identity()
  if(!local){
   let running=false
   const poll=async()=>{
    if(document.hidden||running)return
    running=true
    try{await refresh(true)}catch{if(account)announce('Server unavailable. Retrying survey updates.')}finally{running=false}
   }
   setInterval(poll,12000);document.addEventListener('visibilitychange',poll)
   window.addEventListener('pageshow',e=>{if(e.persisted)poll()})
  }
 }
 // History replacements made by the controls do not emit hashchange. Follow
 // same-document links from the field guide or the browser location bar.
 window.addEventListener('hashchange',async()=>{
  const dest=new URLSearchParams(location.hash.slice(1)), t=dest.get('tab'),id=dest.get('survey')
  if(modal.open)close()
  if($('guide').open)$('guide').close()
  if(!t&&dest.has('stop')){location.reload();return}
  try{
   if(id&&id!==current.id)await activate(id,'analysis')
   if(t==='upload')upload()
   else if(t==='devices')devices()
   else if(t==='account')identity()
   else go(t||'city',Number(dest.get('rank')),(!t||t==='city')?{...mapParams(dest),action:'home'}:undefined)
  }catch(e){announce(e.message)}
 })
 start().catch(e=>announce(e.message))
 return {go}
}

