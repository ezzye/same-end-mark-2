// Budget a *first copy*. A provider replaces the host's normal first send on selected
// media fragments. It cannot create spare origin capacity or be the only copy.
export const WEB_SHARE = 0.25;
export const SEED_READY = 'edge-stream/seed-ready';
export const SEED_OFF = 'edge-stream/seed-off';
export const SEED_MISS = 'edge-stream/seed-miss';
export type CapacitySample = {
  viewers:number; hostBps:number|null; busyShare:number;
  relayStreams:number; mediaBps:number;
};
// Keep measured headroom for signalling, retransmission and bitrate variation.
// A genuinely idle origin with spare supply does not need an extra web seed.
export function fraction({viewers,hostBps,busyShare,relayStreams,mediaBps}:CapacitySample){
  if(!Number.isSafeInteger(viewers)||viewers<2||!hostBps||hostBps<=0||!(mediaBps>0)||
    ![hostBps,relayStreams,mediaBps,busyShare].every(Number.isFinite)||busyShare<0||busyShare>1)return 0;
  const need=(viewers-1)*mediaBps;
  const free=Math.max(0,0.90*hostBps-mediaBps)+Math.max(0,relayStreams)*mediaBps;
  // Uploading the original already costs the sharer one stream. Occupancy
  // alone cannot justify diverting any of that uplink to the web seed.
  return Math.min(WEB_SHARE,Math.max(0,need-free)/need);
}

export function seedLedger(){
  let last=0,produced=0,reserved=0,debt=0,attempts=0,target=0;
  return {
    reserve(sequence:number,bytes:number,share:number,idle=true,trial=false){
      if(!Number.isSafeInteger(sequence)||sequence<=last||!Number.isSafeInteger(bytes)||bytes<=0||
         !Number.isSafeInteger(produced+bytes))return false;
      last=sequence;produced+=bytes;
      target=Number.isFinite(share)?Math.min(WEB_SHARE,Math.max(0,share)):0;
      // The host may request one actual fragment even if the room has ample peer supply.
      // It still pays the same byte budget and cannot enqueue behind another upload.
      if(trial&&idle&&reserved+bytes<=WEB_SHARE*produced){
        reserved+=bytes;debt=0;attempts++;return true;
      }
      if(!target){debt=0;return false;}
      debt=Math.min(2*bytes,debt+bytes*target);
      if(!idle||debt<bytes||reserved+bytes>WEB_SHARE*produced)return false;
      // No refunds, even on rejection or timeout. No retries on the same sequence.
      reserved+=bytes;debt-=bytes;attempts++;return true;
    },
    snapshot:()=>({produced,reserved,attempts,target}),
    reset(){last=produced=reserved=debt=attempts=target=0;},
  };
}
