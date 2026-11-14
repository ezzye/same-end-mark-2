// Instrumentation installed before navigation; data is observational only.
import assert from 'node:assert/strict';
export async function instrumentDirectViewer(page, options={}){
 await page.addInitScript(({captureBlobs})=>{
  if(captureBlobs){const refs=new Map(),create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);window.__directBlobRefs=refs;URL.createObjectURL=value=>{const url=create(value);if(value instanceof Blob){refs.set(url,value);while(refs.size>32)refs.delete(refs.keys().next().value)}return url};URL.revokeObjectURL=url=>{refs.delete(url);return revoke(url)}}
  const state=window.__directProbe={plays:0,resumes:0,audioStarts:0,runningContexts:0,captures:0,welcome:null,feedBeforeWelcome:false,trustedPlay:0};
  const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(...args){state.plays++;return Reflect.apply(play,this,args)};
  for(const ctor of [window.AudioContext,window.webkitAudioContext])if(ctor&&!ctor.prototype.__directWrapped){const resume=ctor.prototype.resume;ctor.prototype.resume=function(...args){state.resumes++;return Reflect.apply(resume,this,args)};ctor.prototype.__directWrapped=true}
  for(const name of ['AudioContext','webkitAudioContext']){const C=window[name];if(!C)continue;window[name]=new Proxy(C,{construct(target,args,newTarget){const ctx=Reflect.construct(target,args,newTarget);let counted=false;const check=()=>{if(!counted&&ctx.state==='running'){counted=true;state.runningContexts++}};ctx.addEventListener('statechange',check);check();return ctx}})}
  if(window.AudioScheduledSourceNode){const start=AudioScheduledSourceNode.prototype.start;AudioScheduledSourceNode.prototype.start=function(...args){state.audioStarts++;return Reflect.apply(start,this,args)}}
  const media=navigator.mediaDevices;if(media?.getDisplayMedia){const capture=media.getDisplayMedia.bind(media);media.getDisplayMedia=(...args)=>{state.captures++;return capture(...args)}}
  const Native=window.WebSocket;window.WebSocket=new Proxy(Native,{construct(t,a,n){const socket=Reflect.construct(t,a,n);socket.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.type==='welcome')state.welcome={role:m.role,selfId:m.selfId}}catch{}});return socket}});
  document.addEventListener('click',e=>{if(e.isTrusted&&e.target.closest?.('[data-action="play"]'))state.trustedPlay++},true);
  const check=()=>{if(!state.welcome&&document.querySelector('#room-timeline li'))state.feedBeforeWelcome=true};
  new MutationObserver(check).observe(document,{subtree:true,childList:true});document.addEventListener('DOMContentLoaded',check);
 },options);
}
export async function assertPausedViewer(page){const s=await page.evaluate(()=>window.__directProbe);assert.equal(s.plays,0,'no media play before explicit intent');assert.equal(s.resumes,0,'no audio resume before explicit intent');assert.equal(s.audioStarts,0,'no scheduled audio before explicit intent');assert.equal(s.captures,0,'viewer did not request capture');assert.equal(s.feedBeforeWelcome,false,'no private feed before welcome');return s}
// Check the outbound contract without leaking its capability into output.
export function inspectSharedLink(link){const u=new URL(link),p=new URLSearchParams(u.hash.slice(1));assert.equal(u.search,'');assert.match(p.get('share')||'',/^[A-Za-z0-9_-]{43}$/);return {hasPostReference:[...p.keys()].some(k=>!['room','share'].includes(k))}}
