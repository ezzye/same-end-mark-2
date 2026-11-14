import {createHash} from 'node:crypto';
// Each admitted membership gets distinct credentials; cache remains ephemeral.
export function makeTurnProvider({fetchConfig,now=()=>Date.now(),timeoutMs=2500,retryMs=30000,maxEntries=256}={}){
 if(typeof fetchConfig!=='function')throw Error('TURN fetch required');
 const entries=new Map();let retryAt=0;
 return async function turn(identity){
  if(typeof identity!=='string'||!identity||identity.length>256)return null;
  const time=now();let state=entries.get(identity);
  if(state){entries.delete(identity);entries.set(identity,state);if(state.cached&&state.cached.expiresAtMs-time>60000)return state.cached;if(state.pending)return state.pending;}
  if(time<retryAt)return state?.cached&&state.cached.expiresAtMs-time>10000?state.cached:null;
  if(!state){
   while(entries.size>=maxEntries){const victim=[...entries].find(([,v])=>!v.pending);if(!victim)return null;entries.delete(victim[0])}
   state={};entries.set(identity,state);
  }
  state.pending=(async()=>{
   const controller=new AbortController();let timer;
   try{
    const start=now();const raw=await Promise.race([fetchConfig(controller.signal,identity),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('TURN timeout'))},timeoutMs)})]);
    if(!Array.isArray(raw)||!raw.length||raw.length>8)throw Error('Invalid TURN response');
    let ttl=Infinity;const iceServers=raw.map(entry=>{
     const {Uris,Username,Password,Ttl}=entry||{};
     if(!Array.isArray(Uris)||!Uris.length||Uris.length>8||Uris.some(u=>typeof u!=='string'||u.length>512||!/^turns?:[^\s]+$/i.test(u))||typeof Username!=='string'||!Username||Username.length>512||typeof Password!=='string'||!Password||Password.length>512||!Number.isFinite(Ttl)||Ttl<30||Ttl>86400)throw Error('Invalid TURN response');
     ttl=Math.min(ttl,Ttl);return {urls:Uris,username:Username,credential:Password};
    });
    const expiresAtMs=start+ttl*1000;if(expiresAtMs<=now()+10000)throw Error('Expired TURN response');
    state.cached={iceServers,expiresAtMs};return state.cached;
   }catch{retryAt=now()+retryMs;return state.cached&&state.cached.expiresAtMs-now()>10000?state.cached:null}
   finally{clearTimeout(timer)}
  })();
  try{return await state.pending}finally{state.pending=null}
 };
}

export async function makeKinesisTurnProvider(channelArn){
 const [{KinesisVideoClient,GetSignalingChannelEndpointCommand},{KinesisVideoSignalingClient,GetIceServerConfigCommand}]=await Promise.all([import('@aws-sdk/client-kinesis-video'),import('@aws-sdk/client-kinesis-video-signaling')]);
 const video=new KinesisVideoClient({maxAttempts:1});let signaling,endpointPending;
 return makeTurnProvider({fetchConfig:async(signal,identity)=>{
  if(!signaling){
   endpointPending??=video.send(new GetSignalingChannelEndpointCommand({ChannelARN:channelArn,SingleMasterChannelEndpointConfiguration:{Protocols:['HTTPS'],Role:'VIEWER'}}),{abortSignal:signal}).then(endpoints=>{const endpoint=endpoints.ResourceEndpointList?.find(x=>x.Protocol==='HTTPS')?.ResourceEndpoint;if(!endpoint||!/^https:\/\//.test(endpoint))throw Error('TURN endpoint unavailable');return new KinesisVideoSignalingClient({endpoint,maxAttempts:1})}).finally(()=>{endpointPending=null});
   signaling=await endpointPending;
  }
  const clientId=createHash('sha256').update(identity).digest('hex');
  try{return (await signaling.send(new GetIceServerConfigCommand({ChannelARN:channelArn,ClientId:clientId}),{abortSignal:signal})).IceServerList}catch(error){signaling=undefined;throw error}
 }});
}
