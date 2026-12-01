// What a viewer is offered when the live picture runs short (ADR-126).
//
// A picture that stops without warning, for an unknown time, with nothing else happening, feels broken. The same
// stop feels like a pause if the viewer was told it was coming, knows roughly how long it will be, and still has
// the room's sound and words. So: warn before the buffer runs out; stay quiet about a short wait; for a longer
// one, or a picture that keeps stopping, offer a choice and use sound temporarily if they make none. Respect
// a viewer's choice to stay on sound or words when the picture is ready again.
import type {StreamingConfig} from './streaming-config';

export type BreakMode='picture'|'choosing'|'sound'|'words'|'waiting';
export type BreakChoice='sound'|'words'|'wait';
export type BreakInput={
  /** The picture is advancing. */
  playing:boolean;
  /** Playback has stopped for want of picture. */
  stalled:boolean;
  bufferedSeconds:number;
  /** How long the picture needs before it can play again, as best known. */
  waitSeconds:number;
  /** There is enough picture to play. */
  ready:boolean;
  /** The page cannot be seen: another tab is in front, or the screen is off. */
  hidden:boolean;
};
export type BreakView={
  mode:BreakMode;
  soundChosen:boolean;
  /** Shown beside a picture that is still playing. */
  warning?:string;
  /** The choice, while it is open. */
  card?:{title:string;detail:string};
  /** One line under the picture while the viewer is away from it. */
  line?:string;
  /** The picture may not start by itself: the viewer chose sound or words, or cannot see the page. */
  holdPicture:boolean;
  /** The picture is ready and the viewer has not been told they can stay away. */
  offerReturn:boolean;
  /** The page is hidden, so the picture is not being fetched or shown. */
  away:boolean;
};

const CHOICES:readonly BreakChoice[]=['sound','words','wait'];

/** Remembers what this viewer chose, so someone who always takes sound is not asked every time. */
export function createChoiceMemory(o:{read:()=>string|null;write:(value:string)=>void;after:number}){
  const recent=():BreakChoice[]=>{try{const v=JSON.parse(o.read()??'[]');return Array.isArray(v)?v.filter((c):c is BreakChoice=>CHOICES.includes(c)).slice(-o.after):[];}catch{return [];}};
  return {
    remembered():BreakChoice|undefined{const r=recent();return r.length>=o.after&&r.every(c=>c===r[0])?r[0]:undefined;},
    remember(choice:BreakChoice){try{o.write(JSON.stringify([...recent(),choice].slice(-o.after)));}catch{/* a full or blocked store only means being asked again */}},
  };
}

