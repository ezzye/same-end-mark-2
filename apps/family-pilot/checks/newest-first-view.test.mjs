import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/timeline-view.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createTimelineView}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));

// Layout arithmetic is deterministic fixture geometry, not native browser output.
function fixture({nested=false,wrapReserve=false}={}){
 let y=0,reflow=0,selected,reader,scrollCalls=0;const events=new Map(),all=[];
 const view={innerWidth:1000,innerHeight:700,get scrollY(){return y},scrollBy(options,delta){y+=typeof options==='object'?(options.top??0):(delta??0);scrollCalls++},getComputedStyle(node){return {overflowY:node===timeline&&nested?'auto':'visible',display:node.hidden?'none':'block',visibility:'visible',opacity:'1',position:'static'}},addEventListener(k,fn){const list=events.get(k)||[];list.push(fn);events.set(k,list)}};
 const doc={defaultView:view,activeElement:null,fullscreenElement:null,createElement:t=>new Element(t),getElementById:id=>all.find(n=>n.id===id)||null,querySelector:q=>q==='#room-feed .composer'?composer:null,elementFromPoint:()=>reader||null};
 class Element{
  constructor(tag='div'){this.tag=tag;this.children=[];this.parentElement=null;this.dataset={};this.attributes={};this.textContent='';this.hidden=false;this.scrollTop=0;this.clientHeight=400;this.listeners=new Map();this.ownerDocument=doc;this.moves=0;this.style={setProperty(){},removeProperty(){}};const classes=new Set();this.classList={add:(...v)=>v.forEach(c=>classes.add(c)),remove:(...v)=>v.forEach(c=>classes.delete(c)),contains:c=>classes.has(c),toggle:(c,on)=>{if(on)classes.add(c);else classes.delete(c)}};all.push(this)}
  append(...nodes){for(const node of nodes){if(node.parentElement)node.moves++;node.remove();node.parentElement=this;this.children.push(node)}}
  insertBefore(node,next){if(node.parentElement)node.moves++;node.remove();const at=this.children.indexOf(next);node.parentElement=this;this.children.splice(at<0?this.children.length:at,0,node)}
  remove(){if(this.parentElement){const p=this.parentElement;this.parentElement=null;p.children.splice(p.children.indexOf(this),1)}}
  get firstElementChild(){return this.children[0]}get lastElementChild(){return this.children.at(-1)}get scrollHeight(){return this===timeline?this.children.length*180:400}
  get isConnected(){return this===body||!!this.parentElement?.isConnected}
  contains(n){return this===n||this.children.some(c=>c.contains(n))}
  closest(selector){if(selector==='#session-panel')return panel;if(selector==='#room-feed')return feed;return null}
  matches(selector){return selector==='input, textarea, select'&&this.tag==='input'}
  addEventListener(k,fn){const list=this.listeners.get(k)||[];list.push(fn);this.listeners.set(k,list)}
  setAttribute(k,v){this.attributes[k]=v}getAttribute(k){return this.attributes[k]??null}removeAttribute(k){delete this.attributes[k]}
  focus(){doc.activeElement=this}scrollIntoView({block}){assert.equal(block,'start');const row=this.getBoundingClientRect();if(nested)timeline.scrollTop+=row.top-120;else y+=row.top}
  getBoundingClientRect(){let top=0,height=0;if(this===timeline){top=120+reflow-y;height=nested?400:this.scrollHeight}else if(this.parentElement===timeline){top=120+reflow+timeline.children.indexOf(this)*180-(nested?timeline.scrollTop:y);height=180}else if(this===composer||this===input){top=120+reflow+timeline.scrollHeight-y+(wrapReserve&&latest.textContent.includes('new')?30:0);height=this===input?35:70}else if(this===latest){top=600;height=44}else if(selected===this){let row=this;while(row.parentElement&&row.parentElement!==timeline)row=row.parentElement;top=row.getBoundingClientRect().top+25;height=120}return {top,bottom:top+height,left:0,right:600,width:600,height}}
 }
 const body=new Element(),panel=new Element(),feed=new Element(),timeline=new Element('ol'),composer=new Element(),input=new Element('input'),latest=new Element('button'),announcement=new Element();doc.body=body;doc.documentElement=body;panel.id='session-panel';feed.id='room-feed';timeline.id='room-timeline';if(nested)timeline.clientHeight=100;composer.className='composer';latest.id='timeline-latest';body.append(panel);panel.append(feed);feed.append(timeline,latest,composer,announcement);composer.append(input);
 globalThis.document=doc;
 const api=createTimelineView(timeline,announcement,latest,()=>({local:true,available:1,busy:false}),()=>{});
 const emit=(type,event={})=>{for(const listener of events.get(type)||[])listener({target:timeline,...event})};
 return {api,doc,panel,timeline,input,latest,Element,emit,get y(){return y},set y(v){y=v},set reflow(v){reflow=v},get calls(){return scrollCalls},set reader(v){reader=v},set player(v){selected=v}};
}
const message=id=>({key:'text:'+id,type:'text',value:{id,name:'Fan',text:'Message '+id,role:'viewer',own:false,recipients:[],queued:[],accepted:[]}});
const clip={key:'clip:one',type:'clip',value:{clipId:'one',caption:'Shared clip',durationMs:10000,totalBytes:1024,issuedAtMs:1000}};

