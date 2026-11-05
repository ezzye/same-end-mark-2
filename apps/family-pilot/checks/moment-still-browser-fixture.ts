import {BufferTarget,CanvasSource,Mp4OutputFormat,Output} from 'mediabunny';
import {extractClipStill} from '../src/clip-still-source';
import {createSourceIdentity,randomKey} from '../src/authority';
import {createPeerEngine} from '../src/peer-engine';
import {createClipRoom} from '../src/clip-room';
import {createClipStillRoom} from '../src/clip-still-room';
import {validateClipStillCard} from '../src/clip-still-contract';

const until=async(fn:()=>boolean,label:string)=>{const end=performance.now()+15000;while(!fn()){if(performance.now()>end)throw Error(label+' timeout');await new Promise(r=>setTimeout(r,30))}};
// Synthetic local frames; two production peer engines and room implementations in one browser.
export async function verifyMomentStill(){
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d')!;
 const join=(a:Uint8Array,b:Uint8Array)=>{const out=new Uint8Array(a.length+b.length);out.set(a);out.set(b,a.length);return out};
 let ftyp:Uint8Array|undefined,init:Uint8Array|undefined,moof:{bytes:Uint8Array;at:number}|undefined;
 const fragments:{bytes:Uint8Array;at:number}[]=[];
 const format=new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:1.8,
  onFtyp:b=>{ftyp=b.slice()},onMoov:b=>{if(!ftyp)throw Error('Missing fixture ftyp');init=join(ftyp,b)},
  onMoof:(b,_position,timestamp)=>{if(moof||!Number.isFinite(timestamp))throw Error('Invalid fixture fragment');moof={bytes:b.slice(),at:timestamp}},
  onMdat:b=>{if(!moof)throw Error('Missing fixture moof');fragments.push({bytes:join(moof.bytes,b),at:moof.at});moof=undefined}});
 const output=new Output({format,target:new BufferTarget()});
 const source=new CanvasSource(canvas,{codec:'avc',bitrate:200000,keyFrameInterval:2});output.addVideoTrack(source,{frameRate:1});await output.start();
 for(let t=0;t<40;t++){ctx.fillStyle=t>=24&&t<36?'#1648e8':'#e52b1a';ctx.fillRect(0,0,320,180);await source.add(t,1)}await output.finalize();
 if(!init||moof||!fragments.length)throw Error('Incomplete generated fixture');
 const mime='video/mp4; codecs="avc1.42001e"',base={track:'muxed' as const,mime,codecConfigId:'synthetic-avc'};
 const objects=[{...base,kind:'init' as const,sequence:0,mediaStartMs:0,durationMs:0,bytes:init},...fragments.map((fragment,i)=>{const start=Math.round(fragment.at*1000),end=i+1<fragments.length?Math.round(fragments[i+1].at*1000):40000;if(start<0||end<=start||end-start>6000)throw Error('Invalid generated fragment timing');return {...base,kind:'media' as const,sequence:i+1,mediaStartMs:start,durationMs:end-start,bytes:fragment.bytes}})];
 const identity=await createSourceIdentity(),roomId=randomKey(),ids=['aaaaaaaaaaaaaaaa','bbbbbbbbbbbbbbbb'];
 const rooms=[createClipRoom(),createClipRoom()],stills=[createClipStillRoom(),createClipStillRoom()];let engines:ReturnType<typeof createPeerEngine>[]=[];const connected=new Set<number>(),chat=new Set<number>();let signalFailures=0;
 try{
  engines=ids.map((id,i)=>createPeerEngine({selfId:id,roomId,iceServers:[],chatAllowed:()=>true,canServe:()=>true,sendSignal:(_to,data)=>queueMicrotask(()=>void engines[1-i].handleSignal(id,data).catch(()=>signalFailures++)),onState:(_id,state)=>{if(state==='connected')connected.add(i);else if(['failed','closed','disconnected'].includes(state))connected.delete(i)},onChatState:(_id,ready)=>{if(ready)chat.add(i);else chat.delete(i)},onChatMessage:(peer,raw)=>{if(!rooms[i].receive(peer,raw))stills[i].receive(peer,raw)}}));
  for(let i=0;i<2;i++){const base={roomId,sourceKey:identity.publicKey,engine:engines[i],privateKey:i===0?identity.privateKey:undefined,current:()=>true,peers:()=>[ids[1-i]],send:(id:string,raw:string)=>engines[i].sendChat(id,raw),canForward:()=>true,changed:()=>{}};rooms[i].attach(base);stills[i].attach({...base,card:id=>rooms[i].list().find(c=>c.clipId===id)})}
  await engines[1].connect(ids[0],false);await engines[0].connect(ids[1],true);await until(()=>connected.size===2&&chat.size===2,'peer channels');if(signalFailures)throw Error('Peer signaling failed');
  const card=await rooms[0].publish('Generated fixture',objects,40000,new AbortController().signal);
  await until(()=>rooms[1].list().some(c=>c.clipId===card.clipId)&&rooms[1].available(card.clipId)>0,'peer clip announcement');
  const input=await rooms[1].audioInput(card.clipId,new AbortController().signal);
  if(input.card.signature!==card.signature||input.card.manifest.sha256!==card.manifest.sha256)throw Error('Clip binding changed');
  const baseline=await extractClipStill(input.card,input.parts,new AbortController().signal),focused=await extractClipStill(input.card,input.parts,new AbortController().signal,{startMs:24000,endMs:37000});
  const pixel=async(data:Uint8Array)=>{const bmp=await createImageBitmap(new Blob([new Uint8Array(data).buffer]));const c=new OffscreenCanvas(1,1),x=c.getContext('2d')!;x.drawImage(bmp,0,0,1,1);bmp.close();return Array.from(x.getImageData(0,0,1,1).data)};
  const red=await pixel(baseline.bytes),blue=await pixel(focused.bytes);
  if(!(baseline.atMs===5000&&focused.atMs===30000&&red[0]>red[2]+100&&blue[2]>blue[0]+100))throw Error('Unexpected decoded scene or frame time');
  const signed=await stills[0].publish(card,focused,new AbortController().signal);
  await until(()=>stills[1].list().some(c=>c.clipId===card.clipId)&&stills[1].available(card.clipId)>0,'peer still announcement');
  const received=stills[1].list().find(c=>c.clipId===card.clipId)!;validateClipStillCard(received,roomId,identity.publicKey,input.card);
  if(received.signature!==signed.signature||received.atMs!==focused.atMs||received.manifestSha256!==card.manifest.sha256)throw Error('Still binding or decoded time changed');
  const peer=await stills[1].download(card.clipId,new AbortController().signal),peerPixel=await pixel(peer);if(peerPixel[2]<=peerPixel[0]+100)throw Error('Peer asset scene changed');
  return {baselineAtMs:baseline.atMs,requestedAtMs:30500,focusedAtMs:focused.atMs,signedAtMs:received.atMs,baselinePixel:red,focusedPixel:blue,peerPixel,peerClipVerified:true,peerAssetVerified:true};
 }finally{stills.forEach(x=>x.clear());rooms.forEach(x=>x.clear());engines.forEach(x=>x.close())}
}
