/** Capture a reader's visible position on the real scrolling surface. */
type Snapshot={surface:'document'|'element';container:HTMLElement;viewport:Window;position:number;anchor?:Element;anchorTop?:number;atBottom:boolean;focused:boolean;mediaFollowing:boolean};
const rectVisible=(rect:DOMRect,height:number)=>rect.bottom>0&&rect.top<height&&rect.height>0;
export function captureTimelineScroll(container:HTMLElement,candidates:readonly Element[],preferReaderAnchor=false):Snapshot|undefined {
 const doc=container.ownerDocument,viewport=doc?.defaultView;if(!viewport)return;
 const overflow=viewport.getComputedStyle(container).overflowY;
 const surface=container.scrollHeight>container.clientHeight&&['auto','scroll','overlay'].includes(overflow)?'element':'document';
 const position=surface==='element'?container.scrollTop:viewport.scrollY;
 const bounds=container.getBoundingClientRect(),height=viewport.innerHeight;
 const active=doc.activeElement,activeRect=active&&active!==doc.body&&active!==doc.documentElement?active.getBoundingClientRect():undefined;
 const focused=!!activeRect&&rectVisible(activeRect,height);
 const top=surface==='element'?Math.max(0,bounds.top):0,bottom=surface==='element'?Math.min(height,bounds.bottom):height;
 const visible=candidates.filter(node=>node.isConnected).map(node=>({node,rect:node.getBoundingClientRect()})).filter(x=>x.rect.height>0&&x.rect.bottom>top&&x.rect.top<bottom);
 // Use the card at the centre of the visible reading area, not the top of
 // a tall preceding card whose bottom can grow while its top stays still.
 const centre=(top+bottom)/2;
 const distance=(r:DOMRect)=>r.top>centre?r.top-centre:r.bottom<centre?centre-r.bottom:0;
 const chosen=visible.sort((a,b)=>distance(a.rect)-distance(b.rect))[0];
 const useFocus=focused&&(!preferReaderAnchor||!chosen);
 const anchor=useFocus?active!:chosen?.node,anchorTop=useFocus?activeRect!.top:chosen?.rect.top;
 const atBottom=surface==='element'?container.scrollHeight-container.scrollTop-container.clientHeight<=24:bounds.bottom<=height+24;
 return {surface,container,viewport,position,anchor,anchorTop,atBottom,focused,mediaFollowing:!!container.closest('#session-panel')?.classList.contains('media-following')};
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
  container.scrollTop=container.scrollHeight;return {surface:'element',position:container.scrollTop};
 }
 const last=container.lastElementChild;if(!last)return;
 last.scrollIntoView({block:'end'});return {surface:'document',position:viewport.scrollY};
}
