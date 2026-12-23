import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash,randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
const derive=promisify(scrypt);
export const identity=new AsyncLocalStorage();
export const getChatGPTUser=async()=>identity.getStore()??null;
export const readOwner=user=>user?.userId??'stargaze-public';
export const canPublish=user=>!!user?.reviewer;
const digest=value=>createHash('sha256').update(value).digest('hex');
export function openIdentity(dir){
 const db=new DatabaseSync(path.join(dir,'accounts.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE,salt TEXT NOT NULL,hash BLOB NOT NULL,reviewer INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,owner TEXT NOT NULL,name TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',requested TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,reviewer TEXT,decided TEXT,public_id TEXT);
 CREATE TABLE IF NOT EXISTS limits(bucket TEXT PRIMARY KEY,count INTEGER NOT NULL,expires INTEGER NOT NULL);`);
 return db;
}
export function budget(db,bucket,maximum,windowMs){
 const now=Date.now();db.prepare('DELETE FROM limits WHERE expires<=?').run(now);
 const count=db.prepare('INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count').get(bucket,now+windowMs).count;
 if(count>maximum)throw Object.assign(Error('Too many requests. Please try again later.'),{status:429});
}
export async function authenticate(db,name,password,register){
 if(!/^[a-z0-9_-]{3,40}$/.test(name)||typeof password!=='string'||password.length<12||password.length>128)throw Error('Choose a username of 3–40 letters, digits, underscores or hyphens, and a password of 12–128 characters.');
 let account=db.prepare('SELECT * FROM accounts WHERE name=?').get(name);
 if(register){
  if(account)throw Error('That username is already in use.');
  const salt=randomBytes(16).toString('hex'),hash=await derive(password,salt,64),id='mac-'+randomUUID();
  db.prepare('INSERT INTO accounts(id,name,salt,hash) VALUES(?,?,?,?)').run(id,name,salt,hash);account={id};
 }else{
  const calculated=await derive(password,account?.salt??'stargaze-dummy-salt',64);
  if(!account||!timingSafeEqual(account.hash,calculated))throw Error('Username or password did not match.');
 }
 const token=randomBytes(32).toString('base64url');db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
 db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),account.id,Date.now()+7*86400000);return token;
}
export function visitor(db,token){if(!token)return null;const row=db.prepare('SELECT a.id AS userId,a.name AS displayName,a.reviewer FROM accounts a JOIN sessions s ON s.owner=a.id WHERE s.token=? AND s.expires>?').get(digest(token),Date.now());return row??null;}
export function logout(db,token){if(token)db.prepare('DELETE FROM sessions WHERE token=?').run(digest(token));}
