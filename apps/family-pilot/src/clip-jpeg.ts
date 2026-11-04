export const CLIP_JPEG_MAX_BYTES = 48 * 1024;
export type ClipJpegDimensions = {width:number; height:number};

/** Validates a bounded baseline JPEG envelope, not its decoded content. */
export function validateClipJpeg(bytes:Uint8Array, expected?:ClipJpegDimensions):ClipJpegDimensions {
  const fail=():never=>{throw Error('Invalid clip JPEG.')};
  if (!(bytes instanceof Uint8Array) || bytes.length<4 || bytes.length>CLIP_JPEG_MAX_BYTES || bytes[0]!==0xff || bytes[1]!==0xd8) return fail();
  let pos=2, markers=0, dimensions:ClipJpegDimensions|undefined, components=0, metadata=0;
  const ids=new Set<number>(), quant=new Set<number>(), dc=new Set<number>(), ac=new Set<number>();
  const componentQuant=new Map<number,number>();
  while (pos<bytes.length) {
    if (++markers>256 || bytes[pos++]!==0xff) return fail();
    while (pos<bytes.length && bytes[pos]===0xff) pos++;
    const marker=bytes[pos++];
    if (marker===undefined || marker===0 || marker===0xd8 || marker===0xd9 || marker===0x01 || (marker>=0xd0&&marker<=0xd7)) return fail();
    if (pos+2>bytes.length) return fail();
    const length=(bytes[pos]<<8)|bytes[pos+1], end=pos+length;
    if (length<2 || end>bytes.length) return fail();
    if (marker===0xc0) {
      if (dimensions || length<11 || bytes[pos+2]!==8) return fail();
      const height=(bytes[pos+3]<<8)|bytes[pos+4], width=(bytes[pos+5]<<8)|bytes[pos+6];
      components=bytes[pos+7];
      if (!width || !height || width>640 || height>360 || (components!==1 && components!==3) || length!==8+3*components) return fail();
      for(let i=0;i<components;i++) {
        const p=pos+8+i*3, id=bytes[p], sampling=bytes[p+1], table=bytes[p+2];
        if(ids.has(id) || !(sampling>>4) || (sampling>>4)>4 || !(sampling&15) || (sampling&15)>4 || table>3) return fail();
        ids.add(id);componentQuant.set(id,table);
      }
      dimensions={width,height};
    } else if (marker===0xdb) {
      for(let p=pos+2;p<end;) {
        const info=bytes[p++], table=info&15;
        if ((info>>4)!==0 || table>3 || p+64>end || quant.has(table)) return fail();
        for(let i=0;i<64;i++)if(!bytes[p+i])return fail();
        quant.add(table);p+=64;
      }
    } else if (marker===0xc4) {
      for(let p=pos+2;p<end;) {
        if(p+17>end)return fail();
        const info=bytes[p++], kind=info>>4, table=info&15;
        if(kind>1||table>3)return fail();
        let count=0, remaining=1;
        for(let i=0;i<16;i++){remaining=remaining*2-bytes[p+i];if(remaining<0)return fail();count+=bytes[p+i]}
        p+=16;
        if(!count||count>256||p+count>end||(kind?ac:dc).has(table))return fail();
        (kind?ac:dc).add(table);p+=count;
      }
    } else if ((marker>=0xc1&&marker<=0xcf)) return fail();
    else if (marker===0xda) {
      if (!dimensions || length!==6+2*components || bytes[pos+2]!==components || bytes[end-3]!==0 || bytes[end-2]!==63 || bytes[end-1]!==0) return fail();
      const scanned=new Set<number>();
      for(let i=0;i<components;i++) {
        const id=bytes[pos+3+i*2], tables=bytes[pos+4+i*2];
        if(!ids.has(id)||scanned.has(id)||!quant.has(componentQuant.get(id)!)||!dc.has(tables>>4)||!ac.has(tables&15))return fail();
        scanned.add(id);
      }
      pos=end;
      const scanStart=pos;
      while (pos<bytes.length) {
        if (bytes[pos++]!==0xff) continue;
        if (pos>=bytes.length) return fail();
        const next=bytes[pos++];
        if (next===0 || (next>=0xd0 && next<=0xd7)) continue;
        if (next===0xd9 && pos===bytes.length && pos-2>scanStart) {
          if (expected && (expected.width!==dimensions.width || expected.height!==dimensions.height)) return fail();
          return dimensions;
        }
        return fail();
      }
      return fail();
    } else if ((marker>=0xe0&&marker<=0xef)||marker===0xfe) {
      metadata+=length-2;if(metadata>4096)return fail();
    } else if (marker===0xdd) {if(length!==4)return fail()}
    else return fail();
    pos=end;
  }
  return fail();
}
