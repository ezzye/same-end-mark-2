const registeredLayouts=new WeakMap<HTMLElement,()=>void>();

/** Explicit reveals need current sticky offsets before measuring their targets. */
export function refreshRoomComposerLayout(composer?:HTMLElement|null):void {
  if(composer)registeredLayouts.get(composer)?.();
}

/** A persistent editor is viewport chrome, rather than the timeline's scroll anchor. */
export function isPersistentComposerControl(container:HTMLElement,target:Element|null):boolean {
  const doc=container.ownerDocument,view=doc?.defaultView,composer=doc?.getElementById?.('room-composer');
  if(!view||!composer||!target||composer.isConnected===false||!composer.contains(target))return false;
  const panel=container.closest?.('#session-panel');
  if(panel&&!panel.contains(composer))return false;
  const style=view.getComputedStyle(composer),rect=composer.getBoundingClientRect();
  return ['sticky','fixed'].includes(style.position)&&style.display!=='none'&&style.visibility!=='hidden'&&style.visibility!=='collapse'&&style.opacity!=='0'&&rect.width>0&&rect.height>0;
}

/** Keep the single editor below the visible scoreboard and visual viewport edge.
 * Event bursts share one animation frame. This only changes a CSS offset; native
 * focus, selection, document scrolling and programme ownership stay with callers.
 */
export function createRoomComposerLayout(composer:HTMLElement):{update():void;dispose():void} {
  const doc=composer.ownerDocument,view=doc?.defaultView,score=doc?.getElementById?.('scoreboard');
  const property='--composer-sticky-top',saved=composer.style.getPropertyValue(property),priority=composer.style.getPropertyPriority(property);
  let pending:number|undefined,disposed=false,last:string|undefined;
  const measure=()=>{
    if(disposed||!view||registeredLayouts.get(composer)!==update)return;
    const visualTop=Number.isFinite(view.visualViewport?.offsetTop)?Math.max(0,view.visualViewport!.offsetTop):0;
    let top=visualTop;
    if(score){
      const style=view.getComputedStyle(score),rect=score.getBoundingClientRect();
      if(['sticky','fixed'].includes(style.position)&&style.display!=='none'&&style.visibility!=='hidden'&&style.visibility!=='collapse'&&rect.height>0&&rect.top<=visualTop+1&&rect.bottom>visualTop)top=Math.max(top,rect.bottom);
    }
    const value=`${Math.round(top*100)/100}px`;
    if(value!==last){composer.style.setProperty(property,value);last=value}
  };
  const update=()=>{if(pending!==undefined){view?.cancelAnimationFrame(pending);pending=undefined}measure()};
  const schedule=()=>{if(!disposed&&view&&pending===undefined)pending=view.requestAnimationFrame(()=>{pending=undefined;measure()})};
  registeredLayouts.set(composer,update);
  view?.addEventListener('scroll',schedule,{passive:true});
  view?.addEventListener('resize',schedule,{passive:true});
  view?.visualViewport?.addEventListener('scroll',schedule,{passive:true});
  view?.visualViewport?.addEventListener('resize',schedule,{passive:true});
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):undefined;
  if(score)observer?.observe(score);observer?.observe(composer);
  update();
  return {update,dispose(){
    if(disposed)return;disposed=true;if(pending!==undefined)view?.cancelAnimationFrame(pending);pending=undefined;
    view?.removeEventListener('scroll',schedule);view?.removeEventListener('resize',schedule);
    view?.visualViewport?.removeEventListener('scroll',schedule);view?.visualViewport?.removeEventListener('resize',schedule);observer?.disconnect();
    if(registeredLayouts.get(composer)===update){registeredLayouts.delete(composer);if(saved)composer.style.setProperty(property,saved,priority);else composer.style.removeProperty(property)}
  }};
}
