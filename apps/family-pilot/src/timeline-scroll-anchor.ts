import {readableViewport,correctReadableScroll} from './readable-viewport';
import {isPersistentComposerControl} from './room-composer-layout';
/** Capture a reader's visible position on the real scrolling surface. */
type TimelineEdge='start'|'end';
type Snapshot={surface:'document'|'element';container:HTMLElement;viewport:Window;position:number;anchor?:Element;anchorTop?:number;passage?:{node:Element;top:number};edge:TimelineEdge;atStart:boolean;atDocumentHeader:boolean;atBottom:boolean;focused:boolean;mediaFollowing:boolean;anchorFromCentre:boolean};
const rectVisible=(rect:DOMRect,top:number,bottom:number)=>rect.bottom>top&&rect.top<bottom&&rect.height>0;
export function captureTimelineScroll(container:HTMLElement,candidates:readonly Element[],preferReaderAnchor=false,edge:TimelineEdge='end',disappearing?:Element):Snapshot|undefined {
 const doc=container.ownerDocument,viewport=doc?.defaultView;if(!viewport)return;
 const overflow=viewport.getComputedStyle(container).overflowY;
 const surface=container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow)?'element':'document';
 const position=surface==='element'?container.scrollTop:viewport.scrollY;
 const bounds=container.getBoundingClientRect(),height=viewport.innerHeight;
 const active=doc.activeElement,activeRect=active&&active!==doc.body&&active!==doc.documentElement?active.getBoundingClientRect():undefined;
 const {top,bottom,left,right}=readableViewport(container);
 const score=doc.getElementById?.('scoreboard');
 const focusBounds=score?.contains(active)?{top:0,bottom:height}:container.contains?.(active)?{top,bottom}:readableViewport(container,false,active||undefined);
 const willDisappear=(node:Element|null)=>!!node&&!!disappearing&&(node===disappearing||disappearing.contains?.(node));
 const focused=!willDisappear(active)&&!!activeRect&&rectVisible(activeRect,focusBounds.top,focusBounds.bottom);
 const visible=candidates.filter(node=>node.isConnected).map(node=>({node,rect:node.getBoundingClientRect()})).filter(x=>x.rect.height>0&&x.rect.bottom>top&&x.rect.top<bottom);
 // Use the card at the centre of the visible reading area, not the top of
 // a tall preceding card whose bottom can grow while its top stays still.
 const centre=(top+bottom)/2;
 const distance=(r:DOMRect)=>r.top>centre?r.top-centre:r.bottom<centre?centre-r.bottom:0;
 let chosen:{node:Element;rect:DOMRect}|undefined=visible.sort((a,b)=>distance(a.rect)-distance(b.rect))[0];
 let anchorFromCentre=false;
 let passage:Snapshot['passage'];
 if(preferReaderAnchor&&typeof doc.elementFromPoint==='function'){
  // The timeline can occupy one column beside the persistent composer. Test
  // the visible column itself rather than the centre of the whole window.
  const columnLeft=Math.max(left,Number.isFinite(bounds.left)?bounds.left:0);
  const columnRight=Math.min(right,Number.isFinite(bounds.right)?bounds.right:viewport.innerWidth);
  const centreX=columnRight>columnLeft?(columnLeft+columnRight)/2:viewport.innerWidth/2;
  const panel=container.closest('#session-panel'),hit=doc.elementFromPoint(centreX,centre);
  const latest=doc.getElementById?.('timeline-latest');
  const hitFloatingControl=latest?.dataset?.floating==='true'&&(hit===latest||!!hit&&latest.contains(hit));
  if(!hitFloatingControl&&!willDisappear(hit)){
   const inPanel=!!hit&&!!panel?.contains(hit);
   const structural=hit?.matches?.('#session-panel,#room-main,#room-feed,#room-stream,#room-rail,#room-timeline');
   // A retained row is still readable, even while inert makes hit testing skip it.
   const retained=(!hit||structural)?visible.find(({node,rect})=>
    node.hasAttribute?.('inert')&&rect.top<=centre&&rect.bottom>=centre&&rect.left<=centreX&&rect.right>=centreX):undefined;
   const row=(inPanel?visible.find(item=>item.node===hit||item.node.contains(hit!))?.node:undefined)??retained?.node;
   const external=surface==='document'&&inPanel&&hit&&!container.contains(hit)&&!structural&&!isPersistentComposerControl(container,hit)?hit:undefined;
   const node=row||external,rect=node?.getBoundingClientRect();
   const centreReader=node?.isConnected&&rect&&rect.height>0&&rect.top<=centre&&rect.bottom>=centre?{node,rect}:undefined;
   // A wheel can leave the floating Latest button focused. In a gap between
   // cards, preserve nearby reading content rather than that fixed control.
   const keepNearbyReader=inPanel&&structural&&!!chosen&&latest?.dataset?.floating==='true'&&
    (active===latest||!!active&&latest.contains(active))&&viewport.getComputedStyle(latest).position==='fixed';
   if(centreReader||!keepNearbyReader)chosen=centreReader;
   anchorFromCentre=!!centreReader;
   // A session heading can move within the card. The paragraph under the
   // reader stays the visual reference while the card remains its identity.
   // The centre can land on a card's Reply button just below the passage.
   const body=centreReader&&row&&(hit?.closest?.('.card-body, .kept-text')??
     row.querySelector?.('.card-body, .kept-text'));
   if(body&&row?.contains(body)){
    const box=body.getBoundingClientRect();
    if(rectVisible(box,top,bottom))passage={node:body,top:box.top};
   }
  }
 }
 // A pinned editor keeps its own screen position through the browser's sticky
 // layout. It must not displace the visible timeline's reading anchor.
 const useFocus=focused&&!isPersistentComposerControl(container,active)&&(!preferReaderAnchor||!chosen);
 const anchor=useFocus?active!:chosen?.node,anchorTop=useFocus?activeRect!.top:chosen?.rect.top;
 const atStart=surface==='element'?container.scrollTop<=24:bounds.top>=top-24;
 const atBottom=surface==='element'?container.scrollHeight-container.scrollTop-container.clientHeight<=24:bounds.bottom<=height+24;
 return {surface,container,viewport,position,anchor,anchorTop,passage:useFocus?undefined:passage,edge,atStart,atDocumentHeader:surface==='document'&&position<=1&&bounds.top>top+24,atBottom,focused,anchorFromCentre:!useFocus&&anchorFromCentre,mediaFollowing:!!container.closest('#session-panel')?.classList.contains('media-following')};
}

