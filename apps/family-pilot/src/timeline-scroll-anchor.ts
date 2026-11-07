import {readableViewport,correctReadableScroll} from './readable-viewport';
/** Capture a reader's visible position on the real scrolling surface. */
type Snapshot={surface:'document'|'element';container:HTMLElement;viewport:Window;position:number;anchor?:Element;anchorTop?:number;atBottom:boolean;focused:boolean;mediaFollowing:boolean;anchorFromCentre:boolean};
const rectVisible=(rect:DOMRect,top:number,bottom:number)=>rect.bottom>top&&rect.top<bottom&&rect.height>0;
export function captureTimelineScroll(container:HTMLElement,candidates:readonly Element[],preferReaderAnchor=false):Snapshot|undefined {
 const doc=container.ownerDocument,viewport=doc?.defaultView;if(!viewport)return;
 const overflow=viewport.getComputedStyle(container).overflowY;
 const surface=container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow)?'element':'document';
 const position=surface==='element'?container.scrollTop:viewport.scrollY;
 const bounds=container.getBoundingClientRect(),height=viewport.innerHeight;
 const active=doc.activeElement,activeRect=active&&active!==doc.body&&active!==doc.documentElement?active.getBoundingClientRect():undefined;
 const {top,bottom}=readableViewport(container);
 const score=doc.getElementById?.('scoreboard');
 const focusBounds=score?.contains(active)?{top:0,bottom:height}:container.contains?.(active)?{top,bottom}:readableViewport(container,false,active||undefined);
 const focused=!!activeRect&&rectVisible(activeRect,focusBounds.top,focusBounds.bottom);
 const visible=candidates.filter(node=>node.isConnected).map(node=>({node,rect:node.getBoundingClientRect()})).filter(x=>x.rect.height>0&&x.rect.bottom>top&&x.rect.top<bottom);
 // Use the card at the centre of the visible reading area, not the top of
 // a tall preceding card whose bottom can grow while its top stays still.
 const centre=(top+bottom)/2;
 const distance=(r:DOMRect)=>r.top>centre?r.top-centre:r.bottom<centre?centre-r.bottom:0;
 let chosen:{node:Element;rect:DOMRect}|undefined=visible.sort((a,b)=>distance(a.rect)-distance(b.rect))[0];
 let anchorFromCentre=false;
 if(preferReaderAnchor&&typeof doc.elementFromPoint==='function'){
  const panel=container.closest('#session-panel'),hit=doc.elementFromPoint(viewport.innerWidth/2,centre);
  const latest=doc.getElementById?.('timeline-latest');
  const hitFloatingControl=latest?.dataset?.floating==='true'&&(hit===latest||!!hit&&latest.contains(hit));
  if(!hitFloatingControl){
   const inPanel=!!hit&&!!panel?.contains(hit);
   const row=inPanel?visible.find(item=>item.node===hit||item.node.contains(hit!))?.node:undefined;
   const structural=hit?.matches?.('#session-panel,#room-main,#room-feed,#room-rail,#room-timeline');
   const external=surface==='document'&&inPanel&&hit&&!container.contains(hit)&&!structural?hit:undefined;
   const node=row||external,rect=node?.getBoundingClientRect();
   chosen=node?.isConnected&&rect&&rect.height>0&&rect.top<=centre&&rect.bottom>=centre?{node,rect}:undefined;
   anchorFromCentre=!!chosen;
  }
 }
 const useFocus=focused&&(!preferReaderAnchor||!chosen);
 const anchor=useFocus?active!:chosen?.node,anchorTop=useFocus?activeRect!.top:chosen?.rect.top;
 const atBottom=surface==='element'?container.scrollHeight-container.scrollTop-container.clientHeight<=24:bounds.bottom<=height+24;
 return {surface,container,viewport,position,anchor,anchorTop,atBottom,focused,anchorFromCentre:!useFocus&&anchorFromCentre,mediaFollowing:!!container.closest('#session-panel')?.classList.contains('media-following')};
}

/** Apply only synchronous layout compensation; leave new scroll input alone. */
export function restoreTimelineScroll(snapshot:Snapshot,added:boolean,readerIntent:boolean):number|undefined {
 const {container,viewport,surface,anchor,anchorTop,position}=snapshot;
 if(snapshot.mediaFollowing||container.closest('#session-panel')?.classList.contains('media-following'))return;
 const current=surface==='element'?container.scrollTop:viewport.scrollY;
 if(Math.abs(current-position)>1)return;
 let delta=0;
 if(snapshot.atBottom&&added&&!readerIntent&&!snapshot.focused){
  if(surface==='element'){container.scrollTop=container.scrollHeight;return}
  delta=Math.max(0,container.getBoundingClientRect().bottom-viewport.innerHeight);
 }else if(anchor?.isConnected&&anchorTop!==undefined){delta=anchor.getBoundingClientRect().top-anchorTop}
 if(!Number.isFinite(delta)||Math.abs(delta)<1)return;
 if(surface==='element'){container.scrollTop+=delta;return}
 viewport.scrollBy(0,delta);return viewport.scrollY;
}

/** Explicit Latest uses the actual scroll surface; it is a user-requested move. */
export function scrollTimelineLatest(container:HTMLElement):{surface:'document'|'element';position:number}|undefined {
 const viewport=container.ownerDocument?.defaultView;if(!viewport)return;
 const overflow=viewport.getComputedStyle(container).overflowY;
 if(container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow)){
  container.scrollTop=container.scrollHeight;if(container.lastElementChild)correctReadableScroll(container,container.lastElementChild as HTMLElement);return {surface:'element',position:container.scrollTop};
 }
 const last=container.lastElementChild;if(!last)return;
 last.scrollIntoView({block:'end'});correctReadableScroll(container,last as HTMLElement);return {surface:'document',position:viewport.scrollY};
}

/** Preserve a specifically selected visible player or editor across a synchronous
 * layout change above the timeline. This does not alter normal media-follow rules. */
export function captureExplicitLayoutAnchor(container:HTMLElement,anchor:Element):()=>number|undefined {
 const view=container.ownerDocument?.defaultView,top=anchor.getBoundingClientRect().top,windowY=view?.scrollY,elementY=container.scrollTop;
 return ()=>{if(!view||windowY===undefined||!anchor.isConnected||Math.abs(view.scrollY-windowY)>1||Math.abs(container.scrollTop-elementY)>1)return;const delta=anchor.getBoundingClientRect().top-top;if(!Number.isFinite(delta)||Math.abs(delta)<1)return;view.scrollBy(0,delta);return view.scrollY};
}
