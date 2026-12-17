// A saved video can be much taller than the Play button it replaces.
// Another large shift is the switch between side-by-side and stacked chat.
// Do not follow someone scrolling away.
export function keepReplayInView(move:(video:HTMLVideoElement)=>void){
 if(typeof matchMedia!=='function'||typeof IntersectionObserver!=='function')return;
 const layout=matchMedia('(min-width:920px)');
 let playing:HTMLVideoElement|undefined,visible=false;
 let requested:{id:string;until:number}|undefined;
 const key=(element:Element)=>{
  const row=element.closest<HTMLElement>('li[data-saved-post],li[data-clip-id]')?.dataset;
  return row?.savedPost??(row?.clipId?'clip:'+row.clipId:undefined);
 };
 // The feed row can turn into the signed saved row during the request.
 // Bind to the post, not the old button, and yield to intervening input.
 for(const type of ['wheel','touchmove','pointerdown','keydown']){
  document.addEventListener(type,()=>{requested=undefined},{capture:true,passive:true});
 }
 document.addEventListener('click',event=>{
  const button=(event.target as Element|null)?.closest?.('#room-timeline button:is([data-action="play"],[data-action="get"],[data-saved-play])');
  const id=button&&key(button);
  requested=id?{id,until:performance.now()+30000}:undefined;
 },true);
 const observer=new IntersectionObserver(entries=>{
  for(const entry of entries)if(playing&&entry.target===playing){
   visible=entry.intersectionRatio>=.5;
   if(requested&&requested.id===key(playing)){
    const fresh=performance.now()<requested.until;
    requested=undefined;
    if(fresh)reveal();
   }
  }
 },{threshold:.5});
 const stop=()=>{observer.disconnect();playing=undefined;visible=false};
 document.addEventListener('playing',event=>{
  const video=event.target;
  if(!(video instanceof HTMLVideoElement)||!video.matches('#room-timeline .kept-story video,#room-timeline #clip-player')||video===playing)return;
  stop();playing=video;observer.observe(video);
 },true);
 for(const type of ['pause','ended','emptied','error'])document.addEventListener(type,event=>{
  if(event.target===playing)stop();
 },true);
 function reveal(){
  if(!playing||!playing.isConnected||!visible||playing.paused||document.hidden||document.fullscreenElement||
    document.body.classList.contains('chat-full')||document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return;
  const panel=document.getElementById('room-live-player');
  if(!panel||panel.hidden)return;
  const r=playing.getBoundingClientRect();
  if(r.height>0&&r.height+160<innerHeight&&(r.top<panel.getBoundingClientRect().bottom||r.bottom>innerHeight-70))move(playing);
 }
 layout.addEventListener('change',reveal);
}
