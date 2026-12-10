// Live peer control metadata only. Object bytes still travel through the peer engine or the helper.
import type {ObjectDescriptor} from './contracts';
import {WEB_PUT_TIMEOUT_MS, type WebSourceUploader} from './web-source';

export const WEB_JOIN='edge-stream/web-join',WEB_GROUP='edge-stream/web-group';
export const WEB_WANT='edge-stream/web-want',WEB_SENDING='edge-stream/web-sending',WEB_READY='edge-stream/web-ready',WEB_CANCEL='edge-stream/web-cancel';
type HostOptions={
  upload:WebSourceUploader; lifetimeSeconds:number; fragmentMs:number; now():number;
  epoch():string; current(d:ObjectDescriptor):boolean; member(peer:string):boolean;
  init():ObjectDescriptor|undefined; receiveOnly(peer:string):boolean;
  worthwhile():boolean; short():boolean; opening():boolean; read(d:ObjectDescriptor):Uint8Array|undefined;
  send(peer:string,head:object):boolean;
};

// One request per admitted viewer and at most one new media PUT per fragment interval for the room.
// Uploading an init does not by itself authorise or schedule any programme media.
export function createWebDemandSource(o:HostOptions){
  const requests=new Map<string,{d:ObjectDescriptor;at:number;ahead:boolean}>(),attempts=new Map<string,number>();
  const lastHint=new Map<string,number>();
  const leaves=new Map<string,number>(),announcedGroup=new Set<string>();
  function activeLeaf(id:string){
    return o.member(id)&&o.receiveOnly(id)&&o.now()-(leaves.get(id)??-Infinity)<=30_000;
  }
  function eligibleLeaves(){
    for(const id of leaves.keys())if(!activeLeaf(id))leaves.delete(id);
    return [...leaves.keys()];
  }
  function updateGroup(){
    const init=o.init();if(!init||!o.current(init))return;
    const eligible=eligibleLeaves(),group=new Set(eligible.length>=2?eligible:[]);
    for(const id of new Set([...group,...announcedGroup])){
      const enabled=group.has(id);
      if(!enabled&&requests.get(id)?.ahead)requests.delete(id);
      if(enabled===announcedGroup.has(id))continue;
      if(o.member(id)&&!o.send(id,{capability:WEB_GROUP,epochId:o.epoch(),sequence:0,infoHash:init.infoHash,enabled}))continue;
      if(enabled)announcedGroup.add(id);else announcedGroup.delete(id);
    }
  }
  function finished(d:ObjectDescriptor){
    updateGroup();
    if(o.current(d)){
      // A completed PUT can still serve another admitted leaf after its first requester found a peer copy.
      for(const id of eligibleLeaves()){
        if(!announcedGroup.has(id))continue;
        if(o.send(id,{capability:WEB_READY,epochId:o.epoch(),sequence:d.sequence,infoHash:d.infoHash,shared:true})&&requests.get(id)?.d===d)requests.delete(id);
      }
    }
    pump();
  }
  const requestLifetime=Math.max(2*WEB_PUT_TIMEOUT_MS,4*o.fragmentMs);
  let nextPut=-Infinity;
  function currentRequests(d:ObjectDescriptor){
    const now=o.now();
    return [...requests].filter(([peer,request])=>request.d===d&&o.member(peer)&&now-request.at<requestLifetime&&
      (!request.ahead||announcedGroup.has(peer)&&activeLeaf(peer)));
  }
  function wanted(d:ObjectDescriptor){
    if(!o.current(d)||!o.worthwhile())return false;
    const interested=currentRequests(d);
    // A lone request cannot spend a pressured uplink. Speculation at startup also needs corroboration.
    return interested.length>=2||interested.length===1&&!o.short()&&!(interested[0][1].ahead&&o.opening());
  }
  function sending(d:ObjectDescriptor){
    // Sent after signing, when these viewers' common copy is starting its actual PUT. Only ready permits a GET.
    const interested=currentRequests(d);
    if(interested.length<2)return;
    for(const [peer,request] of interested)if(request.ahead){
      o.send(peer,{capability:WEB_SENDING,epochId:o.epoch(),sequence:d.sequence,infoHash:d.infoHash});
    }
  }
  function pump(){
    updateGroup();const now=o.now();
    for(const [hash,at] of attempts)if(now-at>=WEB_PUT_TIMEOUT_MS)attempts.delete(hash);
    for(const [peer,{d,at}] of requests){
      if(!o.member(peer)||!o.current(d)||now-at>=requestLifetime){requests.delete(peer);continue;}
      const uploaded=o.upload.lastUpload(d.sha256);
      if(uploaded!==undefined&&now-uploaded<o.lifetimeSeconds*500){
        if(o.send(peer,{capability:WEB_READY,epochId:o.epoch(),sequence:d.sequence,infoHash:d.infoHash}))requests.delete(peer);
        continue;
      }
      if(now<nextPut||attempts.has(d.sha256)||!wanted(d))continue;
      const bytes=o.read(d);
      if(!bytes){requests.delete(peer);continue;}
      nextPut=now+o.fragmentMs;attempts.set(d.sha256,now);
      o.upload.offer(d,bytes,true,()=>wanted(d),()=>finished(d),()=>sending(d));
    }
  }
  return {
    join(peer:string,ready:boolean){
      if(!o.member(peer))return;
      if(ready&&o.receiveOnly(peer))leaves.set(peer,o.now());else leaves.delete(peer);
      updateGroup();
    },
    want(peer:string,d:ObjectDescriptor,ahead?:boolean){
      if(!o.member(peer)||!o.current(d)||d.kind!=='media')return;
      const now=o.now(),old=requests.get(peer);
      // Replayed ready objects cannot produce an unbounded stream of acknowledgements.
      if(now-(lastHint.get(peer)??-Infinity)<250||old?.d===d||old&&now-old.at<o.fragmentMs)return;
      // Older grouped viewers did not distinguish a common lookahead from their own cursor.
      lastHint.set(peer,now);requests.set(peer,{d,at:now,ahead:ahead??announcedGroup.has(peer)});pump();
    },
    cancel(peer:string,hash:string){if(requests.get(peer)?.d.infoHash===hash)requests.delete(peer);},
    forget(peer:string){requests.delete(peer);lastHint.delete(peer);leaves.delete(peer);announcedGroup.delete(peer);updateGroup();},
    pump,
    reset(){requests.clear();attempts.clear();lastHint.clear();leaves.clear();announcedGroup.clear();nextPut=-Infinity;},
  };
}
