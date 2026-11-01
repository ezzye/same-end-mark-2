import {readBoundedMp4} from './audio-mp4-timing';

/** Narrow reader for the pinned muxer's AAC-only terminal fragment. */
export class TerminalAacFragment {
  private id: number;
  private timescale: number;
  constructor(init: Uint8Array) {
    const r=readBoundedMp4(init,2*1024*1024), top=r.boxes(0,init.length), root=r.children(r.one(top,'moov'));
    const tracks=root.filter(x=>x.type==='trak');
    const audio=tracks.filter(track=>{const md=r.children(r.one(r.children(track),'mdia')),h=r.one(md,'hdlr'),f=r.full(h);r.field(h,f.p+4,4);return String.fromCharCode(...r.bytes.subarray(f.p+4,f.p+8))==='soun';});
    if(audio.length!==1)throw Error('Expected one AAC track');
    const children=r.children(audio[0]),tk=r.one(children,'tkhd'),t=r.full(tk);if(t.version!==0&&t.version!==1)throw Error('Unsupported AAC track header');this.id=r.u32(tk,t.p+(t.version===1?16:8));
    const media=r.children(r.one(children,'mdia')),md=r.one(media,'mdhd'),m=r.full(md);if(m.version!==0&&m.version!==1)throw Error('Unsupported AAC media header');this.timescale=r.u32(md,m.p+(m.version===1?16:8));if(!this.id||!this.timescale)throw Error('Invalid AAC track');
    for(const track of tracks){if(track===audio[0])continue;const k=r.one(r.children(track),'tkhd'),f=r.full(k);if(f.version!==0&&f.version!==1)throw Error('Unsupported track header');if(r.u32(k,f.p+(f.version===1?16:8))===this.id)throw Error('Duplicate init track ID');}
    const minf=r.children(r.one(media,'minf')),stbl=r.children(r.one(minf,'stbl')),stsd=r.one(stbl,'stsd'),sd=r.full(stsd);
    if(sd.version!==0||sd.flags!==0||r.u32(stsd,sd.p)!==1)throw Error('Unsupported AAC sample description');
    const entries=r.boxes(sd.p+4,stsd.end);if(entries.length!==1)throw Error('Unsupported sample entries');const entry=r.one(entries,'mp4a');r.field(entry,entry.data,28);
    if(r.view.getUint16(entry.data+8)!==0)throw Error('Unsupported AAC sample entry version');
    const esds=r.one(r.boxes(entry.data+28,entry.end),'esds'),e=r.full(esds);if(e.version!==0||e.flags!==0)throw Error('Unsupported AAC descriptor');
    // Pinned writer's nested ES and DecoderConfig descriptors, with bounded variable lengths.
    const descriptor=(at:number,limit:number,tag:number)=>{if(at>=limit||r.bytes[at++]!==tag)throw Error('Invalid AAC descriptor tag');let n=0,done=false;for(let i=0;i<4;i++){if(at>=limit)throw Error('Truncated AAC descriptor');const b=r.bytes[at++];n=n*128+(b&127);if(!(b&128)){done=true;break;}}if(!done||at+n>limit)throw Error('Invalid AAC descriptor length');return {start:at,end:at+n};};
    const outer=descriptor(e.p,esds.end,3);if(outer.end!==esds.end)throw Error('Invalid AAC descriptor size');r.field(esds,outer.start,3);if(r.bytes[outer.start+2]!==0)throw Error('Unsupported AAC descriptor flags');const config=descriptor(outer.start+3,outer.end,4);if(config.end>outer.end||config.start+13>config.end||r.bytes[config.start]!==0x40||r.bytes[config.start+1]!==0x15)throw Error('Not MPEG-4 audio');
    const specific=descriptor(config.start+13,config.end,5);if(specific.end!==config.end||specific.end-specific.start<2||(r.bytes[specific.start]>>3)!==2)throw Error('Unsupported AAC configuration');const frequencyIndex=((r.bytes[specific.start]&7)<<1)|(r.bytes[specific.start+1]>>7);if(frequencyIndex>12)throw Error('Unsupported AAC frequency');const channels=(r.bytes[specific.start+1]>>3)&15;if(channels===0||channels>7)throw Error('Unsupported AAC channels');const sl=descriptor(config.end,outer.end,6);if(sl.end!==outer.end||sl.end-sl.start!==1||r.bytes[sl.start]!==2)throw Error('Unsupported AAC SL descriptor');
  }
  inspect(fragment:Uint8Array):{trackId:number;sampleCount:number} {
    const r=readBoundedMp4(fragment,8*1024*1024),top=r.boxes(0,fragment.length),moof=r.one(top,'moof'),mdat=r.one(top,'mdat');
    if(top.length!==2||moof.data!==8||mdat.data<moof.end)throw Error('Invalid AAC fragment boxes');
    const moofChildren=r.children(moof),tracks=moofChildren.filter(x=>x.type==='traf'),mfhd=r.one(moofChildren,'mfhd'),mf=r.full(mfhd);if(moofChildren.length!==2||mf.version!==0||mf.flags!==0||mf.p+4!==mfhd.end||!r.u32(mfhd,mf.p))throw Error('Invalid AAC fragment header');if(tracks.length!==1)throw Error('Expected one AAC fragment track');
    const children=r.children(tracks[0]),header=r.one(children,'tfhd'),h=r.full(header);if(h.version!==0||h.flags!==0x020038||r.u32(header,h.p)!==this.id)throw Error('Unexpected AAC fragment track or defaults');
    let defaultDuration=r.u32(header,h.p+4),defaultSize=r.u32(header,h.p+8);r.u32(header,h.p+12);if(h.p+16!==header.end)throw Error('Invalid AAC tfhd header size');
    const tfdt=r.one(children,'tfdt'),d=r.full(tfdt);if(d.version!==0&&d.version!==1)throw Error('Unsupported AAC decode time');if(d.flags!==0||d.p+(d.version===1?8:4)!==tfdt.end)throw Error('Unsupported AAC tfdt decode layout');let decode=d.version===1?r.u64(tfdt,d.p):r.u32(tfdt,d.p),total=0,count=0;const firstDecode=decode;
    const runs=children.filter(x=>x.type==='trun');if(runs.length!==1)throw Error('Invalid AAC run count');const run=r.full(runs[0]);if((run.version!==0&&run.version!==1)||(run.flags&~0xf05)!==0||!(run.flags&1))throw Error('Unsupported AAC run');let p=run.p;count=r.u32(runs[0],p);p+=4;if(!count||count>512)throw Error('Invalid AAC sample count');const offset=r.i32(runs[0],p);p+=4;if(offset!==mdat.data)throw Error('Invalid AAC data offset');if(run.flags&4){r.u32(runs[0],p);p+=4;}
    for(let i=0;i<count;i++){let duration=defaultDuration,size=defaultSize;if(run.flags&0x100){duration=r.u32(runs[0],p);p+=4;}if(run.flags&0x200){size=r.u32(runs[0],p);p+=4;}if(run.flags&0x400){r.u32(runs[0],p);p+=4;}let composition=0;if(run.flags&0x800){composition=run.version===1?r.i32(runs[0],p):r.u32(runs[0],p);p+=4;}if(!duration||!size||composition!==0||duration>6*this.timescale||!Number.isSafeInteger(decode+duration))throw Error('Invalid AAC sample');decode+=duration;total+=size;if(!Number.isSafeInteger(total)||total>mdat.end-mdat.data)throw Error('Invalid AAC data size');}
    const sgpd=children.filter(x=>x.type==='sgpd'),sbgp=children.filter(x=>x.type==='sbgp');
    if(children.some(x=>!['tfhd','tfdt','trun','sgpd','sbgp'].includes(x.type))||sgpd.length!==sbgp.length||sgpd.length>1)throw Error('Invalid AAC sample groups');
    if(sgpd.length){const g=r.full(sgpd[0]),b=r.full(sbgp[0]);r.field(sgpd[0],g.p,12);r.field(sbgp[0],b.p,8);
      const tag=(at:number)=>String.fromCharCode(...r.bytes.subarray(at,at+4));const groups=r.u32(sgpd[0],g.p+8),entries=r.u32(sbgp[0],b.p+4);
      if(g.version!==1||g.flags!==0||tag(g.p)!=='roll'||r.u32(sgpd[0],g.p+4)!==2||!groups||groups>512||g.p+12+2*groups!==sgpd[0].end||b.version!==0||b.flags!==0||tag(b.p)!=='roll'||!entries||entries>512||b.p+8+8*entries!==sbgp[0].end)throw Error('Invalid AAC sample group layout');
      for(let i=0;i<groups;i++)if(r.view.getInt16(g.p+12+2*i)>=0)throw Error('Invalid AAC roll distance');
      let described=0;for(let i=0;i<entries;i++){const n=r.u32(sbgp[0],b.p+8+8*i),index=r.u32(sbgp[0],b.p+12+8*i);if(!n||(index!==0&&(index<0x10001||index>0x10000+groups)))throw Error('Invalid AAC sample group index');described+=n;}if(described!==count)throw Error('Invalid AAC sample group count');
    }
    if(decode-firstDecode>6*this.timescale)throw Error('AAC fragment duration exceeds limit');if(p!==runs[0].end||total!==mdat.end-mdat.data)throw Error('AAC sample data does not fill mdat');return {trackId:this.id,sampleCount:count};
  }
}
