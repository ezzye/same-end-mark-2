// What this device has been seen to upload, and whether that was all it had (ADR-131).
//
// Each fragment sent to a neighbour is one stretch of time and a number of bytes. Laid end to end, the stretches
// say how long the device was sending, and the bytes over that time say how fast. Sending at once to two
// neighbours counts the time once. A device that was sending for most of the last half minute is "pressed": the
// figure is close to all its link carries. A device that was mostly idle has more than it has shown.
export type UploadPressure={
  /** One finished upload: when it ended, how long it took, how big it was. */
  add(endedMs:number,elapsedMs:number,bytes:number):void;
  snapshot(nowMs:number):{bitsPerSecond:number|null;pressed:boolean;busyShare:number;uploads:number};
  reset():void;
};

export function createUploadPressure(o:{windowMs?:number;pressedShare?:number;fewest?:number}={}):UploadPressure{
  const windowMs=o.windowMs??30_000,pressedShare=o.pressedShare??0.7,fewest=o.fewest??4;
  let sent:{from:number;to:number;bytes:number}[]=[],first:number|undefined;
  return {
    add(endedMs,elapsedMs,bytes){
      if(!(elapsedMs>0)||!(bytes>0)||!Number.isFinite(endedMs))return;
      first??=endedMs-elapsedMs;
      sent.push({from:endedMs-elapsedMs,to:endedMs,bytes});
      if(sent.length>512)sent.shift();
    },
    snapshot(nowMs){
      const since=nowMs-windowMs;
      sent=sent.filter(s=>s.to>since);
      if(sent.length<fewest||first===undefined)return {bitsPerSecond:null,pressed:false,busyShare:0,uploads:sent.length};
      let busy=0,end=-Infinity,bytes=0;
      for(const s of [...sent].sort((a,b)=>a.from-b.from)){
        const from=Math.max(s.from,since,end);
        if(s.to>from){busy+=s.to-from;end=s.to;}
        // An upload that began before the window counts for the part of it inside.
        bytes+=s.bytes*Math.min(1,(s.to-Math.max(s.from,since))/(s.to-s.from));
      }
      const watched=Math.min(windowMs,nowMs-first),busyShare=watched>0?Math.min(1,busy/watched):0;
      return {bitsPerSecond:busy>0?Math.round(bytes*8000/busy):null,pressed:watched>=windowMs/3&&busyShare>=pressedShare,busyShare:Math.round(busyShare*100)/100,uploads:sent.length};
    },
    reset(){sent=[];first=undefined;},
  };
}
