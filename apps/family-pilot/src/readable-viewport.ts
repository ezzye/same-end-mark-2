import {refreshRoomComposerLayout} from './room-composer-layout';

type Rectangle = {top:number;bottom:number;left:number;right:number};
const validRectangle = (r:Rectangle) => [r.top,r.bottom,r.left,r.right].every(Number.isFinite) && r.bottom>r.top && r.right>r.left;
function intersection(a:Rectangle,b:Rectangle):Rectangle {
 return {top:Math.max(a.top,b.top),bottom:Math.min(a.bottom,b.bottom),left:Math.max(a.left,b.left),right:Math.min(a.right,b.right)};
}
const area = (r:Rectangle) => Math.max(0,r.bottom-r.top)*Math.max(0,r.right-r.left);

/** Surface edges exclude stuck controls over the stream. Floating controls and
 * partial-width overlays are local obstructions. Visual viewport bounds also
 * exclude a software keyboard without moving the document or focused editor. */
export function readableViewport(container:HTMLElement, intersect=true, exempt?:Element){
 const doc=container.ownerDocument,view=doc?.defaultView;
 refreshRoomComposerLayout(doc?.getElementById?.('room-composer'));
 const visual=view?.visualViewport;
 const height=visual&&Number.isFinite(visual.height)&&visual.height>0?visual.height:view?.innerHeight||0;
 const visualTop=visual&&Number.isFinite(visual.offsetTop)?Math.max(0,visual.offsetTop):0;
 const visualLeft=visual&&Number.isFinite(visual.offsetLeft)?Math.max(0,visual.offsetLeft):0;
 const style=view?.getComputedStyle?.(container);
 const nested=intersect&&!!style&&['auto','scroll','overlay'].includes(style.overflowY)&&container.scrollHeight>container.clientHeight;
 const bounds=nested?container.getBoundingClientRect():undefined;
 let top=nested?Math.max(visualTop,bounds!.top):visualTop,bottom=nested?Math.min(visualTop+height,bounds!.bottom):visualTop+height;
 const width=visual&&Number.isFinite(visual.width)&&visual.width>0?visual.width:view?.innerWidth||0;
 const left=nested&&Number.isFinite(bounds!.left)?Math.max(visualLeft,bounds!.left):visualLeft;
 const right=nested&&Number.isFinite(bounds!.right)?Math.min(visualLeft+width,bounds!.right):visualLeft+width;
 const score=doc?.getElementById?.('scoreboard');
 if(score&&view?.getComputedStyle?.(score).position==='sticky'){
  const rect=score.getBoundingClientRect();
  if(rect.height>0&&rect.top<=visualTop+1&&rect.bottom>visualTop)top=Math.max(top,Math.min(bottom,rect.bottom));
 }
 const latest=doc?.getElementById?.('timeline-latest');
 const occlusions:Rectangle[]=[];
 const streamControls=doc?.getElementById?.('stream-primary-controls');
 if(streamControls&&streamControls!==exempt&&!(exempt&&streamControls.contains?.(exempt))){
  const controlStyle=view?.getComputedStyle?.(streamControls),rect=streamControls.getBoundingClientRect();
  if(controlStyle?.position==='fixed'&&controlStyle.display!=='none'&&controlStyle.visibility!=='hidden'&&controlStyle.visibility!=='collapse'&&controlStyle.opacity!=='0'&&validRectangle(rect)){
   const clipped=intersection(rect,{top,bottom,left,right});if(area(clipped)>0)occlusions.push(clipped);
  }
 }
 const composer=doc?.getElementById?.('room-composer');
 if(composer&&composer!==exempt&&!(exempt&&composer.contains?.(exempt))){
  const style=view?.getComputedStyle?.(composer),rect=composer.getBoundingClientRect(),pin=Number.parseFloat(style?.top||'');
  if(style&&['sticky','fixed'].includes(style.position)&&style.display!=='none'&&style.visibility!=='hidden'&&style.visibility!=='collapse'&&style.opacity!=='0'&&validRectangle(rect)&&Number.isFinite(pin)&&rect.top<=pin+1&&rect.bottom>top){
   const column=container.getBoundingClientRect?.(),columnLeft=column&&Number.isFinite(column.left)?Math.max(left,column.left):left,columnRight=column&&Number.isFinite(column.right)?Math.min(right,column.right):right;
   if(rect.left<columnRight&&rect.right>columnLeft){
    if(rect.left<=columnLeft+1&&rect.right>=columnRight-1)top=Math.max(top,Math.min(bottom,rect.bottom));
    else{const clipped=intersection(rect,{top,bottom,left:columnLeft,right:columnRight});if(area(clipped)>0)occlusions.push(clipped)}
   }
  }
 }
 if(latest&&latest!==exempt&&latest.dataset?.floating==='true'){
  const style=view?.getComputedStyle?.(latest),rect=latest.getBoundingClientRect();
  if(style?.position==='fixed'&&style.display!=='none'&&style.visibility!=='hidden'&&style.opacity!=='0'&&validRectangle(rect)){
   const clipped=intersection(rect,{top,bottom,left,right});
   if(area(clipped)>0)occlusions.push(clipped);
  }
 }
 top=Math.max(0,Math.min(top,bottom));bottom=Math.max(top,bottom);
 return {top,bottom,left,right,width:Math.max(0,right-left),height:bottom-top,occlusions,nested,view};
}

