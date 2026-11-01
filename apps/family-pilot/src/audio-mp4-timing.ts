/** Narrow, bounded ISO-BMFF timing reader for our single-track AAC fMP4 output. */
export type AudioTimebase = {timescale:number; movieTimescale:number; editMediaTimeTicks:number; firstPtsTicks:number; firstCommonTicks:number; commonTimescale:number};
export type AudioFragmentTime = {startTicks:number; durationTicks:number};
type Box = {type:string; data:number; end:number};
const MAX_INIT=256*1024, MAX_FRAGMENT=2*1024*1024, MAX_SAMPLES=256;
export function readBoundedMp4(bytes:Uint8Array,max:number) {
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>max)throw Error('Invalid audio MP4 size');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const boxes=(start:number,end:number):Box[]=>{const out:Box[]=[];for(let p=start;p<end;){
    if(p+8>end)throw Error('Truncated MP4 header');const size=view.getUint32(p),type=String.fromCharCode(...bytes.subarray(p+4,p+8));
    if(size<8||p+size>end)throw Error(`Unsupported or truncated MP4 box ${type}`);out.push({type,data:p+8,end:p+size});if(out.length>64)throw Error('MP4 box count limit');p+=size;
  }return out;};
  const one=(list:Box[],type:string)=>{const found=list.filter(x=>x.type===type);if(found.length!==1)throw Error(`Expected one ${type}`);return found[0];};
  const children=(b:Box)=>boxes(b.data,b.end);
  const field=(b:Box,p:number,n:number)=>{if(p<b.data||p+n>b.end)throw Error(`Truncated ${b.type}`);};
  const u32=(b:Box,p:number)=>{field(b,p,4);return view.getUint32(p);};
  const i32=(b:Box,p:number)=>{field(b,p,4);return view.getInt32(p);};
  const u64=(b:Box,p:number)=>{field(b,p,8);const n=view.getBigUint64(p);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('MP4 integer exceeds safe range');return Number(n);};
  const i64=(b:Box,p:number)=>{field(b,p,8);const n=view.getBigInt64(p);if(n>BigInt(Number.MAX_SAFE_INTEGER)||n<BigInt(Number.MIN_SAFE_INTEGER))throw Error('MP4 integer exceeds safe range');return Number(n);};
  const full=(b:Box)=>{field(b,b.data,4);return {version:bytes[b.data],flags:(bytes[b.data+1]<<16)|(bytes[b.data+2]<<8)|bytes[b.data+3],p:b.data+4};};
  return {bytes,view,boxes,one,children,field,u32,i32,u64,i64,full};
}
/** This inspector is single-session and accepts objects in their actual append order. */
export class AudioMp4Timing {
  private id=0; private timescale=0; private movieTimescale=0; private editMediaTimeTicks=0; private defaultDuration=0;
  private firstCommonTicks=0; private commonTimescale=0; private firstPtsTicks:number|undefined; private nextTicks:number|undefined;
  constructor(init:Uint8Array, firstPacketSeconds:number, sampleRate:number) {
    if(!Number.isSafeInteger(sampleRate)||sampleRate<=0||!Number.isFinite(firstPacketSeconds))throw Error('Invalid first AAC timestamp');
    const ticks=firstPacketSeconds*sampleRate,rounded=Math.round(ticks);
    if(!Number.isSafeInteger(rounded)||Math.abs(ticks-rounded)>1e-4)throw Error('AAC timestamp not on sample grid');
    this.firstCommonTicks=rounded;this.commonTimescale=sampleRate;
    const r=readBoundedMp4(init,MAX_INIT),top=r.boxes(0,init.length);r.one(top,'ftyp');const moov=r.one(top,'moov'),root=r.children(moov);
    const mv=r.full(r.one(root,'mvhd'));if(mv.version!==0&&mv.version!==1)throw Error('Unsupported movie header');
    const mvbox=r.one(root,'mvhd');this.movieTimescale=r.u32(mvbox,mv.p+(mv.version===1?16:8));
    const tracks=root.filter(x=>x.type==='trak');if(tracks.length!==1)throw Error('Expected one audio track');
    const track=r.children(tracks[0]),tkbox=r.one(track,'tkhd'),tk=r.full(tkbox);if(tk.version!==0&&tk.version!==1)throw Error('Unsupported track header');
    this.id=r.u32(tkbox,tk.p+(tk.version===1?16:8));const media=r.children(r.one(track,'mdia'));
    const md=r.one(media,'mdhd'),mdfull=r.full(md);if(mdfull.version!==0&&mdfull.version!==1)throw Error('Unsupported media header');
    this.timescale=r.u32(md,mdfull.p+(mdfull.version===1?16:8));const h=r.one(media,'hdlr'),hf=r.full(h);r.field(h,hf.p+4,4);
    if(String.fromCharCode(...r.bytes.subarray(hf.p+4,hf.p+8))!=='soun'||!this.id||!this.timescale||!this.movieTimescale)throw Error('Invalid audio track');
    const edits=track.filter(x=>x.type==='edts');if(edits.length>1)throw Error('Multiple edit containers');
    if(edits.length){const el=r.one(r.children(edits[0]),'elst'),e=r.full(el);if((e.version!==0&&e.version!==1)||r.u32(el,e.p)!==1)throw Error('Unsupported audio edit list');
      const p=e.p+4;const segmentDuration=e.version===1?r.u64(el,p):r.u32(el,p);if(segmentDuration!==0)throw Error('Unsupported finite audio edit');this.editMediaTimeTicks=e.version===1?r.i64(el,p+8):r.i32(el,p+4);const rate=p+(e.version===1?16:8);r.field(el,rate,4);
      if(this.editMediaTimeTicks<0||r.view.getInt16(rate)!==1||r.view.getInt16(rate+2)!==0)throw Error('Unsupported audio edit');}
    const trex=r.children(r.one(root,'mvex')).filter(x=>x.type==='trex');const matches=trex.filter(t=>r.u32(t,r.full(t).p)===this.id);if(matches.length!==1)throw Error('Missing audio defaults');
    const tr=matches[0],tf=r.full(tr);this.defaultDuration=r.u32(tr,tf.p+8);
  }
  inspect(fragment:Uint8Array):{mapping:AudioTimebase; fragment:AudioFragmentTime; samples:{ptsTicks:number;durationTicks:number}[]} {
    const r=readBoundedMp4(fragment,MAX_FRAGMENT),top=r.boxes(0,fragment.length),moof=r.one(top,'moof');r.one(top,'mdat');
    const traf=r.children(moof).filter(x=>x.type==='traf');if(traf.length!==1)throw Error('Expected one audio fragment track');
    const children=r.children(traf[0]),header=r.one(children,'tfhd'),h=r.full(header);if(h.version!==0||(h.flags&~0x02003b)!==0)throw Error('Unsupported tfhd');
    let p=h.p;const id=r.u32(header,p);p+=4;if(id!==this.id)throw Error('Wrong audio track');
    if(h.flags&1){r.field(header,p,8);p+=8;}if(h.flags&2){r.field(header,p,4);p+=4;}
    let defaultDuration=this.defaultDuration;if(h.flags&8){defaultDuration=r.u32(header,p);p+=4;}if(h.flags&16){r.field(header,p,4);p+=4;}if(h.flags&32){r.field(header,p,4);p+=4;}
    const tfdt=r.one(children,'tfdt'),base=r.full(tfdt);if(base.version!==0&&base.version!==1)throw Error('Unsupported tfdt');let decode=base.version===1?r.u64(tfdt,base.p):r.u32(tfdt,base.p);
    let first:number|undefined,end:number|undefined,count=0;const samples:{ptsTicks:number;durationTicks:number}[]=[];
    const runs=children.filter(x=>x.type==='trun');if(!runs.length||runs.length>8)throw Error('Invalid audio runs');
    for(const box of runs){const run=r.full(box);if((run.version!==0&&run.version!==1)||(run.flags&~0x000f05)!==0)throw Error('Unsupported trun');p=run.p;const n=r.u32(box,p);p+=4;count+=n;if(!n||count>MAX_SAMPLES)throw Error('Invalid audio sample count');
      if(run.flags&1){r.field(box,p,4);p+=4;}if(run.flags&4){r.field(box,p,4);p+=4;}
      for(let i=0;i<n;i++) {let duration=defaultDuration,offset=0;if(run.flags&0x100){duration=r.u32(box,p);p+=4;}if(run.flags&0x200){r.field(box,p,4);p+=4;}if(run.flags&0x400){r.field(box,p,4);p+=4;}if(run.flags&0x800){offset=run.version===1?r.i32(box,p):r.u32(box,p);p+=4;}
        const pts=decode+offset;if(!duration||!Number.isSafeInteger(pts)||!Number.isSafeInteger(pts+duration)||end!==undefined&&pts!==end)throw Error('Discontinuous or invalid audio samples');first??=pts;end=pts+duration;samples.push({ptsTicks:pts,durationTicks:duration});decode+=duration;
      }
    }
    if(first===undefined||end===undefined||this.nextTicks!==undefined&&first!==this.nextTicks)throw Error('Audio fragment discontinuity');
    this.firstPtsTicks??=first;this.nextTicks=end;
    return {mapping:{timescale:this.timescale,movieTimescale:this.movieTimescale,editMediaTimeTicks:this.editMediaTimeTicks,firstPtsTicks:this.firstPtsTicks,firstCommonTicks:this.firstCommonTicks,commonTimescale:this.commonTimescale},fragment:{startTicks:first,durationTicks:end-first},samples};
  }
}
