import {correctReadableScroll} from './readable-viewport';
/** Shared observation of a director-owned scroll; all listeners may inspect it. */
export function createDirectorScroll(container:HTMLElement){
 const viewport=container.ownerDocument?.defaultView;
 let expected:{windowY:number;top:number;until:number}|undefined;
 let phase:'idle'|'write'|'layout'|'move'='idle';
 let layoutDepth=0;
 let observed={windowY:viewport?.scrollY??0,top:container.scrollTop};
 viewport?.addEventListener?.('scroll',()=>{observed={windowY:viewport.scrollY,top:container.scrollTop}},{passive:true,capture:true});
 const now=()=>performance.now();
 const mark=()=>{if(viewport)expected={windowY:viewport.scrollY,top:container.scrollTop,until:now()+500}};
 return {
  mark,
  // Claim a synchronous app write only when no unobserved movement precedes it.
  write(change:()=>void){
   // The enclosing layout owns the whole write, including reflow after this
   // callback. An inner mark would prevent its final identity check.
   if(layoutDepth){change();return}
   container.getBoundingClientRect();
   const prior=expected,windowY=viewport?.scrollY??0,top=container.scrollTop;
   const matchedObserved=Math.abs(windowY-observed.windowY)<1&&Math.abs(top-observed.top)<1;
   const matchedOwned=!!prior&&Math.abs(windowY-prior.windowY)<1&&Math.abs(top-prior.top)<1;
   const oldPhase=phase;phase='write';try{change()}finally{try{if((matchedObserved||matchedOwned)&&expected===prior){container.getBoundingClientRect();if(expected===prior)mark()}}finally{phase=oldPhase}}
  },
  // Claim only a synchronous app-owned layout that starts at the last known
  // director position. Flush first so a pending unknown movement cannot be adopted.
  layout(change:()=>void){
   if(layoutDepth){change();return}
   container.getBoundingClientRect();
   const prior=expected;
   const matches=!!viewport&&!!prior&&Math.abs(viewport.scrollY-prior.windowY)<1&&Math.abs(container.scrollTop-prior.top)<1;
   const oldPhase=phase;phase='layout';layoutDepth++;try{change()}finally{
    layoutDepth--;
    try{if(matches&&expected===prior){container.getBoundingClientRect();if(expected===prior)mark()}}finally{phase=oldPhase}
   }
  },
  move(target:HTMLElement,block:ScrollLogicalPosition='center'){const oldPhase=phase;phase='move';try{target.scrollIntoView({block,behavior:'instant'});correctReadableScroll(container,target);mark()}finally{phase=oldPhase}},
  get phase(){return phase},
  ownsWindow(){return !!viewport&&!!expected&&now()<=expected.until&&Math.abs(viewport.scrollY-expected.windowY)<1},
  ownsElement(){return !!expected&&now()<=expected.until&&Math.abs(container.scrollTop-expected.top)<1},
  cancel(){expected=undefined},
 };
}
