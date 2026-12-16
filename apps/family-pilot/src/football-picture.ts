import type {VideoSample} from 'mediabunny';
import type {ScoreWatchChange} from './score-watch';

// A broadcast often leaves the wide view of play for a close-up. This can
// place a late scoreboard vote. It cannot identify a goal, a player or a score.
const WIDTH=64, HEIGHT=36, SAMPLE_MS=950, MAX_GAP_MS=1_650;
export function pitchFraction(rgba:Uint8ClampedArray) {
  let green=0;
  for(let i=0;i<rgba.length;i+=4){
    if(rgba[i+1]>Math.max(40,rgba[i]*1.08,rgba[i+2]*1.16))green++;
  }
  return green*4/rgba.length;
}

export function createFootballPictureClock(){
  let history:{at:number;fraction:number}[]=[];
  let canvas:OffscreenCanvasRenderingContext2D|null|undefined;
  let last=-Infinity;
  function reset(){history=[];last=-Infinity;canvas=undefined}
  function note(at:number,fraction:number){
    if(!Number.isFinite(at)||at<0||!Number.isFinite(fraction)||fraction<0||fraction>1)return;
    const previous=history.at(-1);
    if(previous&&at-previous.at<SAMPLE_MS)return;
    if(previous&&at-previous.at>MAX_GAP_MS)history=[];
    history.push({at,fraction});
    if(history.length>80)history.shift();
  }
  function cameraBreak(i:number){
    if(i<4||i+1>=history.length)return false;
    const a=history[i].fraction,b=history[i+1].fraction;
    if(Math.max(a,b)>.23)return false;
    // A slow zoom can begin a frame or two before the camera switch.
    const before=history.slice(i-4,i);
    const mean=before.reduce((n,sample)=>n+sample.fraction,0)/before.length;
    return before.every(sample=>sample.fraction>=.36)&&mean>=.42&&mean-(a+b)/2>=.24;
  }
  function recentBreak(now:number){
    if(!Number.isFinite(now))return false;
    for(let i=history.length-2;i>=4&&history[i].at>=now-38_000;i--){
      if(history[i+1].at<=now&&cameraBreak(i))return true;
    }
    return false;
  }
  return {
    reset,note,recentBreak,
    sample(sample:VideoSample,at:number,enabled:()=>boolean){
      if(at-last<SAMPLE_MS)return;
      last=at;
      if(!enabled()){history=[];canvas=undefined;return}
      // Only the local clip encoder's existing frame is borrowed, once a second.
      // Keep one number, never a frame or a copy of the programme.
      try{
        if(canvas===undefined)canvas=new OffscreenCanvas(WIDTH,HEIGHT).getContext('2d',{willReadFrequently:true});
        if(!canvas)return;
        sample.draw(canvas,0,0,WIDTH,HEIGHT);
        note(at,pitchFraction(canvas.getImageData(0,0,WIDTH,HEIGHT).data));
      }catch{canvas=null;history=[]}
      finally{canvas?.clearRect(0,0,WIDTH,HEIGHT)}
    },
    locate(change:ScoreWatchChange,afterMs=0){
      const {firstNewMs,lastOldMs,settledMs}=change;
      if(firstNewMs<=lastOldMs||settledMs<firstNewMs)return;
      // If the score changed during sustained play just as the camera
      // went close, leave the ordinary window in place, including the
      // finish. Never use a later replay to move the window forward.
      if(history.some((cut,i)=>i>=6&&cut.at>firstNewMs&&cut.at<=firstNewMs+2_500&&
        history[i+1]?.at<=settledMs&&cameraBreak(i)&&history.slice(i-6,i).every(s=>s.fraction>=.42)))return;
      const earliest=Math.max(afterMs,lastOldMs-38_000,firstNewMs-50_000,settledMs-60_000);
      let wide=0;
      for(let i=history.length-2;i>=4;i--){
        const cut=history[i];
        if(cut.at>firstNewMs||history[i+1].at>settledMs)continue;
        if(cut.at<earliest)break;
        // Twelve uninterrupted seconds back in wide play make an earlier
        // stoppage ambiguous. Use the ordinary scoreboard window instead.
        wide=cut.fraction>=.42?wide+1:0;
        if(wide>=12)return;
        if(!cameraBreak(i))continue;
        // Hedge against a preceding stoppage. With frequent observations
        // keep the start of the new score in reach. When a graphic hid it
        // for a long time, recover more play before the old reading.
        const limit=Math.min(firstNewMs-18_000,lastOldMs-14_000);
        return Math.max(afterMs,Math.min(firstNewMs-12_000,cut.at-2_000),limit);
      }
    },
  };
}