/** Fraction of the available picture area, subtracting only actual overlap. */
export function visibleMediaFraction(rect:Rectangle,bounds:Rectangle&{occlusions:readonly Rectangle[]}){
 if(!validRectangle(rect)||!validRectangle(bounds))return 0;
 const denominator=Math.min(rect.right-rect.left,bounds.right-bounds.left)*Math.min(rect.bottom-rect.top,bounds.bottom-bounds.top);
 if(!Number.isFinite(denominator)||denominator<=0)return 0;
 const visible=intersection(rect,bounds);
 let pixels=area(visible);
 for(const obstruction of bounds.occlusions)if(validRectangle(obstruction))pixels-=area(intersection(visible,obstruction));
 return Math.max(0,Math.min(1,pixels/denominator));
}

/** A director presentation promises the whole target, including local controls. */
export function targetUnobscured(rect:Rectangle,bounds:Rectangle&{occlusions:readonly Rectangle[]}){
 return validRectangle(rect)&&validRectangle(bounds)&&rect.top>=bounds.top-1&&rect.bottom<=bounds.bottom+1&&
  rect.left>=bounds.left-1&&rect.right<=bounds.right+1&&bounds.occlusions.every(obstruction=>!validRectangle(obstruction)||area(intersection(rect,obstruction))===0);
}
/** Correct only a clipped edge after the browser's own scroll; oversized items align at top. */
export function correctReadableScroll(container:HTMLElement,target:HTMLElement){
 for(let pass=0;pass<2;pass++){
  const bounds=readableViewport(container,true,target),rect=target.getBoundingClientRect?.();
  if(!bounds.view||!rect||!Number.isFinite(rect.top)||!Number.isFinite(rect.bottom)||bounds.height<=0)return;
  const height=rect.bottom-rect.top;
  let delta=0;
  if(height>bounds.height){if(Math.abs(rect.top-bounds.top)>1)delta=rect.top-bounds.top}
  else if(rect.top<bounds.top-1)delta=rect.top-bounds.top;
  else if(rect.bottom>bounds.bottom+1)delta=rect.bottom-bounds.bottom;
  else if(validRectangle(rect)){
   for(const obstruction of bounds.occlusions){
    if(area(intersection(rect,obstruction))<=0)continue;
    // Move an explicitly revealed target only when it is actually covered and
    // one complete placement fits. A control in a gap must not cause a jump.
    const moves=[rect.bottom-obstruction.top,rect.top-obstruction.bottom]
     .filter(move=>rect.top-move>=bounds.top-1&&rect.bottom-move<=bounds.bottom+1)
     .sort((a,b)=>Math.abs(a)-Math.abs(b));
    if(moves.length)delta=moves[0];
    break;
   }
  }
  if(!Number.isFinite(delta)||Math.abs(delta)<=1)return;
  // The next pass must measure the completed correction, not an animation.
  if(bounds.nested)container.scrollTop+=delta;else bounds.view.scrollBy({left:0,top:delta,behavior:'instant'});
 }
}
