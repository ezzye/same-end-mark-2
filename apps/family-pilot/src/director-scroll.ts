/** Shared observation of a director-owned scroll; all listeners may inspect it. */
export function createDirectorScroll(container:HTMLElement){
 const viewport=container.ownerDocument?.defaultView;
 let expected:{windowY:number;top:number;until:number}|undefined;
 const now=()=>performance.now();
 const mark=()=>{if(viewport)expected={windowY:viewport.scrollY,top:container.scrollTop,until:now()+500}};
 return {
  mark,
  move(target:HTMLElement,block:ScrollLogicalPosition='center'){target.scrollIntoView({block,behavior:'instant'});mark()},
  ownsWindow(){return !!viewport&&!!expected&&now()<=expected.until&&Math.abs(viewport.scrollY-expected.windowY)<1},
  ownsElement(){return !!expected&&now()<=expected.until&&Math.abs(container.scrollTop-expected.top)<1},
  cancel(){expected=undefined},
 };
}
