// Which request a person answers next when more are waiting than they can send at once (ADR-126). What is about
// to play goes first. After that, people who pass the stream on are answered before people who only receive, and
// a fragment this person has sent least goes before one already sent: each copy that reaches someone who shares
// is a copy the others no longer need from here.

export type ServeRequest={peer:string;fragment:string;askedAt:number;serves:boolean;urgent:boolean};

/**
 * The sharer's own rule. Once it has begun sending a fragment to someone who passes the stream on, it asks anyone
 * else who wants that fragment to wait a moment and get it from them, unless it is about to play for the asker.
 * Without this the sharer sends every fragment once per viewer and gains nothing from the room being bigger.
 */
export function sharerShouldDefer(o:{urgent:boolean;beganSendingToSharerAt:number|undefined;now:number;spreadMs:number}):boolean{
  return !o.urgent&&o.beganSendingToSharerAt!==undefined&&o.now-o.beganSendingToSharerAt<o.spreadMs;
}

export function nextToServe<R extends ServeRequest>(waiting:readonly R[],timesSent:(fragment:string)=>number):R|undefined{
  let best:R|undefined;
  const before=(a:R,b:R)=>Number(b.urgent)-Number(a.urgent)||Number(b.serves)-Number(a.serves)||
    timesSent(a.fragment)-timesSent(b.fragment)||a.askedAt-b.askedAt||a.peer.localeCompare(b.peer);
  for(const request of waiting)if(!best||before(request,best)<0)best=request;
  return best;
}
