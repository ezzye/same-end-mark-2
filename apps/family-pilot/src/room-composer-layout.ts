type ControlRect={top:number;bottom:number;left:number;right:number};
/** Test the fixed position against the composer, conservatively allowing for
 * the flow row being removed before the next fixed layout. */
export function streamControlsPlacement(view:{width:number;height:number;top:number;bottom:number},size:{width:number;height:number},composer?:ControlRect,defaultSize=size,flowHeight=0){
 const gap=8,right=view.width-gap,left=right-Math.min(defaultSize.width,Math.max(0,view.width-16)),visibleBottom=Math.min(view.height,view.bottom),bottom=visibleBottom-gap,top=bottom-defaultSize.height;
 if(![view.width,view.height,view.top,view.bottom,size.width,size.height,flowHeight].every(Number.isFinite)||size.width<=0||size.height<=0||flowHeight<0)return undefined;
 const overlaps=!!composer&&[composer.left,composer.right,composer.top,composer.bottom].every(Number.isFinite)&&left<composer.right&&right>composer.left&&top<composer.bottom+flowHeight&&bottom>composer.top-flowHeight;
 const base=view.height-visibleBottom+gap;
 return {flow:overlaps||view.height-base-size.height<view.top+gap,bottom:base};
}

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
 * Passive layout changes only update a CSS offset. A viewport resize may reveal
 * its clipped active control through the caller's scroll owner, without moving
 * focus or selection. Each kind of work has one bounded animation frame.
 */
