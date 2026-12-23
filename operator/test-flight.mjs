// Run by the test-flight LaunchAgent. The Data Lab checks this private file before accepting the tunnel host.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {parseEnv} from 'node:util';
const base=process.argv[3]||join(homedir(),'Library/Application Support/Star Gaze');
let config={};
try{config=parseEnv(readFileSync(join(base,'service.env'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
const port=Number(config.PORT||5187);
if(!Number.isInteger(port)||port<=0||port>65535)throw Error('Invalid Data Lab port.');
const dir=config.STAR_GAZE_DATA||base,file=join(dir,'public-test-flight-url.txt');
mkdirSync(dir,{recursive:true,mode:0o700});
if(config.PUBLIC_ORIGIN){
 const url=new URL(config.PUBLIC_ORIGIN);
 if(!['localhost','127.0.0.1'].includes(url.hostname)&&!url.hostname.endsWith('.trycloudflare.com'))throw Error('The Data Lab already has a dedicated public hostname.');
}
rmSync(file,{force:true});
const child=spawn(process.argv[2],['tunnel','--no-autoupdate','--protocol','http2','--url','http://127.0.0.1:'+port],{stdio:['ignore','pipe','pipe']});
// The power assertion ends with the tunnel process and applies only on AC power.
if(process.platform==='darwin')spawn('/usr/bin/caffeinate',['-s','-w',String(process.pid)],{stdio:'ignore'}).unref();
let origin='',published=false,stopping=false;
function stop(){stopping=true;child.kill('SIGTERM');}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
function handle(line){
 if(/Unauthorized: Tunnel not found/i.test(line)){
  console.error('Temporary address expired. Requesting a replacement.');child.kill('SIGTERM');return;
 }
 const address=line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=[\s|]|$)/);
 if(address)origin=address[0];
 if(origin&&!published&&line.includes('Registered tunnel connection')){
  const tmp=file+'.'+process.pid;
  writeFileSync(tmp,origin+'\n',{mode:0o600});renameSync(tmp,file);published=true;
  console.log('Public map at '+origin);
 }
 if(/\b(?:ERR|WRN)\b/.test(line))console.error(line);
}
for(const stream of [child.stdout,child.stderr])createInterface({input:stream}).on('line',handle);
child.on('error',error=>console.error('Tunnel startup failed:',error.message));
child.on('close',()=>{rmSync(file,{force:true});process.exitCode=stopping?0:1;});
