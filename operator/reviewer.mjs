import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import os from 'node:os';
const [action,name]=process.argv.slice(2);
if(!['grant','revoke'].includes(action)||!name){console.error('Usage: node reviewer.mjs grant|revoke EXISTING_USERNAME');process.exit(2);}
const dir=process.env.STAR_GAZE_DATA||path.join(os.homedir(),'Library','Application Support','Star Gaze');
const db=new DatabaseSync(path.join(dir,'accounts.sqlite'),{enableForeignKeyConstraints:true});
const changed=db.prepare('UPDATE accounts SET reviewer=? WHERE name=?').run(action==='grant'?1:0,name.toLowerCase()).changes;
db.close();if(changed!==1){console.error('Create the named account on this Mac service first.');process.exit(1);}
console.log('Reviewer access updated for '+name);
