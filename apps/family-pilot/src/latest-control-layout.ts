type Rect = {left:number;right:number;top:number;bottom:number};
type Viewport = {innerWidth:number;innerHeight:number;getComputedStyle(element:Element):CSSStyleDeclaration};
const MAX_VISIBLE_ROWS=64, MAX_ELEMENTS=512;
const overlap=(a:Rect,b:Rect)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;

/** Measure each visible word/control/media box once. Unknown or excessive layout
 * falls back to the ordinary in-flow button rather than covering room content. */
export function latestObstacles(rows:Iterable<Element>,extras:readonly Element[],view:Viewport,top:number,surrounding?:{root:Element;exclude:readonly Element[]}){
 const rects:Rect[]=[],measured=new Map<Element,DOMRect>(),boxes=new Set<string>(),visited=new Set<Element>();
 let visibleRows=0,elements=0;
 const measure=(element:Element)=>{
  let rect=measured.get(element);
  if(!rect){
   rect=element.getBoundingClientRect();
   if(![rect.left,rect.right,rect.top,rect.bottom].every(Number.isFinite))throw Error('Unknown control obstacle geometry');
   measured.set(element,rect);
  }
  return rect;
 };
 const visible=(r:Rect)=>r.right>r.left&&r.bottom>r.top&&r.right>0&&r.left<view.innerWidth&&r.bottom>top&&r.top<view.innerHeight;
 const add=(element:Element)=>{
  const r=measure(element);
  const style=view.getComputedStyle(element);
  if(!visible(r)||style.display==='none'||style.visibility==='hidden'||style.opacity==='0')return;
  const key=[r.left,r.right,r.top,r.bottom].join(':');
  if(!boxes.has(key)){boxes.add(key);rects.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom})}
 };
 const collect=(root:Element,excluded:ReadonlySet<Element>)=>{
  const pending:Element[]=[root];
  while(pending.length){
   const element=pending.pop()!;
   if(excluded.has(element)||visited.has(element))continue;
   visited.add(element);
   if(++elements>MAX_ELEMENTS)throw Error('Control obstacle limit reached');
   const style=view.getComputedStyle(element);
   if(style.display==='none'||style.opacity==='0')continue;
   if(element.tagName==='DETAILS'&&!(element as HTMLDetailsElement).open){
    // Closed disclosure contents can retain layout boxes without being painted.
    // Protect its visible box and first summary; other descendants are hidden.
    add(element);
    const summary=Array.from(element.children).find(child=>child.tagName==='SUMMARY');
    if(summary)pending.push(summary);
    continue;
   }
   // Parents can be offscreen while positioned descendants are visible.
   // Only hidden branches and explicit exclusions can skip a whole subtree.
   const text=element.childNodes
    ?Array.from(element.childNodes).some(node=>node.nodeType===3&&!!node.textContent?.trim())
    :!!element.textContent?.trim();
   if(text||element.matches?.('button,input,textarea,select,a[href],summary,img,video,audio'))add(element);
   pending.push(...Array.from(element.children));
  }
 };
 try{
  for(const row of rows){
   if(!visible(measure(row)))continue;
   if(++visibleRows>MAX_VISIBLE_ROWS)return {complete:false,rects:[]};
   collect(row,new Set());
  }
  if(surrounding)collect(surrounding.root,new Set(surrounding.exclude));
  for(const element of extras)add(element);
  return {complete:true,rects};
 }catch{return {complete:false,rects:[]}}
}

/** A descending pass can only move the button upwards, so previously considered
 * obstacles cannot become newly covered. No DOM reads occur during placement. */
export function latestPlacement(width:number,height:number,viewWidth:number,viewHeight:number,top:number,obstacles:readonly Rect[]){
 if(![width,height,viewWidth,viewHeight,top].every(Number.isFinite)||width<=0||height<=0||width>viewWidth-24)return;
 if(obstacles.some(r=>![r.left,r.right,r.top,r.bottom].every(Number.isFinite)))return;
 const ordered=[...obstacles].sort((a,b)=>b.top-a.top);
 for(const left of [(viewWidth-width)/2,12,viewWidth-width-12]){
  let bottom=12;
  const box=()=>({left,right:left+width,top:viewHeight-bottom-height,bottom:viewHeight-bottom});
  for(const obstacle of ordered)if(overlap(box(),obstacle))bottom=Math.max(bottom,viewHeight-obstacle.top+8);
  const rect=box();
  if(rect.left>=0&&rect.right<=viewWidth&&rect.top>=top&&rect.bottom<=viewHeight&&!ordered.some(obstacle=>overlap(rect,obstacle)))return {left,bottom};
 }
}
