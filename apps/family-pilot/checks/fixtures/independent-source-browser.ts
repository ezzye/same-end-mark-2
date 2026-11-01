import {startPublisher} from '../../src/media-source';
import {createIndependentSource} from '../../src/independent-source';
import {verifyHeadV2} from '../../src/authority-v2';

(window as any).runIndependentSource = async () => {
  const pair = await crypto.subtle.generateKey({name:'Ed25519'}, true, ['sign','verify']) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
  const sourceKey = btoa(String.fromCharCode(...raw)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const errors:string[] = [], heads:any[] = [], descriptors:any[] = [];
  const abort = new AbortController(); let current = true;
  const engine = {put: async (input:any) => {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',input.bytes));
    const sha256 = Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
    const {bytes,...rest}=input;
    const descriptor={...rest,lengthBytes:bytes.length,sha256,infoHash:sha256.slice(0,40)};
    descriptors.push(descriptor); return descriptor;
  }};
  const source = createIndependentSource({engine:engine as any,roomId:'room',sourceKey,privateKey:pair.privateKey,epochId:'A'.repeat(43),roomExpiresAtMs:Date.now()+120000,iceServers:[],signal:abort.signal,isCurrent:()=>current,sendHead:head=>heads.push(head),onError:e=>errors.push(e.message)});
  const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;const ctx=canvas.getContext('2d')!;let frame=0;
  const draw=()=>{ctx.fillStyle=frame++%2?'white':'black';ctx.fillRect(0,0,160,90);};draw();const timer=setInterval(draw,50);
  const ac=new AudioContext(),destination=ac.createMediaStreamDestination(),osc=ac.createOscillator();osc.frequency.value=440;osc.connect(destination);osc.start();await ac.resume();
  const stream=canvas.captureStream(20);stream.addTrack(destination.stream.getAudioTracks()[0]);let publisher:Awaited<ReturnType<typeof startPublisher>>|undefined;
  try {
    publisher=await startPublisher(stream,{signal:abort.signal,width:160,height:90,frameRate:20,videoBitrate:200000,audioBitrate:64000,fragmentSeconds:1,onState:(state,detail)=>{if(state==='error')errors.push(detail||state)},onObject:source.onMuxedObject,experimentalAudio:source.audio,onMuxedTimingObject:source.onMuxedTimingObject,onMuxedTimingError:source.onMuxedTimingError});
    await Promise.race([source.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('source ready timeout')),9000))]);
    await new Promise(resolve=>setTimeout(resolve,2500));
    await publisher.stop();const videoStatus=await publisher.muxedTimingSettled!();const audioStatus=await source.audio.whenSettled();await source.finish();publisher=undefined;
    let previous:any;for(const head of heads) previous=await verifyHeadV2(head,'room',sourceKey,previous);
    const stats=source.stats(),last=heads.at(-1),before=heads.length;source.close();current=false;await new Promise(resolve=>setTimeout(resolve,100));
    return {errors,headCount:heads.length,lateHeads:heads.length-before,videoStatus,audioStatus,stats,last,descriptors};
  } finally {source.close();abort.abort();if(publisher)await publisher.stop().catch(()=>{});clearInterval(timer);stream.getTracks().forEach(track=>track.stop());osc.stop();await ac.close();}
};
