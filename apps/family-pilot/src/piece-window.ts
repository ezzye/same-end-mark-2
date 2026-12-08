/** Assemble one bounded object while limiting outstanding BEP 3 piece requests. */
export type PreservePieces=(save:(index:number,bytes:Uint8Array)=>void)=>void;
export const MAX_PIECE_WINDOW=4;

export async function fetchPieceWindow(
  length: number,
  pieceSize: number,
  window: number,
  request: (index:number, length:number, callback:(error:Error|null, bytes?:Uint8Array)=>void)=>void,
  waitFor: (predicate:()=>boolean)=>Promise<void>,
  check: ()=>void,
  initial?: ReadonlyMap<number,Uint8Array>,
  beforeBatch?: (preserve:PreservePieces,inflight:number)=>boolean|void,
): Promise<Uint8Array> {
  if(!Number.isSafeInteger(length)||length<1||!Number.isSafeInteger(pieceSize)||pieceSize<1||!Number.isInteger(window)||window<1||window>MAX_PIECE_WINDOW)throw Error('invalid piece window');
  const bytes=new Uint8Array(length), count=Math.ceil(length/pieceSize);
  let next=0,inflight=0,completed=0,active=true,failed:Error|undefined;
  const seeded=new Set<number>();
  for(const [index,block] of initial??[]){
    if(!Number.isSafeInteger(index)||index<0||index>=count||block.length!==Math.min(pieceSize,length-index*pieceSize))throw Error('invalid initial piece');
    bytes.set(block,index*pieceSize);seeded.add(index);completed++;
  }
  // Only used when the caller actually parks this object. With no requests
  // in flight, every index passed or seeded has an assembled piece.
  const preserve:PreservePieces=save=>{
    for(let i=0;i<count;i++)if(i<next||seeded.has(i))save(i,bytes.subarray(i*pieceSize,(i+1)*pieceSize));
  };
  try {
    check();
    while(completed<count){
      check();if(failed)throw failed;
      const pause=beforeBatch?.(preserve,inflight);
      while(!pause && active && !failed && inflight<window && next<count){
        check();const index=next++;if(seeded.has(index))continue;const size=Math.min(pieceSize,length-index*pieceSize);inflight++;let settled=false;
        request(index,size,(error,block)=>{
          if(!active||settled)return;settled=true;inflight--;
          if(error){failed=error;return;}
          if(!(block instanceof Uint8Array)||block.length!==size){failed=Error('short piece');return;}
          bytes.set(block,index*pieceSize);completed++;
        });
      }
      if(failed)throw failed;
      if(completed<count){const before=completed;await waitFor(()=>completed!==before||!!failed);}
    }
    check();if(failed)throw failed;return bytes;
  } finally {active=false;}
}
