// Server-to-server authentication. The private signing key belongs only in the
// website's runtime secrets; Supabase pins the corresponding public key.
const encode=s=>new TextEncoder().encode(s);
const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const message=(timestamp,nonce,body)=>encode(`SG1\n${timestamp}\n${nonce}\n${body}`);
// Node exports the newer JOSE alg=Ed25519; workerd expects legacy EdDSA.
// alg is optional JWK metadata. The explicit Ed25519 algorithm and crv still
// constrain the key; omitting that metadata makes the same key portable.
const portableJwk=({alg,...jwk})=>jwk;
export async function signBridge(body,privateJwk,now=Date.now()){
 const timestamp=String(Math.floor(now/1000)),nonce=crypto.randomUUID();
 const key=await crypto.subtle.importKey('jwk',portableJwk(privateJwk),{name:'Ed25519'},false,['sign']);
 const signature=b64(await crypto.subtle.sign('Ed25519',key,message(timestamp,nonce,body)));
 return {'Content-Type':'application/json','X-StarGaze-Timestamp':timestamp,'X-StarGaze-Nonce':nonce,'X-StarGaze-Signature':signature};
}
export async function verifyBridge(body,headers,publicJwk,now=Date.now()){
 if(!publicJwk)throw Error('Bridge public key has not been configured.');
 const timestamp=headers.get('x-stargaze-timestamp')??'',nonce=headers.get('x-stargaze-nonce')??'',signature=headers.get('x-stargaze-signature')??'';
 if(!/^\d{10}$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>90)throw Error('Expired or invalid request timestamp.');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce))throw Error('Invalid request nonce.');
 if(!/^[A-Za-z0-9_-]{86}$/.test(signature))throw Error('Invalid request signature.');
 const key=await crypto.subtle.importKey('jwk',portableJwk(publicJwk),{name:'Ed25519'},false,['verify']);
 if(!await crypto.subtle.verify('Ed25519',key,unb64(signature),message(timestamp,nonce,body)))throw Error('Invalid request signature.');
 const payload=JSON.parse(body);
 if(typeof payload.owner!=='string'||!payload.owner||payload.owner.length>200)throw Error('Invalid owner scope.');
 if(!['snapshot','import','raw','save_run','register_device'].includes(payload.action))throw Error('Unknown bridge operation.');
 return {payload,nonce};
}
