import {correctReadableScroll} from './readable-viewport';
/** Shared observation of a director-owned scroll; all listeners may inspect it. */
export function createDirectorScroll(container:HTMLElement){
 const viewport=container.ownerDocument?.defaultView;
 let expected:{windowY:number;top:number;until:number}|undefined;
 const now=()=>performance.now();
 const mark=()=>{if(viewport)expected={windowY:viewport.scrollY,top:container.scrollTop,until:now()+500}};
 return {
  mark,
  // Claim only a synchronous app-owned layout that starts at the last known
  // director position. Flush first so a pending unknown movement cannot be adopted.
  layout(change:()=>void){
   container.getBoundingClientRect();
   const prior=expected;
   const matches=!!viewport&&!!prior&&Math.abs(viewport.scrollY-prior.windowY)<1&&Math.abs(container.scrollTop-prior.top)<1;
   try{change()}finally{
    if(matches&&expected===prior){container.getBoundingClientRect();if(expected===prior)mark()}
   }
  },
  move(target:HTMLElement,block:ScrollLogicalPosition='center'){target.scrollIntoView({block,behavior:'instant'});correctReadableScroll(container,target);mark()},
  ownsWindow(){return !!viewport&&!!expected&&now()<=expected.until&&Math.abs(viewport.scrollY-expected.windowY)<1},
  ownsElement(){return !!expected&&now()<=expected.until&&Math.abs(container.scrollTop-expected.top)<1},
  cancel(){expected=undefined},
 };
}
