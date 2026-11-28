// Passes an encrypted notification on to a browser's push service (ADR-123).
// Push services refuse requests sent straight from a web page, so the owner's browser encrypts the message and the
// coordinator signs and forwards it. The address and the message are used for the one request and are never kept or logged.
import {createPrivateKey,createPublicKey,sign} from 'node:crypto';

// The push services of the browsers that support Web Push. Anything else is refused, so this cannot be used to
// reach an arbitrary address.
const PUSH_HOSTS=[/^fcm\.googleapis\.com$/,/^android\.googleapis\.com$/,/^[a-z0-9-]+\.push\.services\.mozilla\.com$/,
 /^([a-z0-9-]+\.)?push\.apple\.com$/,/^[a-z0-9-]+\.notify\.windows\.com$/];
export const PUSH_LIMITS={endpoint:700,message:1200,ttlSeconds:3600};
const b64url=value=>typeof value==='string'&&/^[A-Za-z0-9_-]+$/.test(value);

/** The exact address a notification may be sent to, or nothing. */
export function pushEndpoint(value,extraOrigins=[]){
 if(typeof value!=='string'||value.length>PUSH_LIMITS.endpoint)return;
 let url;try{url=new URL(value)}catch{return}
 if(url.username||url.password||url.hash||url.href!==value)return;
 if(extraOrigins.includes(url.origin))return url;
 if(url.protocol!=='https:'||url.port||!PUSH_HOSTS.some(host=>host.test(url.hostname)))return;
 return url;
}

/**
 * `privateKey` is the 32-byte P-256 private value in base64url, kept as a secret. `subject` is a mailto: or https:
 * contact the push services may use. Returns nothing when no key is set: notifications are then off.
 */
export function makePushRelay({privateKey,subject,fetch:send=globalThis.fetch,now=Date.now,extraOrigins=[]}={}){
 if(!b64url(privateKey)||privateKey.length!==43||!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/.test(subject??''))return;
 let key,publicKey;
 try{
  // The public point is worked out from the private value, so only the one secret is configured.
  const pkcs8=Buffer.concat([Buffer.from('3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420','hex'),Buffer.from(privateKey,'base64url')]);
  key=createPrivateKey({key:pkcs8,format:'der',type:'pkcs8'});
  const jwk=createPublicKey(key).export({format:'jwk'});
  publicKey=Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,'base64url'),Buffer.from(jwk.y,'base64url')]).toString('base64url');
 }catch{return}
 const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
 const token=audience=>{
  const unsigned=part({typ:'JWT',alg:'ES256'})+'.'+part({aud:audience,exp:Math.floor(now()/1000)+12*60*60,sub:subject});
  return unsigned+'.'+sign('sha256',Buffer.from(unsigned),{key,dsaEncoding:'ieee-p1363'}).toString('base64url');
 };
 return {
  /** What a browser subscribes with. */
  publicKey,
  extraOrigins,
  /** Sends one encrypted message. Reports only whether it went and whether the address is finished. */
  async send(endpoint,message){
   const url=pushEndpoint(endpoint,extraOrigins);
   if(!url||!b64url(message)||message.length>PUSH_LIMITS.message)throw Error('Invalid notification');
   let status=0;
   try{
    const reply=await send(url.href,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(8000),body:Buffer.from(message,'base64url'),headers:{
     Authorization:`vapid t=${token(url.origin)}, k=${publicKey}`,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',
     TTL:String(PUSH_LIMITS.ttlSeconds),Urgency:'normal'}});
    status=reply.status;
    // The response body is untrusted and is not needed. Never buffer it: a push
    // service could otherwise consume arbitrary memory before the timeout.
    try{reply.body?.cancel?.()?.catch(()=>{})}catch{}
   }catch{/* The push service could not be reached. Nothing about the address is recorded. */}
   return {sent:status>=200&&status<300,gone:status===404||status===410};
  },
 };
}
