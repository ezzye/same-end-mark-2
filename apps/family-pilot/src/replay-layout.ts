// When the room switches between side-by-side and stacked chat, a playing
// post can move by a whole screen. Keep it in view only if it was visible
// immediately before that switch. Do not follow someone scrolling away.
export function keepReplayInView(move:(video:HTMLVideoElement)=>void){
 if(typeof matchMedia!=='function'||typeof IntersectionObserver!=='function')return;
 const layout=matchMedia('(min-width:920px)');
 let playing:HTMLVideoElement|undefined,visible=false;
 const observer=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.target===playing)visible=entry.intersectionRatio>=.5;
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
 layout.addEventListener('change',()=>{
  if(!playing||!playing.isConnected||!visible||playing.paused||document.hidden||document.fullscreenElement||
    document.body.classList.contains('chat-full')||document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return;
  const panel=document.getElementById('room-live-player');
  if(!panel||panel.hidden)return;
  const r=playing.getBoundingClientRect();
  if(r.height>0&&r.height+160<innerHeight&&(r.top<panel.getBoundingClientRect().bottom||r.bottom>innerHeight-70))move(playing);
 });
}
