// A browser can resume with a WebSocket that still says OPEN after the
// coordinator has forgotten it. Check the current membership before using
// any of its peer evidence. The independent visitor echo is scoped to the
// signed page and travels over WebRTC, never via the coordinator.
const PING_MS = 12_000, RESPONSE_MS = 6_000, GAP_MS = 10_000;
const PROBE_MS = 4_000, VISITOR_MS = 8_000;

type Probe = { peer:string; head:string; id:string; at:number };
type Options = {
  now?:()=>number;
  nonce?:()=>string;
  silent:(socket:WebSocket)=>void;
  visitors:()=>string[];
  send:(peer:string,head:string,id:string)=>boolean;
};

export function keeperConnection(o:Options) {
  const now = o.now ?? Date.now;
  const nonce = o.nonce ?? (()=>crypto.randomUUID());
  let socket:WebSocket|undefined, lastTick:number|undefined;
  let sent:number|undefined, confirmed:number|undefined;
  let pending:Probe|undefined, verified:Probe|undefined, next=0;
  const fresh = (at:number|undefined,t:number,ms:number)=>at!==undefined && t>=at && t-at<ms;

  function clearVisitor(){
    verified=pending=undefined;
  }
  function reset(){
    socket=undefined;
    sent=confirmed=lastTick=undefined;
    clearVisitor();
  }
  function online(current:WebSocket|undefined) {
    const t=now();
    return !!current && current===socket && fresh(lastTick,t,GAP_MS) &&
      fresh(confirmed,t,PING_MS+RESPONSE_MS) && (sent===undefined || fresh(sent,t,RESPONSE_MS));
  }
  function fail(current:WebSocket){
    reset();
    o.silent(current);
  }
  function tick(current:WebSocket|undefined) {
    const t=now();
    if(!current || current!==socket || !fresh(lastTick,t,GAP_MS))reset();
    if(!current)return;
    socket=current;
    lastTick=t;
    if(sent!==undefined){
      if(!fresh(sent,t,RESPONSE_MS))fail(current);
      return;
    }
    if(fresh(confirmed,t,PING_MS))return;
    sent=t;
    try{current.send(JSON.stringify({type:'ping'}));}catch{fail(current);}
  }
  function pong(current:WebSocket){
    const t=now();
    if(socket!==current || !fresh(lastTick,t,GAP_MS) || !fresh(sent,t,RESPONSE_MS))return false;
    sent=undefined;
    confirmed=t;
    return true;
  }

  // Probe at most one ordinary reader at a time. A valid reply from an old
  // visitor, an earlier page or a previous membership must not renew Ready.
  function visitor(current:WebSocket|undefined,head:string|undefined) {
    if(!online(current)||!head){clearVisitor();return false;}
    const t=now(),peers=o.visitors();
    if(verified && (verified.head!==head || !peers.includes(verified.peer) ||
        !fresh(verified.at,t,VISITOR_MS)))verified=undefined;
    if(pending && (pending.head!==head || !peers.includes(pending.peer) ||
        !fresh(pending.at,t,PROBE_MS)))pending=undefined;
    if(peers.length && !pending && !fresh(verified?.at,t,PROBE_MS)){
      const peer=verified?.peer??peers[next++ % peers.length];
      const id=nonce();
      if(o.send(peer,head,id))pending={peer,head,id,at:t};
    }
    return !!verified;
  }
  function reply(current:WebSocket|undefined,peer:string,head:string,id:string){
    if(!pending || pending.peer!==peer || pending.head!==head || pending.id!==id ||
       !online(current) || !fresh(pending.at,now(),PROBE_MS) || !o.visitors().includes(peer))return false;
    verified=pending;
    pending=undefined;
    return true;
  }
  function forget(peer:string){
    if(pending?.peer===peer)pending=undefined;
    if(verified?.peer===peer)verified=undefined;
  }
  return {tick,online,pong,visitor,reply,forget,reset,clearVisitor};
}