test('prepends never detach selected video or change its source/time/pause/mute, including visual pause',()=>{
 for(const nested of [false,true])for(const paused of [false,true]){
  const f=fixture({nested});f.api.render([clip]);const row=f.timeline.firstElementChild,target=f.api.mediaTarget({clipId:'one'}),playback=new f.Element(),video=new f.Element('video');playback.append(video);target.append(playback);video.id='clip-player';video.setAttribute('src','blob:existing');video.currentSrc='blob:existing';video.currentTime=3;video.paused=paused;video.muted=true;f.player=video;if(!paused)f.panel.classList.add('media-following');
  if(!nested)f.y=120;const top=video.getBoundingClientRect().top,moves=video.moves,rowMoves=row.moves;const newest=message('new');f.api.render([clip,newest]);
  assert.equal(f.timeline.firstElementChild.dataset.entryType,'text');assert.equal(video.getBoundingClientRect().top,top);assert.equal(f.api.mediaTarget({clipId:'one'}),target);assert.equal(video.parentElement,playback);assert.equal(playback.parentElement,target);assert.equal(video.moves,moves);assert.equal(row.moves,rowMoves);assert.deepEqual([video.currentSrc,video.currentTime,video.paused,video.muted],['blob:existing',3,paused,true]);assert.equal(f.latest.textContent,'1 new · Back to latest');
 }
});

test('reading and typing preserve their actual anchor and draft through repeated prepends',()=>{
 const f=fixture();const initial=[message(1),message(2),message(3)];f.api.render(initial);f.y=120;const reading=f.timeline.children[1];f.reader=reading;f.emit('wheel');const top=reading.getBoundingClientRect().top;f.api.render([...initial,message(4)]);assert.equal(reading.getBoundingClientRect().top,top);assert.equal(f.latest.textContent,'1 new · Back to latest');
 // Focus/input means the composer, rather than the old reading anchor, owns layout.
 f.y=120+f.timeline.scrollHeight-400;f.doc.activeElement=f.input;f.input.value='An unfinished message';f.input.selectionStart=4;f.input.selectionEnd=7;f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});const inputTop=f.input.getBoundingClientRect().top;
 f.api.render([...initial,message(4),message(5)]);assert.equal(f.input.getBoundingClientRect().top,inputTop);assert.equal(f.doc.activeElement,f.input);assert.deepEqual([f.input.value,f.input.selectionStart,f.input.selectionEnd],['An unfinished message',4,7]);
});

test('idle following stays at the top and explicit Latest reveals first without mutating media intent',()=>{
 const f=fixture();const a=message('a'),b=message('b');f.api.render([a]);f.api.render([a,b]);assert.equal(f.y,0);assert.equal(f.timeline.firstElementChild.children[1].children[1].textContent,b.value.text);f.emit('wheel');f.y=250;f.api.render([a,b,message('c')]);for(const listener of f.latest.listeners.get('click'))listener();assert.equal(f.timeline.firstElementChild.getBoundingClientRect().top,0);assert.equal(f.latest.textContent,'Back to latest');
});

test('fullscreen prevents automatic layout compensation',()=>{
 const f=fixture();f.api.render([clip]);const target=f.api.mediaTarget({clipId:'one'}),wrapper=new f.Element(),video=new f.Element('video');wrapper.append(video);target.append(wrapper);video.id='clip-player';video.currentSrc='blob:existing';f.player=video;f.doc.fullscreenElement=wrapper;const calls=f.calls;f.api.render([clip,message('new')]);assert.equal(f.calls,calls);assert.equal(f.doc.fullscreenElement,wrapper);assert.equal(video.parentElement,wrapper);
});

