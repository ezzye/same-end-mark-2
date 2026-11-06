/** Bounds of the actually readable timeline surface, excluding a stuck scoreboard. */
export function readableViewport(container:HTMLElement, intersect=true, exempt?:Element){
 const doc=container.ownerDocument,view=doc?.defaultView;
 const height=view?.innerHeight||0;
 const style=view?.getComputedStyle?.(container);
 const nested=intersect&&!!style&&['auto','scroll','overlay'].includes(style.overflowY)&&container.scrollHeight>container.clientHeight;
 const bounds=nested?container.getBoundingClientRect():undefined;
 let top=nested?Math.max(0,bounds!.top):0,bottom=nested?Math.min(height,bounds!.bottom):height;
 const score=doc?.getElementById?.('scoreboard');
 if(score&&view?.getComputedStyle?.(score).position==='sticky'){
  const rect=score.getBoundingClientRect();
  if(rect.height>0&&Math.abs(rect.top)<=1&&rect.bottom>0)top=Math.max(top,Math.min(bottom,rect.bottom));
 }
 const latest=doc?.getElementById?.('timeline-latest');
 if(latest&&latest!==exempt&&latest.dataset?.floating==='true'){
  const style=view?.getComputedStyle?.(latest),rect=latest.getBoundingClientRect(),reference=(exempt||container).getBoundingClientRect?.(),horizontal=!reference||!Number.isFinite(reference.left)||!Number.isFinite(reference.right)||!Number.isFinite(rect.left)||!Number.isFinite(rect.right)||rect.left<reference.right&&rect.right>reference.left;
  if(style?.position==='fixed'&&style.display!=='none'&&style.visibility!=='hidden'&&style.opacity!=='0'&&horizontal&&rect.height>0&&rect.bottom>top&&rect.top<bottom)bottom=Math.min(bottom,Math.max(top,rect.top));
 }
 top=Math.max(0,Math.min(top,bottom));bottom=Math.max(top,bottom);
 return {top,bottom,height:bottom-top,nested,view};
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
  if(!Number.isFinite(delta)||Math.abs(delta)<=1)return;
  if(bounds.nested)container.scrollTop+=delta;else bounds.view.scrollBy(0,delta);
 }
}
