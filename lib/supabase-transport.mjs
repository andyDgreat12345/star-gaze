import {signBridge} from './bridge-auth.mjs';
export async function callSupabaseBridge(config,owner,action,data={},fetcher=fetch){
 if(!config.url||!config.privateJwk)throw Error('Supabase storage is selected but the server connection is incomplete.');
 const url=new URL(config.url);
 if(url.protocol!=='https:')throw Error('The Supabase bridge requires HTTPS.');
 const body=JSON.stringify({action,owner,...data});
 const headers=await signBridge(body,typeof config.privateJwk==='string'?JSON.parse(config.privateJwk):config.privateJwk);
 const response=await fetcher(url,{method:'POST',headers,body,signal:AbortSignal.timeout(45000)});
 let value;try{value=await response.json();}catch{throw Error('The Supabase bridge returned an invalid response.');}
 if(!response.ok)throw Error(value?.error??'Supabase storage request failed.');
 return value;
}