export function createRoomComposerLayout(composer:HTMLElement,options:{write?:(change:()=>void)=>void;readableBottom?:(field:HTMLElement)=>number}={}):{update():void;dispose():void} {
  const doc=composer.ownerDocument,view=doc?.defaultView,score=doc?.getElementById?.('scoreboard'),controls=doc?.getElementById?.('stream-primary-controls');
  const property='--composer-sticky-top',saved=composer.style.getPropertyValue(property),priority=composer.style.getPropertyPriority(property);
  let pending:number|undefined,revealFrame:number|undefined,disposed=false,last:string|undefined;
  let resized:{target:HTMLElement;x:number;y:number}|undefined,normalControls:{width:number;height:number}|undefined;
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
    if(controls){
      const cs=view.getComputedStyle(composer),cr=composer.getBoundingClientRect(),bar=controls.getBoundingClientRect(),visual=view.visualViewport;
      const shown=cs.display!=='none'&&cs.visibility!=='hidden'&&cs.visibility!=='collapse'&&cs.opacity!=='0'&&cr.width>0&&cr.height>0;
      if(!controls.dataset.flow&&bar.width>0&&bar.height>0)normalControls={width:bar.width,height:bar.height};
      const barStyle=view.getComputedStyle(controls),margin=(Number.parseFloat(barStyle.marginTop||'')||0)+(Number.parseFloat(barStyle.marginBottom||'')||0);
      const flowHeight=controls.dataset.flow?Math.max(0,bar.height+margin):0;
      const placement=streamControlsPlacement({width:view.innerWidth,height:view.innerHeight,top,bottom:(visual?.offsetTop||0)+(visual?.height||view.innerHeight)},{width:bar.width,height:bar.height},shown?cr:undefined,normalControls,flowHeight);
      if(placement){const bottom=`${Math.round(placement.bottom*100)/100}px`,flow=placement.flow?'true':undefined;
        if(controls.style.getPropertyValue('--stream-controls-bottom')!==bottom)controls.style.setProperty('--stream-controls-bottom',bottom);
        if(controls.dataset.flow!==flow){const change=()=>{if(flow)controls.dataset.flow=flow;else delete controls.dataset.flow};if(options.write)options.write(change);else change()}
      }
    }
  };
  const update=()=>{if(pending!==undefined){view?.cancelAnimationFrame(pending);pending=undefined}measure()};
  const schedule=()=>{if(!disposed&&view&&pending===undefined)pending=view.requestAnimationFrame(()=>{pending=undefined;measure()})};
  const cancelReveal=()=>{resized=undefined;if(revealFrame!==undefined)view?.cancelAnimationFrame(revealFrame);revealFrame=undefined};
  const resize=()=>{
    schedule();
    const target=doc.activeElement as HTMLElement|null;
    if(disposed||!view||registeredLayouts.get(composer)!==update||!target||!composer.contains(target)||!target.matches?.('input,textarea,select,button,[contenteditable="true"]'))return;
    resized={target,x:view.scrollX||0,y:view.scrollY||0};
    if(revealFrame!==undefined)return;
    // Keep this separate from the offset frame: a synchronous readable-bounds
    // refresh may cancel that frame, but must neither reveal nor lose this intent.
    revealFrame=view.requestAnimationFrame(()=>{
      revealFrame=undefined;const intent=resized;resized=undefined;
      if(!intent||disposed||registeredLayouts.get(composer)!==update||doc.activeElement!==intent.target||!composer.contains(intent.target)||intent.target.isConnected===false||Math.abs((view.scrollX||0)-intent.x)>=1||Math.abs((view.scrollY||0)-intent.y)>=1)return;
      update();
      const visual=view.visualViewport,style=view.getComputedStyle(composer);
      const top=Math.max(visual?.offsetTop||0,Number.parseFloat(style.top)||0);
      const visualBottom=(visual?.offsetTop||0)+(visual?.height||view.innerHeight);
      // The inline editor shares the screen with the bottom tabs. The full-screen sheet covers them.
      const bottom=style.position==='static'?(options.readableBottom?.(intent.target)??visualBottom):visualBottom;
      const left=visual?.offsetLeft||0,right=left+(visual?.width||view.innerWidth);
      const entry=intent.target.closest?.('.chat-entry')??intent.target;
      const field=entry.getBoundingClientRect();
      if(!(field.width>0&&field.height>0&&bottom>top&&right>left)||field.top>=top&&field.bottom<=bottom&&field.left>=left&&field.right<=right)return;
      const group=composer.getBoundingClientRect(),target=group.height<=bottom-top&&group.width<=right-left?group:field;
      const y=target.top<top?target.top-top:target.bottom>bottom?target.bottom-bottom:0,x=target.left<left?target.left-left:target.right>right?target.right-right:0;
      if(x||y){const change=()=>view.scrollBy({left:x,top:y,behavior:'instant'});if(options.write)options.write(change);else change()}
    });
  };
  registeredLayouts.set(composer,update);
  view?.addEventListener('scroll',schedule,{passive:true});
  view?.addEventListener('resize',resize,{passive:true});
  view?.visualViewport?.addEventListener('scroll',schedule,{passive:true});
  view?.visualViewport?.addEventListener('resize',resize,{passive:true});
  for(const event of ['wheel','touchmove','pointerdown','keydown','focusin','focusout'])view?.addEventListener(event,cancelReveal,{passive:true,capture:true});
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):undefined;
  if(score)observer?.observe(score);observer?.observe(composer);if(controls)observer?.observe(controls);
  update();
  return {update,dispose(){
    if(disposed)return;disposed=true;if(pending!==undefined)view?.cancelAnimationFrame(pending);pending=undefined;cancelReveal();
    view?.removeEventListener('scroll',schedule);view?.removeEventListener('resize',resize);
    view?.visualViewport?.removeEventListener('scroll',schedule);view?.visualViewport?.removeEventListener('resize',resize);observer?.disconnect();
    for(const event of ['wheel','touchmove','pointerdown','keydown','focusin','focusout'])view?.removeEventListener(event,cancelReveal,true);
    if(registeredLayouts.get(composer)===update){registeredLayouts.delete(composer);if(saved)composer.style.setProperty(property,saved,priority);else composer.style.removeProperty(property)}
  }};
}
