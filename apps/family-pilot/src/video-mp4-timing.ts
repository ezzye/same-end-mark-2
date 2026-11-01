import {readBoundedMp4} from './audio-mp4-timing';
import type {AudioTimebase} from './audio-mp4-timing';
export type VideoPacketTime = {timestamp:number};
export type VideoFragmentTime = {startTicks:number;durationTicks:number};
const COMMON_SCALE=1_000_000_000, MAX_INIT=2*1024*1024,MAX_FRAGMENT=8*1024*1024,MAX_SAMPLES=512;
/** Read one video track from the existing two-track muxed fMP4; AAC remains muted in this lane. */
export class MuxedVideoMp4Timing {
  private id=0;private timescale=0;private movieTimescale=0;private editMediaTimeTicks=0;private defaultDuration=0;
  private firstCommonTicks:number;private firstPtsTicks:number|undefined;
  constructor(init:Uint8Array,firstPacketSeconds:number){
    const common=firstPacketSeconds*COMMON_SCALE;this.firstCommonTicks=Math.round(common);
    if(!Number.isFinite(common)||!Number.isSafeInteger(this.firstCommonTicks))throw Error('Invalid first video timestamp');
    const r=readBoundedMp4(init,MAX_INIT),top=r.boxes(0,init.length);r.one(top,'ftyp');const root=r.children(r.one(top,'moov'));
    const mv=r.one(root,'mvhd'),mf=r.full(mv);if(mf.version!==0&&mf.version!==1)throw Error('Unsupported movie header');this.movieTimescale=r.u32(mv,mf.p+(mf.version===1?16:8));
    const tracks=root.filter(x=>x.type==='trak');if(!tracks.length||tracks.length>2)throw Error('Unsupported muxed tracks');
    let chosen:ReturnType<typeof r.children>|undefined;
    for(const track of tracks){const c=r.children(track),md=r.children(r.one(c,'mdia')),handler=r.one(md,'hdlr'),h=r.full(handler);r.field(handler,h.p+4,4);if(String.fromCharCode(...r.bytes.subarray(h.p+4,h.p+8))==='vide'){if(chosen)throw Error('Multiple video tracks');chosen=c;}}
    if(!chosen)throw Error('Missing video track');const tk=r.one(chosen,'tkhd'),t=r.full(tk);if(t.version!==0&&t.version!==1)throw Error('Unsupported track header');this.id=r.u32(tk,t.p+(t.version===1?16:8));
    const md=r.one(r.children(r.one(chosen,'mdia')),'mdhd'),m=r.full(md);if(m.version!==0&&m.version!==1)throw Error('Unsupported media header');this.timescale=r.u32(md,m.p+(m.version===1?16:8));
    const edits=chosen.filter(x=>x.type==='edts');if(edits.length>1)throw Error('Multiple video edits');if(edits.length){const el=r.one(r.children(edits[0]),'elst'),e=r.full(el);if((e.version!==0&&e.version!==1)||r.u32(el,e.p)!==1)throw Error('Unsupported video edit');const p=e.p+4;const segmentDuration=e.version===1?r.u64(el,p):r.u32(el,p);if(segmentDuration!==0)throw Error('Unsupported finite video edit');this.editMediaTimeTicks=e.version===1?r.i64(el,p+8):r.i32(el,p+4);const at=p+(e.version===1?16:8);r.field(el,at,4);if(this.editMediaTimeTicks<0||r.view.getInt16(at)!==1||r.view.getInt16(at+2)!==0)throw Error('Unsupported video edit');}
    const trex=r.children(r.one(root,'mvex')).filter(x=>x.type==='trex'),matches=trex.filter(x=>r.u32(x,r.full(x).p)===this.id);if(matches.length!==1||!this.id||!this.timescale||!this.movieTimescale)throw Error('Invalid video defaults');const d=matches[0];this.defaultDuration=r.u32(d,r.full(d).p+8);
  }
  hasVideo(fragment:Uint8Array):boolean {
    const r=readBoundedMp4(fragment,MAX_FRAGMENT),top=r.boxes(0,fragment.length),moof=r.one(top,'moof');r.one(top,'mdat');
    const tracks=r.children(moof).filter(x=>x.type==='traf');if(!tracks.length||tracks.length>2)throw Error('Unsupported muxed fragments');
    const ids=tracks.map(track=>{const h=r.one(r.children(track),'tfhd'),f=r.full(h);return r.u32(h,f.p);});
    if(new Set(ids).size!==ids.length)throw Error('Duplicate fragment track');
    return ids.includes(this.id);
  }
  inspect(fragment:Uint8Array):{mapping:AudioTimebase;fragment:VideoFragmentTime;samples:{ptsTicks:number;durationTicks:number}[]} {
    const r=readBoundedMp4(fragment,MAX_FRAGMENT),top=r.boxes(0,fragment.length),moof=r.one(top,'moof');r.one(top,'mdat');
    const tracks=r.children(moof).filter(x=>x.type==='traf');if(!tracks.length||tracks.length>2)throw Error('Unsupported muxed fragments');
    const matching=tracks.filter(track=>{const h=r.one(r.children(track),'tfhd');return r.u32(h,r.full(h).p)===this.id;});if(matching.length!==1)throw Error('Video missing in muxed fragment');
    const children=r.children(matching[0]),header=r.one(children,'tfhd'),h=r.full(header);if(h.version!==0||(h.flags&~0x02003b)!==0)throw Error('Unsupported video tfhd');let p=h.p+4;
    if(h.flags&1){r.field(header,p,8);p+=8;}if(h.flags&2){r.field(header,p,4);p+=4;}let defaultDuration=this.defaultDuration;if(h.flags&8){defaultDuration=r.u32(header,p);p+=4;}if(h.flags&16){r.field(header,p,4);p+=4;}if(h.flags&32){r.field(header,p,4);p+=4;}
    const tfdt=r.one(children,'tfdt'),base=r.full(tfdt);if(base.version!==0&&base.version!==1)throw Error('Unsupported video tfdt');let decode=base.version===1?r.u64(tfdt,base.p):r.u32(tfdt,base.p);const firstDecode=decode;
    const samples:{ptsTicks:number;durationTicks:number}[]=[];let first:number|undefined,min=Infinity,max=-Infinity;
    const runs=children.filter(x=>x.type==='trun');if(!runs.length||runs.length>8)throw Error('Invalid video runs');
    for(const box of runs){const run=r.full(box);if((run.version!==0&&run.version!==1)||(run.flags&~0x000f05)!==0)throw Error('Unsupported video trun');p=run.p;const count=r.u32(box,p);p+=4;if(!count||samples.length+count>MAX_SAMPLES)throw Error('Invalid video sample count');if(run.flags&1){r.field(box,p,4);p+=4;}if(run.flags&4){r.field(box,p,4);p+=4;}
      for(let i=0;i<count;i++){let duration=defaultDuration,offset=0;if(run.flags&0x100){duration=r.u32(box,p);p+=4;}if(run.flags&0x200){r.field(box,p,4);p+=4;}if(run.flags&0x400){r.field(box,p,4);p+=4;}if(run.flags&0x800){offset=run.version===1?r.i32(box,p):r.u32(box,p);p+=4;}const pts=decode+offset;if(!duration||BigInt(duration)>6n*BigInt(this.timescale)||!Number.isSafeInteger(decode+duration)||!Number.isSafeInteger(pts)||!Number.isSafeInteger(pts+duration))throw Error('Invalid video sample timing');first??=pts;min=Math.min(min,pts);max=Math.max(max,pts+duration);samples.push({ptsTicks:pts,durationTicks:duration});decode+=duration;}}
    if(first===undefined||!Number.isFinite(min)||!Number.isFinite(max))throw Error('Empty video fragment');if(!Number.isSafeInteger(decode-firstDecode)||BigInt(decode-firstDecode)>6n*BigInt(this.timescale)||!Number.isSafeInteger(max-min)||BigInt(max-min)>6n*BigInt(this.timescale))throw Error('Video fragment timing exceeds the v2 limit');this.firstPtsTicks??=first;
    return {mapping:{timescale:this.timescale,movieTimescale:this.movieTimescale,editMediaTimeTicks:this.editMediaTimeTicks,firstPtsTicks:this.firstPtsTicks,firstCommonTicks:this.firstCommonTicks,commonTimescale:COMMON_SCALE},fragment:{startTicks:min,durationTicks:max-min},samples};
  }
}
/** Match source composition PTS in callback order; decode durations come from MP4 bytes. */
export function verifyVideoSamplePts(mapping:AudioTimebase,samples:{ptsTicks:number;durationTicks:number}[],packets:VideoPacketTime[]):void {
  if(samples.length>packets.length)throw Error('Muxed video samples lack source packets');
  for(let i=0;i<samples.length;i++){
    const sample=samples[i],packet=packets[i],timestamp=Math.round(packet.timestamp*mapping.commonTimescale);
    if(!Number.isSafeInteger(timestamp))throw Error('Video packet timestamp exceeds safe range');
    const delta=(BigInt(sample.ptsTicks)-BigInt(mapping.firstPtsTicks))*BigInt(mapping.commonTimescale)-(BigInt(timestamp)-BigInt(mapping.firstCommonTicks))*BigInt(mapping.timescale);
    const tolerance=2n*BigInt(mapping.commonTimescale)+BigInt(mapping.timescale);
    if((delta<0n?-delta:delta)>tolerance)throw Error('Video sample and source packet timing disagree');
  }
}
