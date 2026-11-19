import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import {b64,unb64,createSourceIdentity} from './authority';
import type {PublisherIdentityState} from './publisher-control';

// A resumed member and its publisher key must be restored together.
const KEY='same-end-direct-viewer-session-v2', LEGACY='same-end-direct-viewer-session-v1';
type Session={roomId:string;key:string;expiresAt:number;identity:NonNullable<PublisherIdentityState['identity']>;member:string};
let cached:Session|undefined, version=0;
const validKey=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const digest=async(key:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const check=(current:()=>boolean,v:number)=>{if(v!==version||!current())throw new DOMException('Join cancelled','AbortError')};
export async function directViewerSession(storage:Storage|undefined,roomId:string,random:()=>string,current:()=>boolean=()=>true,now=Date.now()):Promise<Session>{
 const v=++version;
 if(cached?.roomId===roomId&&cached.expiresAt>now){check(current,v);return cached}
 let saved:any;
 try{saved=JSON.parse(storage?.getItem(KEY)||'null')}catch{/* Unavailable or corrupt storage gets a fresh session. */}
 if(saved&&saved.roomId===roomId&&validKey(saved.key)&&validKey(saved.publicKey)&&typeof saved.privateKey==='string'&&saved.privateKey.length<=256&&Number.isSafeInteger(saved.expiresAt)&&saved.expiresAt>now&&saved.expiresAt<=now+ROOM_LIFETIME_MS){
  try{
   const privateKey=await crypto.subtle.importKey('pkcs8',unb64(saved.privateKey),{name:'Ed25519'},true,['sign']);
   const publicKey=await crypto.subtle.importKey('raw',unb64(saved.publicKey),{name:'Ed25519'},false,['verify']);
   const challenge=new TextEncoder().encode('same-end-direct-viewer-identity-v2');
   const signature=await crypto.subtle.sign('Ed25519',privateKey,challenge);
   if(!await crypto.subtle.verify('Ed25519',publicKey,signature,challenge))throw Error('Key pair mismatch');
   const member=await digest(saved.key);check(current,v);
   cached={roomId,key:saved.key,expiresAt:saved.expiresAt,identity:{privateKey,publicKey:saved.publicKey},member};return cached;
  }catch(error){check(current,v);/* Never trust a label or an unverified key pair. */}
 }
 const key=random(),identity=await createSourceIdentity(),member=await digest(key);
 const encoded=b64(new Uint8Array(await crypto.subtle.exportKey('pkcs8',identity.privateKey)));check(current,v);
 const result={roomId,key,expiresAt:now+ROOM_LIFETIME_MS,identity,member};
 try{storage?.setItem(KEY,JSON.stringify({roomId,key,expiresAt:result.expiresAt,publicKey:identity.publicKey,privateKey:encoded}));storage?.removeItem(LEGACY)}catch{/* In-memory identity is still usable for this page. */}
 cached=result;return result;
}
export function clearDirectViewerSession(storage:Storage|undefined){version++;cached=undefined;try{storage?.removeItem(KEY);storage?.removeItem(LEGACY)}catch{/* Storage may be unavailable. */}}