/** Apply only synchronous layout compensation; leave new scroll input alone. */
export function restoreTimelineScroll(snapshot:Snapshot,added:boolean,readerIntent:boolean):number|undefined {
 const {container,viewport,surface,anchor,anchorTop,position}=snapshot;
 if(snapshot.mediaFollowing||container.closest('#session-panel')?.classList.contains('media-following'))return;
 const current=surface==='element'?container.scrollTop:viewport.scrollY;
 if(Math.abs(current-position)>1)return;
 // At the top of the room the header is the reading position, even after a
 // manual scroll. A newly arrived card can push the first post down naturally.
 if(snapshot.edge==='start'&&snapshot.atDocumentHeader&&!snapshot.focused)return;
 let delta=0;
 if(snapshot.edge==='start'&&snapshot.atStart&&added&&!readerIntent&&!snapshot.focused){
  // A document already showing the timeline's start must not jump past the
  // room controls above it. A nested timeline can follow its own first row.
  if(surface==='element')container.scrollTop=0;
  return;
 }
 if(snapshot.edge==='end'&&snapshot.atBottom&&added&&!readerIntent&&!snapshot.focused){
  if(surface==='element'){container.scrollTop=container.scrollHeight;return}
  delta=Math.max(0,container.getBoundingClientRect().bottom-viewport.innerHeight);
 }else if(anchor?.isConnected&&anchorTop!==undefined){
  const passage=snapshot.passage;
  const box=passage?.node.isConnected&&anchor.contains(passage.node)?passage.node.getBoundingClientRect():undefined;
  if(passage&&box&&box.height>0)delta=box.top-passage.top;
  else {
   const row=anchor.getBoundingClientRect();
   if(row.height<=0)return;
   delta=row.top-anchorTop;
  }
 }
 if(!Number.isFinite(delta)||Math.abs(delta)<1)return;
 if(surface==='element'){container.scrollTop+=delta;return}
 // Safari can apply scrollBy from the layout viewport after the keyboard has
 // panned the visual viewport. Use the captured page position as the absolute
 // baseline so that collapsing that offset does not move the reader backwards.
 viewport.scrollTo({left:viewport.scrollX,top:position+delta,behavior:'instant'});return viewport.scrollY;
}

