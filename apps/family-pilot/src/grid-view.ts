import {createGridBook,slotKind,type PageTemplate,type Slot} from './grid-page';

const FILL_WAIT_MS=3000;
type Entry={id:string;kind:string};
type Place={slot:Slot;id?:string;rows:Set<HTMLElement>;height:number;appeared:boolean;emptySince?:number;hold?:HTMLElement};
type Options={
 list:HTMLElement;template:PageTemplate;now?:()=>number;graceMs?:number;staleMs?:number;
 move?:(target:HTMLElement)=>void;
};

/** The book keeps positions. The existing feed renderers still own the cards and their authority. */
export function createGridView(o:Options){
 const {list}=o,now=o.now??Date.now,grace=o.graceMs??5000,stale=o.staleMs??120_000;
 const doc=list.ownerDocument;
 let on=false,book=createGridBook(o.template),shown=0,started=false,timer:ReturnType<typeof setTimeout>|undefined;
 let rowPlaces=new WeakMap<HTMLElement,Place>(),goneRows=new WeakSet<HTMLElement>();
 const byId=new Map<string,Place>(),pages=new Map<number,Set<Place>>(),attached=new Set<HTMLElement>();
 let titles=new Map<number,string>(),originalLabel:string|null=null,changed:(()=>void)|undefined;
 const make=<T extends keyof HTMLElementTagNameMap>(tag:T,cls:string)=>{const e=doc.createElement(tag);e.className=cls;return e;};
 let navigation:ReturnType<typeof createNavigation>|undefined;
 function createNavigation(){
  const head=make('nav','grid-nav'),foot=make('nav','grid-nav');
  const earlier=make('button','secondary'),where=make('span','grid-where'),later=make('button','secondary');
  const playing=make('button','secondary');
  earlier.type=later.type=playing.type='button';earlier.textContent='Earlier page';where.setAttribute('role','status');where.tabIndex=-1;
  playing.textContent='Go to playing post';playing.hidden=true;
  head.setAttribute('aria-label','Pages of this feed');foot.setAttribute('aria-label','Newer pages');
  head.append(earlier,where,playing);foot.append(later);
  earlier.onclick=()=>turn(neighbour(-1),true);
  later.onclick=()=>turn(neighbour(1),true);
  playing.onclick=()=>turn(playingPage(),true);
  return {head,foot,earlier,where,later,playing};
 }
 const available=()=>[...pages.keys()].sort((a,b)=>a-b);
 function neighbour(direction:-1|1){
  const indices=available(),index=indices.indexOf(shown);
  return indices[index+direction];
 }
 const real=(row:HTMLElement)=>row.parentElement===list&&!row.hidden&&!row.hasAttribute('data-kept-replaced');
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(changes=>{
  for(const item of changes){
   const row=item.target as HTMLElement,p=rowPlaces.get(row);
   if(p&&real(row)&&!row.hasAttribute('data-grid-away'))measure(row,p);
  }
 }):undefined;
 function measure(row:HTMLElement,p:Place){
  const h=row.offsetHeight;
  if(h>p.height)p.height=h;
  keep(row,p);
 }
 function keep(row:HTMLElement,p:Place){
  const v=p.height?p.height+'px':'';
  if(row.style.minHeight!==v)row.style.minHeight=v;
 }
 function unbind(row:HTMLElement){
  observer?.unobserve(row);
  rowPlaces.get(row)?.rows.delete(row);rowPlaces.delete(row);attached.delete(row);
 }
 function clearStyle(row:HTMLElement){
  row.style.minHeight='';row.removeAttribute('data-grid-away');delete row.dataset.gridPage;
 }
 function attach(p:Place,row:HTMLElement){
  if(rowPlaces.get(row)===p)return;
  unbind(row);goneRows.delete(row);p.rows.add(row);attached.add(row);rowPlaces.set(row,p);
  row.dataset.gridPage=String(p.slot.page);keep(row,p);observer?.observe(row);
 }
 function allocate(type:string):Place{
  const slot=book.next(slotKind(type)),p:Place={slot,rows:new Set(),height:0,appeared:false};
  let group=pages.get(slot.page);
  if(!group){group=new Set();pages.set(slot.page,group);}
  group.add(p);return p;
 }
 function claim(id:string,type:string,rows:readonly HTMLElement[]){
  if(!on)return;
  let p=byId.get(id);
  const drawn=rows.map(r=>rowPlaces.get(r)).find(x=>x&&!x.id);
  if(drawn&&(!p||!p.appeared)){
   if(p)drop(p);
   p=drawn;
  }
  p??=allocate(type);p.id=id;byId.set(id,p);
  for(const row of rows)attach(p,row);
 }
 function drop(p:Place,retire=false){
  p.hold?.remove();
  if(p.id&&byId.get(p.id)===p)byId.delete(p.id);
  for(const row of [...p.rows]){
   unbind(row);
   if(retire){goneRows.add(row);row.toggleAttribute('data-grid-away',true);}
   else clearStyle(row);
  }
  const group=pages.get(p.slot.page);
  group?.delete(p);
  if(!group?.size)pages.delete(p.slot.page);
 }
 function release(id:string){
  const p=byId.get(id);if(p)drop(p,true);
 }
 /** Reconcile membership even for a post whose card or bytes have never arrived. */
 function setEntries(entries:readonly Entry[],live?:ReadonlyMap<string,HTMLElement>){
  if(!on)return;
  const ids=new Set(entries.map(e=>e.id));
  for(const [id] of byId)if(!ids.has(id))release(id);
  for(const e of entries){
   const row=live?.get(e.id);
   claim(e.id,e.kind,row?[row]:[]);
  }
  if(!started&&entries.length){
   const indices=available();
   const last=indices.at(-1)??0;
   const used=[...(pages.get(last)??[])].reduce((sum,p)=>sum+o.template.weight[p.slot.kind],0);
   shown=indices.length>1&&used*4<o.template.capacity?indices.at(-2)!:last;
   started=true;
  }
  normalisePage();
 }
 /** Preserve focus or a running player on engines without the state-preserving move API. */
 function orderRows(rows:HTMLElement[],descending=false){
  const rank=(row:HTMLElement)=>rowPlaces.get(row)?.slot.n??Number.MAX_SAFE_INTEGER;
  const sorted=rows.slice().sort((a,b)=>descending?rank(b)-rank(a):rank(a)-rank(b));
  const atomic=(list as HTMLElement&{moveBefore?:(node:Node,before:Node|null)=>void}).moveBefore;
  let after:HTMLElement|null=null;
  for(let i=sorted.length-1;i>=0;i--){
   const row=sorted[i];
   if(row.nextElementSibling!==after){
    if(atomic)atomic.call(list,row,after);
    else if(!row.contains(doc.activeElement)&&!row.querySelector('video[src],audio[src]'))list.insertBefore(row,after);
   }
   after=row;
  }
 }
 function detachStale(){
  for(const row of attached)if(row.parentElement!==list){
   const place=rowPlaces.get(row)!;
   unbind(row);
   if(!place.id&&!place.rows.size&&place.slot.page!==shown)drop(place);
  }
 }
 function sync(newestFirst?:readonly HTMLElement[]){
  if(!on)return;
  clearTimeout(timer);timer=undefined;
  detachStale();
  const source=newestFirst??Array.from(list.children) as HTMLElement[];
  const before=pages.get(shown);
  if(before)for(const p of before)if(![...p.rows].some(real))p.emptySince??=now();
  const groups:HTMLElement[][]=[];
  for(const row of source){
   if(!real(row)||goneRows.has(row)||row.hasAttribute('data-grid-hold'))continue;
   const part=row.dataset.moment==='part'||row.dataset.chatContinuation==='true';
   if(part&&groups.length)groups.at(-1)!.push(row);else groups.push([row]);
  }
  const chronological=groups.reverse().flat();
  for(let index=0;index<chronological.length;index++){
   const row=chronological[index];if(rowPlaces.has(row))continue;
   const kind=row.dataset.postFormat||row.dataset.entryType||'words';
   let left=-1,right=Infinity;
   for(let i=index-1;i>=0;i--){const p=rowPlaces.get(chronological[i]);if(p){left=p.slot.n;break;}}
   for(let i=index+1;i<chronological.length;i++){const p=rowPlaces.get(chronological[i]);if(p){right=p.slot.n;break;}}
   if(left>right)[left,right]=[right,left];
   const vacated=before&&[...before].find(p=>!p.id&&p.appeared&&p.emptySince!==undefined&&!p.rows.size&&
    p.slot.kind===slotKind(kind)&&p.slot.n>left&&p.slot.n<right);
   attach(vacated??allocate(kind),row);
  }
  if(pages.size)started=true;
  normalisePage();
  let curtain=Infinity,wake=Infinity;
  const at=pages.get(shown),current=[...(at??[])],timestamp=now();
  for(const row of attached){
   const p=rowPlaces.get(row)!;
   if(p.slot.page!==shown)row.toggleAttribute('data-grid-away',true);
  }
  for(const p of current){
   const present=[...p.rows].some(real);
   if(present){
    p.hold?.remove();p.hold=undefined;p.emptySince=undefined;
    continue;
   }
   p.emptySince??=timestamp;
   const left=(p.id?stale:grace)-(timestamp-p.emptySince);
   if(left<=0){
    // Keep the destination for a signed post whose bytes may arrive later.
    p.hold?.remove();p.hold=undefined;
    if(!p.id)drop(p);
    continue;
   }
   wake=Math.min(wake,left);
   if(!p.appeared){
    const wait=FILL_WAIT_MS-(timestamp-p.emptySince);
    if(wait>0){wake=Math.min(wake,wait);curtain=Math.min(curtain,p.slot.n);}
   }
   if(!p.hold){
    p.hold=make('li','grid-hold');p.hold.setAttribute('data-grid-hold','');p.hold.setAttribute('aria-hidden','true');
    rowPlaces.set(p.hold,p);list.append(p.hold);
   }
   p.height||=o.template.reserve[p.slot.kind];
   p.hold.dataset.gridKind=p.slot.kind;p.hold.toggleAttribute('data-grid-waiting',!p.appeared);
   p.hold.style.height=p.height+'px';
  }
  for(const p of current){
   const away=p.slot.n>curtain&&!p.appeared;
   p.hold?.toggleAttribute('data-grid-away',away);
   for(const row of p.rows){
    row.toggleAttribute('data-grid-away',away);
    if(!away&&real(row)){p.appeared=true;measure(row,p);}
   }
  }
  // Only cards of this page enter the reading and tab order. Existing active
  // rows stay connected while an async renderer, or a page turn, settles.
  const ordered=Array.from(list.children).filter(el=>rowPlaces.has(el as HTMLElement)) as HTMLElement[];
  orderRows(ordered);
  normalisePage();paint();
  if(wake<Infinity)timer=setTimeout(sync,wake+25);
 }
 function normalisePage(){
  if(pages.has(shown)||!pages.size)return;
  const indices=available();shown=indices.find(p=>p>shown)??indices.at(-1)!;
 }
 function paint(){
  if(!navigation)return;
  const {earlier,where,foot,later,playing}=navigation;
  const indices=available(),index=indices.indexOf(shown),next=indices[index+1];
  const numbered=indices.length>1?'Page '+(index+1)+' of '+indices.length:'';
  const label=[numbered,titles.get(shown)].filter(Boolean).join(' · ');
  if(where.textContent!==label)where.textContent=label;
  earlier.hidden=index<=0;foot.hidden=next===undefined;
  const fresh=indices.slice(index+1).reduce((sum,p)=>sum+(pages.get(p)?.size??0),0);
  const copy=index+1===indices.length-1&&fresh>0
   ?'Next page · '+fresh+' new '+(fresh===1?'post':'posts'):'Next page';
  if(later.textContent!==copy)later.textContent=copy;
  playing.hidden=playingPage()===undefined;
  list.dataset.gridPage=String(shown);
 }
 function playingPage(){
  for(const row of attached){
   const p=rowPlaces.get(row);
   if(!p||p.slot.page===shown||!real(row))continue;
   if([...row.querySelectorAll<HTMLMediaElement>('video,audio')].some(media=>!media.paused&&!media.ended))return p.slot.page;
  }
 }
 function turn(next:number|undefined,focus=false){
  if(next===undefined||next===shown)return;
  for(const p of pages.get(shown)??[]){p.hold?.remove();p.hold=undefined;}
  shown=next;
  changed?.();
  sync();
  if(focus&&navigation){
   navigation.where.focus({preventScroll:true});
   (o.move??(e=>e.scrollIntoView({block:'start'})))(navigation.head);
  }
 }
 function reveal(p:Place|undefined){
  if(!on||!p)return;
  // An explicit destination outranks the brief wait on its previous post.
  p.appeared=true;
  if(p.slot.page!==shown)turn(p.slot.page);
  else sync([]);
 }
 const loosen=(event:Event)=>{
  const row=(event.target as HTMLElement|null)?.closest<HTMLElement>('#room-timeline > li');
  const p=row&&rowPlaces.get(row);
  if(p){p.height=0;p.rows.forEach(e=>e.style.minHeight='');}
 };
 const relax=()=>{for(const p of pages.get(shown)??[]){p.height=0;p.rows.forEach(e=>e.style.minHeight='');}sync();};
 function reset(){
  if(!on)return;
  clearTimeout(timer);timer=undefined;
  for(const row of Array.from(list.children) as HTMLElement[])clearStyle(row);
  for(const group of pages.values())for(const p of group)p.hold?.remove();
  observer?.disconnect();attached.clear();pages.clear();byId.clear();titles.clear();
  rowPlaces=new WeakMap();goneRows=new WeakSet();book=createGridBook(o.template);shown=0;started=false;
  if(on)paint();
 }
 return {
  claim,release,setEntries,sync,reset,
  enabled:()=>on,
  autoPictures:()=>!on||o.template.pictures==='auto',
  onPageChange(next?:()=>void){changed=next;},
  titles(next:Map<number,string>){for(const [index,text] of next)titles.set(index,text);},
  reveal(id:string){reveal(byId.get(id));},
  revealElement(row:HTMLElement){
   if(!on)return;
   const card=row.closest<HTMLElement>('#room-timeline > li');
   if(card)reveal(rowPlaces.get(card));
  },
  latest(){
   if(!navigation)return;
   const last=available().at(-1);
   if(last!==shown)turn(last,true);
   else (o.move??(e=>e.scrollIntoView({block:'end'})))(navigation.head);
  },
  where(id:string){const p=byId.get(id);return p?{page:p.slot.page,order:p.slot.n}:undefined;},
  shownIds:()=>[...(pages.get(shown)??[])].flatMap(p=>p.id?[p.id]:[]),
  state:()=>({on,template:o.template.name,pages:Math.max(1,pages.size),shown,places:book.size(),held:list.querySelectorAll('.grid-hold').length}),
  enable(){
   if(on)return;
   navigation=createNavigation();
   on=true;list.dataset.grid=o.template.name;doc.body.classList.add('grid-feed');
   originalLabel=list.getAttribute('aria-label');list.setAttribute('aria-label','Room feed in pages');
   list.before(navigation.head);list.after(navigation.foot);
   list.addEventListener('click',loosen,true);doc.defaultView?.addEventListener('resize',relax);
   for(const event of ['play','pause','ended'])list.addEventListener(event,paint,true);
  },
  disable(){
   if(!navigation)return;
   orderRows(Array.from(list.children).filter(e=>rowPlaces.has(e as HTMLElement)) as HTMLElement[],true);
   reset();on=false;doc.body.classList.remove('grid-feed');
   navigation.head.remove();navigation.foot.remove();navigation=undefined;
   delete list.dataset.grid;delete list.dataset.gridPage;
   if(originalLabel===null)list.removeAttribute('aria-label');else list.setAttribute('aria-label',originalLabel);
   list.removeEventListener('click',loosen,true);doc.defaultView?.removeEventListener('resize',relax);
   for(const event of ['play','pause','ended'])list.removeEventListener(event,paint,true);
  },
 };
}
export type GridView=ReturnType<typeof createGridView>;
