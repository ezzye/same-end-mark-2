/** Strict fixture-only ISO BMFF sample timeline. Unsupported boxes/edits fail closed. */
type Box={type:string; start:number; end:number; data:number};
type Track={id:number;type:string;timescale:number;editMediaTime:number; movieTimescale:number; samples:{objectIndex:number;decode:number;composition:number;duration:number;nativeTime:number}[]};
export function mapGeneratedMp4(objects:{bytes:Uint8Array}[]) {
  if(!objects.length||objects.length>128)throw Error('Invalid fixture object count');
  let view:DataView, bytes:Uint8Array;
  const boxes=(start:number,end:number):Box[]=>{const out:Box[]=[];for(let at=start;at<end;){if(at+8>end)throw Error('Truncated box');const size=view.getUint32(at),type=String.fromCharCode(...bytes.subarray(at+4,at+8));if(size<8||at+size>end)throw Error(`Unsupported box size ${type}`);out.push({type,start:at,end:at+size,data:at+8});at+=size;}return out;};
  const children=(b:Box)=>boxes(b.data,b.end), one=(items:Box[],type:string)=>{const all=items.filter(x=>x.type===type);if(all.length!==1)throw Error(`Expected one ${type}`);return all[0];};
  const u32=(at:number)=>view.getUint32(at), i32=(at:number)=>view.getInt32(at);
  const u64=(at:number)=>{const n=view.getBigUint64(at);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Large timeline');return Number(n);};
  const full=(b:Box)=>({version:bytes[b.data],flags:(bytes[b.data+1]<<16)|(bytes[b.data+2]<<8)|bytes[b.data+3],p:b.data+4});
  bytes=objects[0].bytes;view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const moov=one(boxes(0,bytes.length),'moov'), root=children(moov),mvhd=full(one(root,'mvhd'));
  const movieScale=u32(mvhd.p+(mvhd.version===1?16:8));if(!movieScale)throw Error('Bad movie timescale');
  const defaults=new Map<number,number>(),mvex=one(root,'mvex');
  for(const b of children(mvex).filter(x=>x.type==='trex')){const p=full(b).p;defaults.set(u32(p),u32(p+8));}
  const tracks:Track[]=[];
  for(const trak of root.filter(x=>x.type==='trak')){
    const c=children(trak),tk=full(one(c,'tkhd')), id=u32(tk.p+(tk.version===1?16:8));
    const mdia=children(one(c,'mdia')),md=full(one(mdia,'mdhd')),scale=u32(md.p+(md.version===1?16:8));
    const handler=full(one(mdia,'hdlr'));const type=String.fromCharCode(...bytes.subarray(handler.p+4,handler.p+8));
    const edts=c.filter(x=>x.type==='edts');let edit=0;
    if(edts.length){if(edts.length!==1)throw Error('Multiple edit containers');const elst=full(one(children(edts[0]),'elst'));const p=elst.p;if(elst.version!==0||u32(p)!==1)throw Error('Unsupported edit list');
      edit=i32(p+8);if(edit<0||view.getInt16(p+12)!==1||view.getInt16(p+14)!==0)throw Error('Unsupported edit mapping');}
    if(!scale||!defaults.has(id))throw Error('Invalid track metadata');tracks.push({id,type,timescale:scale,editMediaTime:edit,movieTimescale:movieScale,samples:[]});
  }
  for(let index=1;index<objects.length;index++){
    bytes=objects[index].bytes;view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const moof=one(boxes(0,bytes.length),'moof');
    for(const traf of children(moof).filter(x=>x.type==='traf')){
      const c=children(traf),header=full(one(c,'tfhd'));let p=header.p;const id=u32(p);p+=4;
      const track=tracks.find(t=>t.id===id);if(!track)throw Error('Unknown track');
      if(header.flags&1)p+=8;if(header.flags&2)p+=4;
      let defaultDuration=defaults.get(id)!;if(header.flags&8){defaultDuration=u32(p);p+=4;}if(header.flags&16)p+=4;if(header.flags&32)p+=4;
      const base=full(one(c,'tfdt'));let d=base.version===1?u64(base.p):u32(base.p);
      for(const trun of c.filter(x=>x.type==='trun')){const run=full(trun);p=run.p;const count=u32(p);p+=4;if(count>2000)throw Error('Sample count limit');
        if(run.flags&1)p+=4;if(run.flags&4)p+=4;
        for(let i=0;i<count;i++){
          let duration=defaultDuration,offset=0;if(run.flags&0x100){duration=u32(p);p+=4;}if(run.flags&0x200)p+=4;if(run.flags&0x400)p+=4;
          if(run.flags&0x800){offset=run.version===1?i32(p):u32(p);p+=4;}if(p>trun.end||!duration)throw Error('Invalid sample fields');
          const composition=d+offset;track.samples.push({objectIndex:index,decode:d,composition,duration,nativeTime:(composition-track.editMediaTime)/track.timescale});d+=duration;
          if(track.samples.length>2000)throw Error('Fixture sample limit');
        }
      }
    }
  }
  for(const track of tracks.filter(t=>t.type==='soun'))for(let i=1;i<track.samples.length;i++){const before=track.samples[i-1],after=track.samples[i];if(after.composition!==before.composition+before.duration)throw Error('Non-contiguous AAC presentation samples');}
  return {movieTimescale:movieScale,tracks:tracks.map(t=>({...t,sampleCount:t.samples.length,first:t.samples[0],aroundMarkers:[2,18].map(marker=>{const sample=t.samples.find(s=>s.nativeTime<=marker && s.nativeTime+s.duration/t.timescale>marker);return {marker,sample};}),last:t.samples.at(-1),fragments:[...new Set(t.samples.map(s=>s.objectIndex))].map(index=>{const samples=t.samples.filter(s=>s.objectIndex===index);return {index,first:samples[0],last:samples.at(-1)};}),samples:undefined}))};
}