export function createStreamBreak(o:{config:StreamingConfig;now:()=>number;/** False where the page has no way to show the choice or the way back: then only the out-of-sight rule applies. */offers?:boolean;remembered?:()=>BreakChoice|undefined;remember?:(choice:BreakChoice)=>void}){
  const settings=o.config.break;
  let mode:BreakMode='picture',away=false,soundChosen=false;
  let wasStalled=false,overran=false,asked=false,lastStallAt=-Infinity,warnedAt=-Infinity,chooseUntil=0,estimate=0,repeated=false,note='';
  let hiddenSince:number|undefined,stayUntil=0,surprises=0,stalls=0,lastBuffered:number|undefined,falling=0;
  let last:BreakInput={playing:false,stalled:false,bufferedSeconds:0,waitSeconds:0,ready:false,hidden:false};
  const apply=(choice:BreakChoice,chosen=false)=>{mode=choice==='wait'?'waiting':choice;soundChosen=choice==='sound'&&chosen;stayUntil=0;};

  function update(input:BreakInput){
    const t=o.now();last=input;
    // Visibility suspends the picture independently of an explicit break.
    if(input.hidden){
      hiddenSince??=t;
      away=t-hiddenSince>=settings.hiddenAfterSeconds*1000;
      if(away){
        if(mode==='choosing')mode='picture';
        return;
      }
    }else{
      hiddenSince=undefined;
      if(away){away=false;wasStalled=input.stalled;return 'returned' as const;}
    }
    // The buffer is running down while the picture still plays: the moment to say so.
    if(lastBuffered!==undefined)falling=input.bufferedSeconds<lastBuffered-0.01?falling+1:input.bufferedSeconds>lastBuffered+0.01?0:falling;
    lastBuffered=input.bufferedSeconds;
    if(mode==='picture'&&input.playing&&input.bufferedSeconds<settings.warnBelowSeconds&&falling>=2)warnedAt=t;
    if(input.stalled&&!wasStalled&&mode==='picture'&&o.offers!==false){
      stalls++;
      if(t-warnedAt>settings.warnBelowSeconds*2000)surprises++;
      repeated=t-lastStallAt<=settings.repeatWithinSeconds*1000;lastStallAt=t;estimate=input.waitSeconds;overran=false;asked=false;
      // A short wait is not worth a question. A long one, or a picture that keeps stopping, is.
      if(estimate>settings.quietWaitSeconds||repeated){
        const usual=o.remembered?.();
        if(usual){apply(usual,true);note=usual==='wait'?'':`Switched to ${usual==='sound'?'sound':'words'}, as you chose before.`;}
        else{mode='choosing';chooseUntil=t+settings.chooseSeconds*1000;}
        asked=true;
      }
    }
    // The wait looked short and was not: the estimate was wrong, so stop being quiet about it.
    else if(input.stalled&&mode==='picture'&&o.offers!==false&&!asked&&lastStallAt!==-Infinity&&t-lastStallAt>settings.quietWaitSeconds*1000){
      asked=true;overran=true;
      const usual=o.remembered?.();
      if(usual){apply(usual,true);note=usual==='wait'?'':`Switched to ${usual==='sound'?'sound':'words'}, as you chose before.`;}
      else{mode='choosing';chooseUntil=t+settings.chooseSeconds*1000;}
    }
    wasStalled=input.stalled;
    if(mode==='choosing'){
      if(input.playing){mode='picture';}
      // No answer is an answer: sound, so that something is always happening.
      else if(t>=chooseUntil){apply('sound');note='';}
    }
    if(mode==='sound'&&!soundChosen&&input.ready){
      mode='picture';
      return 'returned' as const;
    }
    if(mode==='waiting'&&input.playing){mode='picture';}
    return undefined;
  }

  function view():BreakView{
    const t=o.now(),held=mode==='sound'||mode==='words';
    const out:BreakView={mode,soundChosen,holdPicture:held||away,offerReturn:held&&!away&&last.ready&&t>=stayUntil,away};
    if(!away&&mode==='picture'&&last.playing&&last.bufferedSeconds<settings.warnBelowSeconds&&falling>=2)
      out.warning=`Picture running low. About ${Math.max(1,Math.floor(last.bufferedSeconds))} seconds left. Sound and posts carry on.`;
    if(mode==='choosing'){
      const left=Math.max(0,Math.ceil((chooseUntil-t)/1000)),need=Math.max(1,Math.ceil(last.waitSeconds||estimate));
      out.card={title:overran?'The picture is taking longer than expected':repeated?'The picture keeps stopping':`The picture needs about ${need} seconds`,detail:`Sound carries on in ${left} ${left===1?'second':'seconds'} unless you choose.`};
    }
    if(away)out.line='Picture paused while this page is out of sight.';
    else if(held)out.line=out.offerReturn?'Picture ready.':mode==='sound'&&!soundChosen
      ?'Listening. Picture will return automatically when ready.'
      :`${note?note+' ':''}${mode==='sound'?'Listening.':'Reading.'} The picture is catching up.`;
    else if(mode==='waiting')out.line='Waiting for the picture.';
    return out;
  }

  return {
    update,view,
    choose(choice:BreakChoice){if(mode==='picture')return;o.remember?.(choice);note='';apply(choice,true);},
    /** Back to the picture. */
    back(){mode='picture';soundChosen=false;note='';stayUntil=0;},
    restore(mode:'sound'|'words',chosen:boolean){apply(mode,chosen);note='';},
    /** Not yet: do not offer the picture again for a while. */
    stay(){stayUntil=o.now()+settings.offerAgainSeconds*1000;},
    counts:()=>({stalls,surprises}),
  };
}
