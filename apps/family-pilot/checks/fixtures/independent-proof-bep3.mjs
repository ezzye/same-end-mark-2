// Test-only incremental observer for one selected BEP-3 transfer. It never
// modifies bytes. By default the first complete block must have index zero;
// an explicit bounded piece count allows any first index in pipelined tests.
export function createBep3PieceObserver(infoHash, options={}) {
  if(!/^[0-9a-f]{40}$/.test(infoHash))throw Error('invalid selected infohash');
  if(options.allowAnyFirstPiece && (!Number.isSafeInteger(options.pieceCount)||options.pieceCount<1))throw Error('invalid selected piece count');
  const p={handshake:[],prefix:[],length:0,remaining:0,id:undefined,header:0,headerBytes:[],block:0,pieces:0};
  return {state:p,push(bytes){
    let completedAt=-1;
    for(let i=0;i<bytes.length;i++){
      const b=bytes[i];
      if(p.handshake.length<68){
        p.handshake.push(b);
        if(p.handshake.length===68){
          const proto=String.fromCharCode(...p.handshake.slice(1,20));
          const hash=p.handshake.slice(28,48).map(v=>v.toString(16).padStart(2,'0')).join('');
          if(p.handshake[0]!==19||proto!=='BitTorrent protocol'||hash!==infoHash)throw Error('selected BT handshake invalid');
        }
        continue;
      }
      if(p.prefix.length<4){
        p.prefix.push(b);
        if(p.prefix.length===4){p.length=new DataView(Uint8Array.from(p.prefix).buffer).getUint32(0);if(p.length>1024*1024)throw Error('BT message too large');p.remaining=p.length;p.id=undefined;p.header=0;p.headerBytes=[];if(!p.remaining)p.prefix=[];}
        continue;
      }
      if(p.id===undefined){p.id=b;p.remaining--;if(p.id===7&&p.length<10)throw Error('invalid BT piece');}
      else{if(p.id===7){if(p.header<8){p.headerBytes.push(b);p.header++;}else p.block++;}p.remaining--;}
      if(p.remaining===0){
        if(p.id===7){
          if(p.header!==8||p.block!==16384)throw Error('first actual piece is not full sized');
          const v=new DataView(Uint8Array.from(p.headerBytes).buffer);
          if(p.pieces===0){const index=v.getUint32(0);if(v.getUint32(4)!==0||(!options.allowAnyFirstPiece&&index!==0)||(options.allowAnyFirstPiece&&index>=options.pieceCount))throw Error('first piece index or offset unexpected');p.firstPieceIndex=index;}
          p.pieces++;if(p.pieces===1)completedAt=i+1;
        }
        p.prefix=[];p.block=0;
      }
    }
    return completedAt;
  }};
}
