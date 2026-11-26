// Runs inside each test page before the app. It watches the room feed the way a
// reader does: a sentence that was on screen, went away and came back is a flash.
(()=>{
  if(window.__feedGrid)try{localStorage.setItem('same-end-steady-pages','on')}catch{}
  const start=performance.now(),seen=new Map(),heights=[],mediaGaps=[];const place=new Map(),moved=[],shiftLog=[];let moves=0,swaps=0,shift=0,shifts=0,feedShift=0;
  try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput){shift+=e.value;shifts++;if((e.sources||[]).some(x=>{const n=x.node&&(x.node.nodeType===1?x.node:x.node.parentElement);return n&&n.closest&&n.closest('#room-timeline > li:not(.grid-hold)')}))feedShift+=e.value;if(shiftLog.length<40)shiftLog.push([Math.round(e.startTime),Math.round(e.value*1000)/1000,(e.sources||[]).slice(0,3).map(x=>{const n=x.node&&x.node.nodeType===1?x.node:x.node&&x.node.parentElement;return n?(n.id?'#'+n.id:n.tagName.toLowerCase()+'.'+String(n.className).slice(0,24))+' '+Math.round(x.previousRect.top)+'>'+Math.round(x.currentRect.top):'?'}).join(', ')])}}).observe({type:'layout-shift',buffered:true})}catch{}
  let lastHeight=0,frames=0,longFrames=0,lastFrame=start;
  const visible=e=>{for(let x=e;x&&x.id!=='room-timeline';x=x.parentElement)if(x.hidden||x.hasAttribute('data-kept-replaced'))return false;const r=e.getBoundingClientRect();return r.height>1&&r.width>1};
  // Only the words of a post count: buttons, status lines and clocks change by design.
  // Words are followed sentence by sentence wherever they sit, so a passage that is
  // regrouped, extended or handed from a live row to its saved copy is not a flash.
  const WORDS='.card-body,.kept-text,.card-headline,p,figcaption';
  const CHROME='button,summary,details:not([open]),[role="status"],.stream-time,small,time,.kept-byline,.kept-session,.kept-media-status,.kept-waiting';
  const sentences=text=>text.replace(/\s+/g,' ').split(/(?<=[.!?])\s+/).map(x=>x.trim()).filter(x=>x.length>=20).map(x=>x.slice(0,90));
  const mediaKey=(row,e)=>e.tagName+' in '+(row.dataset.savedPost||row.dataset.entryType||'row')+' '+(e.alt||'').slice(0,50);
  function onScreen(list){
    const present=new Set();
    for(const row of list.children){
      if(!visible(row))continue;
      for(const e of row.querySelectorAll(WORDS)){if(e.closest(CHROME)||e.querySelector(WORDS)||!visible(e))continue;const top=Math.round(e.getBoundingClientRect().top-list.getBoundingClientRect().top),page=list.dataset.gridPage||'';for(const k of sentences(e.textContent||'')){if(present.has(k))continue;present.add(k);const was=place.get(k);if(was&&was.page===page){if(Math.abs(was.top-top)>4){moves++;if(moved.length<60)moved.push([Math.round(performance.now()-start),k.slice(0,34),was.top,top])}if(was.row!==row)swaps++}place.set(k,{top,row,page})}}
      for(const e of row.querySelectorAll('img,video')){if((e.currentSrc||e.getAttribute('src'))&&visible(e))present.add(mediaKey(row,e))}
    }
    return present;
  }
  function sample(){
    const list=document.getElementById('room-timeline');if(!list)return;
    const now=Math.round(performance.now()-start),present=onScreen(list);
    for(const k of present){let s=seen.get(k);if(!s){s={on:false,log:[]};seen.set(k,s)}if(!s.on){s.on=true;s.log.push([now,1])}}
    for(const [k,s] of seen)if(s.on&&!present.has(k)){s.on=false;s.log.push([now,0]);if(mediaGaps.length<100&&/^(IMG|VIDEO) in /.test(k)){
      const nodes=[...list.querySelectorAll('img,video')].flatMap(e=>{
        const row=e.closest('li');if(!row||mediaKey(row,e)!==k)return [];
        return [{rowHidden:row.hidden,replaced:row.hasAttribute('data-kept-replaced'),hidden:e.hidden,hasSource:!!e.getAttribute('src'),
          figureHidden:e.closest('figure')?.hidden,decoded:e.complete&&e.naturalWidth>0,visible:visible(e)}];
      });
      mediaGaps.push({k,at:now,nodes});
    }}
    const h=Math.round(list.getBoundingClientRect().height);if(h!==lastHeight){if(heights.length<5000)heights.push([now,h]);lastHeight=h}
  }
  // A short record of rows entering, leaving and being hidden, kept to explain a flash.
  let heldSeen=0;const trace=[],name=n=>n.nodeType!==1?'':(n.dataset?.savedPost?'saved ':'live ')+(n.dataset?.savedPost||n.dataset?.entryType||n.className||n.tagName).slice(0,40)+' "'+(n.textContent||'').trim().replace(/\s+/g,' ').slice(0,50)+'"';
  const watchRows=()=>{const list=document.getElementById('room-timeline');if(!list)return;for(const id of ['kept-page-controls','connection-state','chat-status','status']){const e=document.getElementById(id);if(e)new MutationObserver(()=>{if(trace.length<1500)trace.push(Math.round(performance.now()-start)+' # '+id+': '+(e.textContent||'').trim().replace(/\s+/g,' ').slice(-90))}).observe(e,{subtree:true,childList:true,characterData:true})}new MutationObserver(ms=>{const t=Math.round(performance.now()-start);for(const m of ms){if(trace.length>=1500)return;if(m.type==='childList'&&m.target===list){for(const n of m.removedNodes)trace.push(t+' - '+name(n));for(const n of m.addedNodes)trace.push(t+' + '+name(n))}else if(m.type==='attributes'&&m.target.parentElement===list){if(m.attributeName==='data-held-row')heldSeen++;trace.push(t+' '+m.attributeName+'='+m.target.getAttribute(m.attributeName)+' '+name(m.target))}}}).observe(list,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','data-kept-replaced','data-held-row']})};
  const loop=t=>{frames++;if(t-lastFrame>120)longFrames++;lastFrame=t;sample();requestAnimationFrame(loop)};
  window.__startSteadyWatch=()=>{seen.clear();place.clear();moved.length=0;mediaGaps.length=0;moves=0;swaps=0;frames=0;};
  // Sample what can actually reach a paint. The row observer keeps the raw
  // in-task mutations for diagnosis, including a remove/insert in one layout.
  const boot=()=>{watchRows();requestAnimationFrame(loop)};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
  // Lets the check cut this page's coordinator connection, as a phone changing network would.
  const sockets=new Set(),NativeSocket=window.WebSocket;
  window.WebSocket=new Proxy(NativeSocket,{construct(target,args,newTarget){const ws=Reflect.construct(target,args,newTarget);sockets.add(ws);ws.addEventListener('close',()=>sockets.delete(ws));return ws}});
  window.__feedDropConnection=()=>{let n=0;for(const ws of sockets)if(ws.readyState===1){ws.close();n++}trace.push(Math.round(performance.now()-start)+' # check cut '+n+' coordinator connection(s)');return n};
  // Stand-in for a slow link: this page's peer messages leave at a fixed rate after a delay.
  const link=window.__feedLink;
  if(link&&(link.kbps||link.latencyMs)){
    const send=RTCDataChannel.prototype.send,queues=new WeakMap();
    RTCDataChannel.prototype.send=function(data){
      const size=typeof data==='string'?data.length:data.byteLength??data.size??0;let q=queues.get(this);if(!q){q={free:0};queues.set(this,q)}
      const now=performance.now(),begin=Math.max(now+(link.latencyMs||0),q.free);q.free=begin+(link.kbps?size*8/link.kbps:0);
      setTimeout(()=>{try{if(this.readyState==='open')Reflect.apply(send,this,[data])}catch{}},begin-now);
    };
  }
  window.__feedSteady=()=>{
    const flashes=[];
    for(const [k,s] of seen)for(let i=1;i<s.log.length-1;i++)if(s.log[i][1]===0&&s.log[i+1][1]===1)flashes.push({words:k,goneAtMs:s.log[i][0],goneForMs:s.log[i+1][0]-s.log[i][0]});
    let shrinks=0;for(let i=1;i<heights.length;i++)if(heights[i][1]<heights[i-1][1]-40)shrinks++;
    return {sentences:seen.size,flashes,moved,shiftLog,grid:document.getElementById('room-timeline')?.dataset.grid||null,gridPage:document.getElementById('room-timeline')?.dataset.gridPage||null,holds:document.querySelectorAll('#room-timeline>.grid-hold').length,moves,swaps,layoutShift:Math.round(shift*1000)/1000,feedShift:Math.round(feedShift*1000)/1000,layoutShifts:shifts,mediaGaps,heldRowsSeen:heldSeen,heldRowsLeft:document.querySelectorAll('#room-timeline > [data-held-row]').length,trace:trace.slice(-220),feedHeightChanges:heights.length,feedShrinks:shrinks,frames,longFrames,
      posts:document.querySelectorAll('#room-timeline > li:not([hidden]):not([data-kept-replaced])').length};
  };
})();