/** Explicit Latest uses the actual scroll surface; it is a user-requested move. */
export function scrollTimelineLatest(container:HTMLElement,edge:TimelineEdge='end'):{surface:'document'|'element';position:number}|undefined {
 const viewport=container.ownerDocument?.defaultView;if(!viewport)return;
 const overflow=viewport.getComputedStyle(container).overflowY;
 const target=edge==='start'?container.firstElementChild:container.lastElementChild;
 if(container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow)){
  container.scrollTop=edge==='start'?0:container.scrollHeight;if(target)correctReadableScroll(container,target as HTMLElement);return {surface:'element',position:container.scrollTop};
 }
 if(!target)return;
 target.scrollIntoView({block:edge,behavior:'instant'});correctReadableScroll(container,target as HTMLElement);return {surface:'document',position:viewport.scrollY};
}

/** Preserve a specifically selected visible player or editor across a synchronous
 * layout change above the timeline. This does not alter normal media-follow rules. */
export function captureExplicitLayoutAnchor(container:HTMLElement,anchor:Element):()=>number|undefined {
 const doc=container.ownerDocument,view=doc?.defaultView,top=anchor.getBoundingClientRect().top,windowY=view?.scrollY,elementY=container.scrollTop;
 const fullscreen=!!doc?.fullscreenElement,overflow=view?.getComputedStyle(container).overflowY;
 const nested=container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow||'')&&!!container.contains?.(anchor);
 return ()=>{
  if(!view||windowY===undefined||fullscreen||doc.fullscreenElement||container.isConnected===false||!anchor.isConnected||Math.abs(view.scrollY-windowY)>1||Math.abs(container.scrollTop-elementY)>1)return;
  const delta=anchor.getBoundingClientRect().top-top;if(!Number.isFinite(delta)||Math.abs(delta)<1)return;
  if(nested){container.scrollTop+=delta;return}
  view.scrollBy({left:0,top:delta,behavior:'instant'});return view.scrollY;
 };
}

/** Preserve a visible selected reply even when its DOM node is rebuilt. */
export function captureSharedReplyAnchor(container:HTMLElement,anchor:Element):((replacement:Element|undefined)=>number|undefined)|undefined {
 const view=container.ownerDocument.defaultView;if(!view||!anchor.isConnected)return;
 const rect=anchor.getBoundingClientRect(),bounds=readableViewport(container);
 if(!rectVisible(rect,bounds.top,bounds.bottom))return;
 const nested=container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(view.getComputedStyle(container).overflowY);
 const position=nested?container.scrollTop:view.scrollY;
 return replacement=>{
  if(!replacement?.isConnected||container.ownerDocument.fullscreenElement)return;
  const current=nested?container.scrollTop:view.scrollY;if(Math.abs(current-position)>1)return;
  const delta=replacement.getBoundingClientRect().top-rect.top;if(!Number.isFinite(delta)||Math.abs(delta)<1)return;
  if(nested){container.scrollTop+=delta;return}
  view.scrollBy({left:0,top:delta,behavior:'instant'});return view.scrollY;
 };
}
