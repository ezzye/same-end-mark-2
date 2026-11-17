// Causal energy boundaries. Audio is owned exactly once; a reset discards the
// unfinished window and partial frame, as before.
import {speechWindowSilent} from './speech-silence';
export type SpeechWindow = {pcm:Float32Array; startSample:number; endSample:number; reason:'quiet'|'maximum'};
const FRAME=320, MIN=48000, MAX=160000, PRE_ROLL=8000, MIN_PREFIX=16000;
export function createSpeechBoundaries(emit:(window:SpeechWindow)=>void) {
  let pcm=new Float32Array(MAX), used=0, frameUsed=0, energy=0;
  let start=0, next:number|undefined, active=false, attack=0, quiet=0, closed=false;
  function reset() { used=0; frameUsed=0; energy=0; next=undefined; active=false; attack=0; quiet=0; }
  function flush(reason:'quiet'|'maximum') {
    const output=pcm.slice(0,used), first=start;
    reset(); // An exception in the sink closes the instance, never silently drops a window.
    try { emit({pcm:output,startSample:first,endSample:first+output.length,reason}); }
    catch (error) { closed=true; throw error; }
  }
  return {
    push(block:Float32Array, offset:number) {
      if(closed) throw Error('Speech boundaries closed.');
      if(!(block instanceof Float32Array)||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(offset+block.length)||next!==undefined&&offset!==next) throw Error('Invalid or discontinuous speech samples.');
      for(let i=0;i<block.length;i++) {
        const value=block[i]; if(!Number.isFinite(value)||Math.abs(value)>1) {closed=true;throw Error('Invalid speech sample.');}
        if(!used) start=offset+i;
        pcm[used++]=value; energy+=value*value; frameUsed++;
        if(frameUsed===FRAME) {
          const rms=Math.sqrt(energy/FRAME); energy=0; frameUsed=0;
          if (!active) {
            attack = rms >= .008 ? attack + 1 : 0;
            if (attack >= 3) {
              // Cut only if every frame of the prefix is below the same
              // silence floor used by the transcriber. It is emitted unchanged
              // and will not add a model job. Keep a half-second pre-roll.
              const prefix = used - PRE_ROLL;
              let silent = prefix >= MIN_PREFIX;
              for (let i = 0; silent && i < prefix; i += FRAME) {
                silent = speechWindowSilent(pcm.subarray(i, i + FRAME));
              }
              if (silent) {
                const output = pcm.slice(0, prefix);
                const first = start;
                pcm.copyWithin(0, prefix, used);
                used -= prefix;
                start += prefix;
                try {
                  emit({pcm:output,startSample:first,endSample:first + output.length,reason:'quiet'});
                } catch (error) {
                  closed = true;
                  throw error;
                }
              }
              active = true;
              quiet = 0;
            }
          }
          else if(rms<.004) quiet++; else if(rms>=.008) quiet=0;
          if(used>=MAX) flush('maximum'); else if(used>=MIN&&active&&quiet>=25) flush('quiet');
        }
      }
      next=offset+block.length;
    },
    reset() {if(closed)throw Error('Speech boundaries closed.');reset();},
    abort() {closed=true;reset();}
  };
}
