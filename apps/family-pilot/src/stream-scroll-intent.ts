/** Distinguish an observed movement on the reader's scroll surfaces from our own scroll. */
export function createStreamScrollIntent(initial:{windowY:number;timelineY:number}){
 let previous={...initial};
 return {
  observe(next:{windowY:number;timelineY:number},owned:{window:boolean;timeline:boolean}){
   const windowMoved=Number.isFinite(next.windowY)&&Math.abs(next.windowY-previous.windowY)>=1;
   const timelineMoved=Number.isFinite(next.timelineY)&&Math.abs(next.timelineY-previous.timelineY)>=1;
   if(Number.isFinite(next.windowY))previous.windowY=next.windowY;
   if(Number.isFinite(next.timelineY))previous.timelineY=next.timelineY;
   return windowMoved&&!owned.window||timelineMoved&&!owned.timeline;
  }
 };
}
