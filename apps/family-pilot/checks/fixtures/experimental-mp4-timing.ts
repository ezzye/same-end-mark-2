/** Narrow bounded fixture inspection, not a general ISO BMFF parser. */
export function inspectTiming(objects: {bytes:Uint8Array}[]) {
  const records: {path:string; version:number; flags:number; hex:string}[]=[];
  const containers=new Set(['moov','trak','mdia','edts','mvex','moof','traf']);
  for(let index=0;index<objects.length;index++){
    const bytes=objects[index].bytes,v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const walk=(begin:number,end:number,path:string)=>{for(let i=begin;i<end;){
      if(i+8>end)throw Error('truncated MP4 box');const size=v.getUint32(i),type=String.fromCharCode(...bytes.subarray(i+4,i+8));
      if(size<8||i+size>end)throw Error(`unsupported MP4 box ${type}`);
      const name=`${path}/${type}`;
      if(['mvhd','tkhd','mdhd','hdlr','elst','trex','tfhd','tfdt','trun'].includes(type)){
        if(size<12)throw Error('truncated full box');const version=bytes[i+8],flags=(bytes[i+9]<<16)|(bytes[i+10]<<8)|bytes[i+11];
        records.push({path:name,version,flags,hex:Array.from(bytes.subarray(i+12,Math.min(i+size,i+108)),b=>b.toString(16).padStart(2,'0')).join('')});
      }
      if(containers.has(type))walk(i+8,i+size,name);i+=size;
    }};
    walk(0,bytes.length,`object${index}`);
  }
  return records;
}