test('resumed sound anchors its visible controls despite a hidden audio element and prior reading intent',()=>{
 const f=fixture();const sound={key:'audio:one',type:'audio',value:{clipId:'one',durationMs:10000,issuedAtMs:1000,audioDescriptor:{lengthBytes:1000}}};
 const api=createTimelineView(f.timeline,new f.Element(),new f.Element('button'),()=>({local:true,available:1,busy:false}),()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({local:true,available:1,busy:false}),playAudio(){}});
 api.render([clip,sound]);const target=api.audioMediaTarget('one'),wrapper=new f.Element(),audio=new f.Element('audio');wrapper.id='audio-playback';audio.id='clip-audio-player';audio.hidden=true;audio.currentSrc='blob:sound';audio.currentTime=2;audio.paused=false;wrapper.append(audio);target.append(wrapper);f.player=wrapper;
 f.emit('wheel');f.panel.classList.add('media-following');const top=wrapper.getBoundingClientRect().top;api.render([clip,sound,message('new')]);assert.equal(wrapper.getBoundingClientRect().top,top);assert.equal(api.audioMediaTarget('one'),target);assert.equal(audio.parentElement,wrapper);assert.equal(audio.currentTime,2);assert.equal(audio.paused,false);
});

test('jumping beyond pending arrivals clears items no longer above the reading position',()=>{
 const f=fixture(),initial=[message(1),message(2),message(3)];f.api.render(initial);f.y=120;f.reader=f.timeline.children[1];f.emit('wheel');f.api.render([...initial,message(4)]);assert.equal(f.latest.dataset.count,'1');f.y=0;f.emit('scroll');assert.equal(f.latest.dataset.count,'');assert.equal(f.latest.textContent,'Back to latest');
});


test('a delivery hold preserves the visible earlier-audio controls while its media stays hidden',()=>{
 const f=fixture(),sound={key:'audio:one',type:'audio',value:{clipId:'one',durationMs:10000,issuedAtMs:1000,audioDescriptor:{lengthBytes:1000}}};
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({local:true,available:1,busy:false}),playAudio(){}});
 api.render([clip,sound]);const wrapper=new f.Element(),audio=new f.Element('audio');wrapper.id='audio-playback';audio.id='clip-audio-player';audio.hidden=true;audio.currentSrc='blob:sound';audio.paused=false;wrapper.append(audio);api.audioMediaTarget('one').append(wrapper);f.player=wrapper;f.panel.classList.add('media-following');const top=wrapper.getBoundingClientRect().top;let hidden=true;const note={get hidden(){return hidden},set hidden(v){hidden=v;f.reflow=v?0:60}};
 api.setDeliveryHold(note,true);assert.equal(wrapper.getBoundingClientRect().top,top);api.setDeliveryHold(note,false);assert.equal(wrapper.getBoundingClientRect().top,top);assert.equal(audio.hidden,true);assert.equal(audio.currentSrc,'blob:sound');
});

test('owned layout revealing an unseen arrival prunes the counter without inventing reader intent',()=>{
 const f=fixture(),initial=[message(1),message(2),message(3)];f.api.render(initial);f.y=120;f.reader=f.timeline.children[1];f.emit('wheel');f.api.render([...initial,message(4)]);assert.equal(f.latest.dataset.count,'1');f.panel.classList.add('media-following');f.api.layoutMedia(()=>{f.y=0});f.api.refreshLatest();assert.equal(f.latest.dataset.count,'');assert.equal(f.latest.textContent,'Back to latest');
});

test('wrapping the latest reservation cannot shift a focused composer after prepend compensation',()=>{
 const f=fixture({wrapReserve:true}),initial=[message(1),message(2),message(3),message(4)];f.api.render(initial);f.y=120+f.timeline.scrollHeight-400;f.doc.activeElement=f.input;f.input.value='draft';f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});const before=f.input.getBoundingClientRect().top;
 f.api.render([...initial,message(5)]);assert.equal(f.latest.dataset.count,'1');assert.equal(f.input.getBoundingClientRect().top,before);assert.equal(f.doc.activeElement,f.input);assert.equal(f.input.value,'draft');
});
