import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/timeline-view.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {createTimelineView,configureRoomControls}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));

// Layout arithmetic is deterministic fixture geometry, not native browser output.
function fixture({nested=false,wrapReserve=false,persistentComposer,correctTranscript,clipState}={}){
 let y=0,reflow=0,selected,reader,scrollCalls=0,actions=0;const events=new Map(),all=[];
 const view={innerWidth:persistentComposer==='top'?390:1000,innerHeight:700,get scrollY(){return y},scrollTo({top}){y=top;scrollCalls++},scrollBy(options,delta){y+=typeof options==='object'?(options.top??0):(delta??0);scrollCalls++},getComputedStyle(node){return {overflowY:node===timeline&&nested?'auto':'visible',display:node.hidden?'none':'block',visibility:'visible',opacity:'1',position:node===composer&&persistentComposer?'sticky':'static',top:persistentComposer==='side'?'40px':'0px'}},addEventListener(k,fn){const list=events.get(k)||[];list.push(fn);events.set(k,list)}};
 const doc={defaultView:view,activeElement:null,fullscreenElement:null,createElement:t=>new Element(t),getElementById:id=>all.find(n=>n.id===id)||null,querySelector:q=>q==='#room-feed .composer'?composer:null,querySelectorAll:q=>q==='[data-fragment-key]'?all.filter(n=>n.dataset.fragmentKey!==undefined&&n.isConnected):[],elementFromPoint:()=>reader||null};
 class Element{
  constructor(tag='div'){this.tag=tag;this.children=[];this.parentElement=null;this.dataset={};this.attributes={};this.textContent='';this.hidden=false;this.scrollTop=0;this.clientHeight=400;this.listeners=new Map();this.ownerDocument=doc;this.moves=0;this.style={setProperty(){},removeProperty(){}};const classes=new Set();this.classList={add:(...v)=>v.forEach(c=>classes.add(c)),remove:(...v)=>v.forEach(c=>classes.delete(c)),contains:c=>classes.has(c),toggle:(c,on)=>{if(on)classes.add(c);else classes.delete(c)}};all.push(this)}
  append(...nodes){for(const node of nodes){if(node.parentElement)node.moves++;node.remove();node.parentElement=this;this.children.push(node)}}
  replaceChildren(...nodes){for(const node of [...this.children])node.remove();this.append(...nodes)}
  insertBefore(node,next){if(node.parentElement)node.moves++;node.remove();const at=this.children.indexOf(next);node.parentElement=this;this.children.splice(at<0?this.children.length:at,0,node)}
  remove(){if(this.parentElement){const p=this.parentElement;this.parentElement=null;p.children.splice(p.children.indexOf(this),1)}}
  get nextElementSibling(){if(!this.parentElement)return null;return this.parentElement.children[this.parentElement.children.indexOf(this)+1]??null}
  get firstElementChild(){return this.children[0]}get lastElementChild(){return this.children.at(-1)}get scrollHeight(){return this===timeline?this.children.length*180:400}
  get isConnected(){return this===body||!!this.parentElement?.isConnected}
  contains(n){return this===n||this.children.some(c=>c.contains(n))}
  closest(selector){if(selector==='[hidden]'){let node=this;while(node){if(node.hidden)return node;node=node.parentElement}return null}if(selector==='#session-panel')return panel;if(selector==='#room-feed')return feed;return null}
  matches(selector){return selector==='input, textarea, select'&&this.tag==='input'}
  addEventListener(k,fn){const list=this.listeners.get(k)||[];list.push(fn);this.listeners.set(k,list)}
  setAttribute(k,v){this.attributes[k]=v}getAttribute(k){return this.attributes[k]??null}removeAttribute(k){delete this.attributes[k]}
  focus(){doc.activeElement=this}scrollIntoView({block}){assert.equal(block,'start');const row=this.getBoundingClientRect();if(nested)timeline.scrollTop+=row.top-120;else y+=row.top}
  getBoundingClientRect(){let top=0,height=0,left=persistentComposer==='side'?260:0,right=persistentComposer==='top'?390:600;if(this===timeline){top=120+reflow-y;height=nested?400:this.scrollHeight}else if(this.parentElement===timeline){top=120+reflow+timeline.children.indexOf(this)*180-(nested?timeline.scrollTop:y);height=180}else if(this===composer||this===input){if(persistentComposer){top=(persistentComposer==='side'?40:0)+(this===input?20:0);height=this===input?35:100;left=this===input?20:0;right=persistentComposer==='side'?220:390}else{top=120+reflow+timeline.scrollHeight-y+(wrapReserve&&latest.textContent.includes('new')?30:0);height=this===input?35:70}}else if(this===latest){top=600;height=44}else if(selected===this){let row=this;while(row.parentElement&&row.parentElement!==timeline)row=row.parentElement;top=row.getBoundingClientRect().top+25;height=120}return {top,bottom:top+height,left,right,width:right-left,height}}
 }
 const body=new Element(),panel=new Element(),feed=new Element(),timeline=new Element('ol'),composer=new Element(),input=new Element('input'),latest=new Element('button'),announcement=new Element();doc.body=body;doc.documentElement=body;panel.id='session-panel';feed.id='room-feed';timeline.id='room-timeline';if(nested)timeline.clientHeight=100;composer.className='composer';if(persistentComposer)composer.id='room-composer';latest.id='timeline-latest';body.append(panel);panel.append(feed);if(persistentComposer)feed.append(composer,timeline,latest,announcement);else feed.append(timeline,latest,composer,announcement);composer.append(input);
 globalThis.document=doc;
 const api=createTimelineView(timeline,announcement,latest,clipState??(()=>({local:true,available:1,busy:false})),()=>{actions++},correctTranscript,()=>!!correctTranscript);
 const emit=(type,event={})=>{for(const listener of events.get(type)||[])listener({target:timeline,...event})};
 return {api,doc,panel,timeline,input,latest,Element,emit,get y(){return y},set y(v){y=v},set reflow(v){reflow=v},get calls(){return scrollCalls},get actions(){return actions},set reader(v){reader=v},set player(v){selected=v}};
}
const message=id=>({key:'text:'+id,type:'text',value:{id,name:'Fan',text:'Message '+id,role:'viewer',own:false,recipients:[],queued:[],accepted:[]}});
const clip={key:'clip:one',type:'clip',value:{clipId:'one',caption:'Shared clip',durationMs:10000,totalBytes:1024,issuedAtMs:1000}};
const descendants=node=>[node,...node.children.flatMap(descendants)];

test('room controls follow the viewport until a deliberate choice, without hiding focused settings',async()=>{
 const listeners={},summaryListeners={},doc={activeElement:null},summary={addEventListener:(name,fn)=>summaryListeners[name]=fn};
 const setting={},room={open:true,ownerDocument:doc,querySelector:()=>summary,contains:el=>el===setting,addEventListener:(name,fn)=>listeners[name]=fn};
 let change;const wide={matches:true,addEventListener:(_name,fn)=>change=fn};configureRoomControls(room,wide);assert.equal(room.open,true);
 wide.matches=false;doc.activeElement=setting;change();assert.equal(room.open,true,'focused setting remains visible');
 doc.activeElement=null;listeners.focusout();await Promise.resolve();assert.equal(room.open,false,'deferred default applies after focus leaves');
 wide.matches=true;change();assert.equal(room.open,true);wide.matches=false;change();assert.equal(room.open,false,'desktop to mobile uses mobile default');
 summaryListeners.click({isTrusted:true});room.open=true;wide.matches=true;change();wide.matches=false;change();assert.equal(room.open,true,'explicit mobile choice survives resize');
});

test('social audio selection replaces the outer Play with the selected player controls',()=>{
 const f=fixture(),sound={local:true,available:1,busy:false,selected:false};
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:false,available:0,busy:false}),()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>sound,playAudio(){}});
 api.setSocialFeed(true);api.render([clip]);
 const button=descendants(f.timeline).find(node=>node.dataset.action==='listen');
 assert(button);assert.equal(button.hidden,false);
 sound.selected=true;api.render([clip]);assert.equal(button.hidden,true);
 // Pausing retains the selection, so its mounted player owns the resume control.
 api.render([clip]);assert.equal(button.hidden,true);
 sound.selected=false;api.render([clip]);assert.equal(button.hidden,false);
});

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

function archiveRows(f,count){
 return Array.from({length:count},(_,index)=>{
  const row=new f.Element('li');
  row.dataset.savedPost=`saved-${index}`;
  return row;
 });
}

test('a mixed live and saved feed remains at the room header when live order has not changed',()=>{
 const f=fixture({persistentComposer:'side'});
 const items=[message('earlier'),message('newest')];
 f.api.render(items,true);
 const live=[...f.timeline.children];
 const saved=archiveRows(f,12);
 f.timeline.append(...saved);
 f.reader=live[1];
 for(const navigation of ['initial','wheel']){
  if(navigation==='wheel')f.emit('wheel');
  f.api.render(items,true);
  assert.equal(f.y,0,navigation);
  assert.equal(f.calls,0,'an unchanged live order should not cause any scroll write');
  assert.equal(f.timeline.firstElementChild,live[0]);
  assert.deepEqual(f.timeline.children.slice(2),saved);
  assert.deepEqual(live.map(row=>row.moves),[0,0],'do not move already ordered live nodes around saved cards');
 }
 f.y=1800;
 f.emit('scroll');
 for(const listener of f.latest.listeners.get('click'))listener();
 assert.equal(live[0].getBoundingClientRect().top,0,'explicit Latest still reveals the first row');
 const latestY=f.y;
 f.api.render(items,true);
 assert.equal(f.y,latestY,'refresh must not undo the Latest destination');
 f.api.render([...items,message('arrived')],true);
 assert.equal(f.y,latestY,'a new arrival stays at Latest without pulling the viewport into history');
 assert.equal(f.timeline.firstElementChild,f.api.directorTarget('text:arrived'));
});

test('correcting live order keeps saved siblings in place and retains each live row',()=>{
 const f=fixture({persistentComposer:'side'});
 const items=['a','b','c'].map(message);
 f.api.render(items,true);
 const [c,b,a]=f.timeline.children;
 const [firstSaved,secondSaved,savedTail]=archiveRows(f,3);
 f.timeline.insertBefore(firstSaved,b);
 f.timeline.insertBefore(secondSaved,a);
 f.timeline.append(savedTail);
 f.api.render([items[2],items[1],items[0]],true);
 const names=new Map([[a,'a'],[b,'b'],[c,'c'],[firstSaved,'saved-1'],[secondSaved,'saved-2'],[savedTail,'saved-3']]);
 assert.deepEqual(f.timeline.children.map(row=>names.get(row)),['a','saved-1','b','saved-2','c','saved-3']);
 assert.deepEqual([firstSaved.moves,secondSaved.moves,savedTail.moves],[0,0,0],'saved rows remain mounted');
 assert.equal(f.api.directorTarget('text:a'),a);
 assert.equal(f.api.directorTarget('text:b'),b);
 assert.equal(f.api.directorTarget('text:c'),c);
});

test('scroll compensation measures the final mixed order after the saved page arranges it',()=>{
 const f=fixture({persistentComposer:'side'});
 const [a,b,c]=['a','b','c'].map(message);
 f.api.render([a,b,c],true);
 const [newest,reading,other]=f.timeline.children;
 f.timeline.append(...archiveRows(f,4));
 f.y=60;
 f.reader=reading;
 f.emit('wheel');
 const initialTop=reading.getBoundingClientRect().top;
 let arranged=false;
 f.api.render([b,a,c],true,undefined,()=>{
  assert.equal(f.timeline.firstElementChild,newest);
  assert.equal(reading.getBoundingClientRect().top,initialTop+180,'the live correction briefly moves the reader');
  f.timeline.insertBefore(reading,other);
  arranged=true;
 });
 assert.equal(arranged,true);
 assert.equal(f.y,60);
 assert.equal(f.calls,0,'the intermediate live-only geometry must never cause a scroll write');
 assert.equal(reading.getBoundingClientRect().top,initialTop);
});

function readingWithSessionHeading(){
 const f=fixture({persistentComposer:'top'});
 const items=Array.from({length:8},(_,index)=>message(String(index)));
 f.api.render(items,true);
 const row=f.api.directorTarget('text:3');
 const body=descendants(row).find(node=>node.className==='card-body');
 const heading=new f.Element('p');
 heading.className='kept-session';
 row.insertBefore(heading,row.firstElementChild);
 const previousClosest=body.closest.bind(body);
 body.closest=selector=>selector.includes('.card-body')?body:previousClosest(selector);
 body.getBoundingClientRect=()=>{
  const top=row.getBoundingClientRect().top+9+(heading.isConnected?33.328125:0);
  return {top,bottom:top+80,height:80,left:0,right:390,width:390};
 };
 f.y=550;
 f.reader=body;
 f.emit('wheel');
 f.doc.activeElement=f.input;
 f.input.value='Unsent draft';
 f.emit('focusin',{target:f.input});
 f.emit('input',{target:f.input});
 return {f,items,row,body,heading};
}

test('removing an in-card session heading preserves the reading text and the durable row offset',()=>{
 const {f,items,row,body,heading}=readingWithSessionHeading();
 const bodyTop=body.getBoundingClientRect().top;
 const before=f.api.durableAnchor();
 assert.deepEqual(before,{post:'text:3',asset:'3',offset:row.getBoundingClientRect().top});
 f.api.render(items,true,undefined,()=>heading.remove());
 assert.equal(f.api.directorTarget('text:3'),row);
 assert.equal(body.getBoundingClientRect().top,bodyTop);
 assert.equal(f.doc.activeElement,f.input);
 assert.equal(f.input.value,'Unsent draft');
 assert.deepEqual(f.api.durableAnchor(),{...before,offset:row.getBoundingClientRect().top});
});

test('reading falls back to the same card if its text element disappears during layout',()=>{
 const {f,items,row,body,heading}=readingWithSessionHeading();
 const rowTop=row.getBoundingClientRect().top;
 f.api.render(items,true,undefined,()=>{
  heading.remove();
  body.remove();
  f.reflow=60;
 });
 assert.equal(body.isConnected,false);
 assert.equal(f.api.directorTarget('text:3'),row);
 assert.equal(row.getBoundingClientRect().top,rowTop);
 assert.equal(f.y,610);
});

test('hiding the whole card leaves scroll alone even while its text element stays connected',()=>{
 const {f,items,row,body}=readingWithSessionHeading();
 const hidden={top:0,bottom:0,height:0,left:0,right:0,width:0};
 for(const element of [row,body]){
  const measure=element.getBoundingClientRect.bind(element);
  element.getBoundingClientRect=()=>row.hidden?hidden:measure();
 }
 const position=f.y,calls=f.calls;
 f.api.render(items,true,undefined,()=>{row.hidden=true});
 assert.equal(row.hidden,true);
 assert.equal(body.isConnected,true);
 assert.equal(f.y,position);
 assert.equal(f.calls,calls);
});

test('a genuine arrival keeps the document header after the reader scrolls back to the top',()=>{
 const f=fixture({persistentComposer:'side'});
 const initial=[message('earlier'),message('latest')];
 f.api.render(initial,true);
 const [,reading]=f.timeline.children;
 f.timeline.append(...archiveRows(f,12));
 f.y=1800;
 f.emit('wheel');
 f.y=0;
 f.reader=reading;
 f.emit('scroll');
 f.api.render([...initial,message('arrived')],true);
 assert.equal(f.y,0);
 assert.equal(f.calls,0,'a post may arrive above the previous reader without displacing the document header');
 assert.equal(f.timeline.firstElementChild,f.api.directorTarget('text:arrived'));
});

test('the reader can stay on a saved-only card when a live post is prepended',()=>{
 const f=fixture({persistentComposer:'side'});
 const initial=[message('earlier'),message('latest')];
 f.api.render(initial,true);
 const saved=archiveRows(f,10);
 f.timeline.append(...saved);
 const reading=saved[5];
 f.y=1060;
 f.reader=reading;
 f.emit('wheel');
 const top=reading.getBoundingClientRect().top;
 f.api.render([...initial,message('arrived')],true);
 assert.equal(reading.getBoundingClientRect().top,top);
 assert.equal(f.timeline.firstElementChild,f.api.directorTarget('text:arrived'));
 assert.deepEqual(f.timeline.children.slice(3),saved);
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
 api.setFeedNoticeVisible(note,true);assert.equal(wrapper.getBoundingClientRect().top,top);api.setFeedNoticeVisible(note,false);assert.equal(wrapper.getBoundingClientRect().top,top);assert.equal(audio.hidden,true);assert.equal(audio.currentSrc,'blob:sound');
});

test('owned layout revealing an unseen arrival prunes the counter without inventing reader intent',()=>{
 const f=fixture(),initial=[message(1),message(2),message(3)];f.api.render(initial);f.y=120;f.reader=f.timeline.children[1];f.emit('wheel');f.api.render([...initial,message(4)]);assert.equal(f.latest.dataset.count,'1');f.panel.classList.add('media-following');f.api.layoutMedia(()=>{f.y=0});f.api.refreshLatest();assert.equal(f.latest.dataset.count,'');assert.equal(f.latest.textContent,'Back to latest');
});

test('wrapping the latest reservation cannot shift a focused composer after prepend compensation',()=>{
 const f=fixture({wrapReserve:true}),initial=[message(1),message(2),message(3),message(4)];f.api.render(initial);f.y=120+f.timeline.scrollHeight-400;f.doc.activeElement=f.input;f.input.value='draft';f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});const before=f.input.getBoundingClientRect().top;
 f.api.render([...initial,message(5)]);assert.equal(f.latest.dataset.count,'1');assert.equal(f.input.getBoundingClientRect().top,before);assert.equal(f.doc.activeElement,f.input);assert.equal(f.input.value,'draft');
});

test('a focused persistent composer preserves the visible reader through repeated prepends',()=>{
 for(const persistentComposer of ['side','top']){
  const f=fixture({persistentComposer}),initial=[message(1),message(2),message(3),message(4)];f.api.render(initial);f.y=120;
  const reading=f.timeline.children[persistentComposer==='side'?1:2];f.reader=reading;f.emit('wheel');
  f.doc.activeElement=f.input;f.input.value='A message still being written';f.input.selectionStart=2;f.input.selectionEnd=8;f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});
  const readerTop=reading.getBoundingClientRect().top,inputTop=f.input.getBoundingClientRect().top;
  f.api.render([...initial,message(5)]);f.api.render([...initial,message(5),message(6)]);
  assert.equal(reading.getBoundingClientRect().top,readerTop,persistentComposer+' reader');assert.equal(f.input.getBoundingClientRect().top,inputTop,persistentComposer+' editor');
  assert.equal(f.doc.activeElement,f.input);assert.deepEqual([f.input.value,f.input.selectionStart,f.input.selectionEnd],['A message still being written',2,8]);
  assert.equal(f.latest.dataset.count,'2');
 }
});

test('typing in the pinned composer preserves visible playing or paused media without changing its state',()=>{
 for(const persistentComposer of ['side','top'])for(const paused of [false,true]){
  const f=fixture({persistentComposer});f.api.render([clip]);const row=f.timeline.firstElementChild,target=f.api.mediaTarget({clipId:'one'}),playback=new f.Element(),video=new f.Element('video');playback.append(video);target.append(playback);video.id='clip-player';video.currentSrc='blob:existing';video.currentTime=4;video.paused=paused;video.muted=true;f.player=video;
  f.doc.activeElement=f.input;f.input.value='Keep this draft';f.input.selectionStart=3;f.input.selectionEnd=6;f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});
  const top=video.getBoundingClientRect().top,inputTop=f.input.getBoundingClientRect().top,moves=video.moves,rowMoves=row.moves;
  f.api.render([clip,message('new')]);
  assert.equal(video.getBoundingClientRect().top,top,`${persistentComposer}: paused=${paused}`);assert.equal(f.input.getBoundingClientRect().top,inputTop);
  assert.equal(f.api.mediaTarget({clipId:'one'}),target);assert.equal(video.parentElement,playback);assert.equal(playback.parentElement,target);assert.equal(video.moves,moves);assert.equal(row.moves,rowMoves);
  assert.deepEqual([video.currentSrc,video.currentTime,video.paused,video.muted],['blob:existing',4,paused,true]);assert.equal(f.doc.activeElement,f.input);assert.deepEqual([f.input.value,f.input.selectionStart,f.input.selectionEnd],['Keep this draft',3,6]);
  let hidden=true;const note={get hidden(){return hidden},set hidden(value){hidden=value;f.reflow=value?0:60}};
  f.api.setFeedNoticeVisible(note,true);assert.equal(video.getBoundingClientRect().top,top);f.api.setFeedNoticeVisible(note,false);assert.equal(video.getBoundingClientRect().top,top);
 }
});

test('a focused persistent composer preserves earlier-sound controls while its audio element stays hidden',()=>{
 for(const persistentComposer of ['side','top']){
  const f=fixture({persistentComposer}),sound={key:'audio:one',type:'audio',value:{clipId:'one',durationMs:10000,issuedAtMs:1000,audioDescriptor:{lengthBytes:1000}}};
  const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({local:true,available:1,busy:false}),playAudio(){}});
  api.render([clip,sound]);const target=api.audioMediaTarget('one'),wrapper=new f.Element(),audio=new f.Element('audio');wrapper.id='audio-playback';audio.id='clip-audio-player';audio.hidden=true;audio.currentSrc='blob:existing-sound';audio.currentTime=5;audio.paused=false;wrapper.append(audio);target.append(wrapper);f.player=wrapper;
  f.doc.activeElement=f.input;f.input.value='Sound continues';f.input.selectionStart=4;f.input.selectionEnd=9;f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});const top=wrapper.getBoundingClientRect().top;
  api.render([clip,sound,message('new')]);
  assert.equal(wrapper.getBoundingClientRect().top,top,persistentComposer);assert.equal(api.audioMediaTarget('one'),target);assert.equal(audio.parentElement,wrapper);assert.equal(wrapper.parentElement,target);assert.deepEqual([audio.hidden,audio.currentSrc,audio.currentTime,audio.paused],[true,'blob:existing-sound',5,false]);
  assert.equal(f.doc.activeElement,f.input);assert.deepEqual([f.input.value,f.input.selectionStart,f.input.selectionEnd],['Sound continues',4,9]);
 }
});

test('deliberate reading keeps priority over a visible paused video while typing in the pinned composer',()=>{
 for(const persistentComposer of ['side','top']){
  const f=fixture({persistentComposer}),initial=[clip,message(1),message(2)];f.api.render(initial);f.y=50;
  const reading=f.timeline.children[1],target=f.api.mediaTarget({clipId:'one'}),playback=new f.Element(),video=new f.Element('video');playback.append(video);target.append(playback);video.id='clip-player';video.currentSrc='blob:paused';video.currentTime=8;video.paused=true;f.player=video;
  let mediaOffset=0;const mediaRect=video.getBoundingClientRect.bind(video);video.getBoundingClientRect=()=>{const rect=mediaRect();return {...rect,top:rect.top+mediaOffset,bottom:rect.bottom+mediaOffset}};
  f.reader=reading;f.emit('wheel');f.doc.activeElement=f.input;f.input.value='Reading and writing';f.input.selectionStart=5;f.input.selectionEnd=8;f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});f.emit('keydown',{target:f.input,key:'x'});
  const top=reading.getBoundingClientRect().top,picture=video.getBoundingClientRect();assert(picture.top>100&&picture.bottom<700,'the competing paused player is visibly in the timeline');assert.equal(f.panel.classList.contains('reader-anchoring'),true,'pinned typing retains the deliberate reader');
  f.api.layoutMedia(()=>{mediaOffset=60});assert.equal(reading.getBoundingClientRect().top,top,'an independent media layout change must not move the reader');
  f.api.render([...initial,message('new')]);assert.equal(reading.getBoundingClientRect().top,top,'prepend preserves the reader rather than preferring the paused video');
  let hidden=true;const note={get hidden(){return hidden},set hidden(value){hidden=value;mediaOffset=value?60:100}};
  f.api.setFeedNoticeVisible(note,true);assert.equal(reading.getBoundingClientRect().top,top,'delivery layout keeps the reader priority');f.api.setFeedNoticeVisible(note,false);assert.equal(reading.getBoundingClientRect().top,top);
  assert.equal(video.parentElement,playback);assert.equal(playback.parentElement,target);assert.deepEqual([video.currentSrc,video.currentTime,video.paused],['blob:paused',8,true]);assert.equal(f.doc.activeElement,f.input);assert.deepEqual([f.input.value,f.input.selectionStart,f.input.selectionEnd],['Reading and writing',5,8]);
 }
});

test('collapsing a delivery note near document end avoids native clamping without accepting intervening input',()=>{
 for(const userScroll of [false,true]){
  const f=fixture({persistentComposer:'top'}),sound={key:'audio:one',type:'audio',value:{clipId:'one',durationMs:10000,issuedAtMs:1000,audioDescriptor:{lengthBytes:1000}}};
  const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({local:true,available:1,busy:false}),playAudio(){}});
  api.render([clip,sound]);const target=api.audioMediaTarget('one'),wrapper=new f.Element(),audio=new f.Element('audio');wrapper.id='audio-playback';audio.id='clip-audio-player';audio.hidden=true;audio.currentSrc='blob:existing-sound';audio.currentTime=5;audio.paused=false;wrapper.append(audio);target.append(wrapper);
  const host=new f.Element(),feed=f.timeline.parentElement;host.id='room-stream';feed.insertBefore(host,f.timeline);host.append(f.timeline);
  let noteHeight=49,minHeight='900px',minPriority='important',clamps=0;
  const height=()=>Math.max(1000+noteHeight,Number.parseFloat(minHeight)||0);
  const readLayout=()=>{const maximum=558+height()-1000;if(f.y>maximum){clamps++;f.y=maximum}};
  host.style={getPropertyValue:()=>minHeight,getPropertyPriority:()=>minPriority,setProperty(_name,value,priority){minHeight=value;minPriority=priority},removeProperty(){minHeight='';minPriority=''}};
  host.getBoundingClientRect=()=>{readLayout();return {top:-f.y,bottom:height()-f.y,left:0,right:390,width:390,height:height()}};
  wrapper.getBoundingClientRect=()=>{readLayout();const top=901+noteHeight-f.y;return {top,bottom:top+120,left:0,right:390,width:390,height:120}};
  f.y=600;f.doc.activeElement=f.input;f.input.value='Keep the audio draft';f.input.selectionStart=3;f.input.selectionEnd=7;f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});
  const before=wrapper.getBoundingClientRect().top,calls=f.calls;let hidden=false;
  const note={closest:()=>host,get hidden(){return hidden},set hidden(value){hidden=value;noteHeight=value?0:49;host.getBoundingClientRect();if(userScroll)f.y=500}};
  api.setFeedNoticeVisible(note,false);readLayout();
  assert.equal(note.hidden,true);assert.deepEqual([minHeight,minPriority],['900px','important'],'the exact previous inline style is restored');assert.equal(height(),1000,'no height reservation remains');
  if(userScroll){assert.equal(f.y,500);assert.equal(f.calls,calls,'real intervening scrolling is still rejected by the anchor guard')}
  else{assert.equal(clamps,0,'temporary height prevents the premature max-scroll clamp');assert.equal(f.y,551);assert.equal(wrapper.getBoundingClientRect().top,before)}
  assert.equal(wrapper.parentElement,target);assert.equal(audio.parentElement,wrapper);assert.deepEqual([audio.hidden,audio.currentSrc,audio.currentTime,audio.paused],[true,'blob:existing-sound',5,false]);assert.equal(f.doc.activeElement,f.input);assert.deepEqual([f.input.value,f.input.selectionStart,f.input.selectionEnd],['Keep the audio draft',3,7]);
 }
});

test('transcript card label signals a positive time gap without claiming missing words',()=>{
 const f=fixture(),entry=(id,startMs,endMs)=>({id,startMs,endMs,text:`Words ${id}.`,revision:0});
 const first=entry('one',0,1000),second=entry('two',1000,2000);
 const item={key:'transcript:one',type:'transcript',value:{members:[first,second]}};
 const labels=()=>{const all=[];function walk(node){if(node.tag==='strong')all.push(node.textContent);node.children.forEach(walk)}walk(f.timeline);return all};
 f.api.render([item]);assert(labels().includes('Transcript'));
 f.api.render([{...item,value:{members:[first,{...second,startMs:1100}]}}]);assert(labels().includes('Transcript · may have gaps'));
});

test('durable reader anchor follows stable chat identity across changed local keys',()=>{
 const f=fixture(),first=message('stable-id');f.api.render([first]);f.reader=f.timeline.children[0];f.y=-100;
 const saved=f.api.durableAnchor();assert.equal(saved.post,'text:stable-id');assert.equal(saved.asset,'stable-id');
 const recreated={...first,key:'text:99'};f.api.render([recreated]);f.y=80;
 assert.equal(f.api.restoreDurableAnchor(saved.post,saved.asset,saved.offset),true);
 assert.equal(f.api.restoreDurableAnchor(saved.post,'other-message',saved.offset),undefined);
});

test('social posts keep readable text before media and preserve member attribution',()=>{
 const f=fixture(),calls=[];
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),(...args)=>calls.push(args));
 api.setSocialFeed(true);api.render([clip,message('a')]);
 const chat=f.timeline.children[0],row=f.timeline.children[1],body=row.children[1];
 assert.equal(chat.dataset.initial,'F');assert.equal(chat.children[1].children[0].textContent,'Fan: ');assert.equal(chat.children[1].children[1].textContent,'Message a');
 assert.equal(body.children[0].textContent,'Shared clip');const media=api.mediaTarget({clipId:'one'}), order=descendants(body), play=order.find(node=>node.dataset.action==='play');
 assert(play && !play.hidden && media && order.indexOf(body.children[0])<order.indexOf(play) && order.indexOf(play)<order.indexOf(media));
 assert.equal(calls.length,0,'rendering must not start playback');
});

test('a loaded standalone still offers an explicit open image action',()=>{
 const f=fixture(),still={key:'image:one',type:'image',value:{clipId:'one',version:'semk2-clip-still/1',issuedAtMs:1000,atMs:500,width:320,height:180,imageDescriptor:{}}};
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false,picture:{url:'blob:picture',available:true,busy:false}}),()=>{});
 api.setSocialFeed(true);api.render([still]);
 const body=f.timeline.firstElementChild.children[1],button=body.children.find(node=>node.dataset.action==='picture');
 assert.equal(button.hidden,false);assert.equal(button.textContent,'Open image');assert.match(button.getAttribute('aria-label'),/^Open image:/);assert.equal(button.getAttribute('aria-disabled'),'false');
});

test('social manual captions remain visible before and after AI enrichment',()=>{
 const f=fixture(),manual={...clip,value:{...clip.value,manifest:{sha256:'hash'},caption:'A supporter explains this moment.'}},state={local:true,available:1,busy:false};
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>state,()=>{});api.setSocialFeed(true);api.render([manual]);
 const row=f.timeline.firstElementChild,description=row.children[1].children[0];assert.equal(description.textContent,'A supporter explains this moment.');
 state.description={clipId:manual.value.clipId,roomId:manual.value.roomId,sourceKey:manual.value.sourceKey,manifestSha256:manual.value.manifest.sha256,durationMs:manual.value.durationMs,signature:'signed',text:'The commentary discusses a pass.',evidence:[{transcript:{sampleStartMs:0,sampleEndMs:1000}}]};api.render([manual]);
 assert.equal(f.timeline.firstElementChild,row);assert.match(description.textContent,/A supporter explains this moment\./);assert.doesNotMatch(description.textContent,/Caption: The commentary discusses a pass\./);const details=row.children.find(node=>node.tag==='div').children.find(node=>node.tag==='details');assert.match(description.textContent,/The commentary discusses a pass\./,'one complete sentence from the clip stands beside it');
});

test('social scoreboard clips keep their visible observation, sharer note and sampled caption',()=>{
 const f=fixture(),state={local:true,available:1,busy:false};
 const scoreboard={...clip,value:{...clip.value,manifest:{sha256:'hash'},caption:'Score: ESP ENG 0-0>0-1 · partial · Source: Shared football tab'}};
 const view=createTimelineView(f.timeline,new f.Element(),f.latest,()=>state,()=>{});
 view.setSocialFeed(true);view.render([scoreboard]);
 const row=f.timeline.firstElementChild,[note,description]=row.children[1].children;
 const observation='The scoreboard showed ESP 0–1 ENG.';
 assert.equal(note.textContent,'Shared football tab');
 assert.equal(description.textContent,observation);
 state.description={clipId:'one',manifestSha256:'hash',durationMs:scoreboard.value.durationMs,signature:'signed',text:'The commentary discusses a pass.',evidence:[{transcript:{sampleStartMs:0,sampleEndMs:1000}}]};
 view.render([scoreboard]);
 assert.equal(f.timeline.firstElementChild,row);
 assert.equal(description.textContent,observation+'\n\nThe commentary discusses a pass.');
 assert.equal(note.hidden,false);
});

test('standalone still retains hidden state until a picture is loaded',()=>{
 const f=fixture(),still={key:'image:one',type:'image',value:{clipId:'one',version:'semk2-clip-still/1',issuedAtMs:1000,atMs:500,width:320,height:180,imageDescriptor:{}}},state={local:false,available:0,busy:false,picture:{available:false,busy:false}};
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>state,()=>{});api.setSocialFeed(true);api.render([still]);const picture=f.timeline.firstElementChild.children[1].children[0];assert.equal(picture.hidden,true);
 state.picture={available:true,busy:true};api.render([still]);assert.equal(picture.hidden,true);
 state.picture={url:'blob:picture',available:true,busy:false};api.render([still]);assert.equal(picture.hidden,false);assert.equal(picture.getAttribute('src'),'blob:picture');
});

test('social clip retains routine status in details while keeping known context visible',()=>{
 const f=fixture(),state={local:true,available:1,busy:false},manual={...clip,value:{...clip.value,caption:'A supporter describes this moment.'}};
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>state,()=>{});api.setSocialFeed(true);api.setProgrammeTime(()=>'Programme position unknown');api.render([manual]);
 const row=f.timeline.firstElementChild,header=row.children[0],body=row.children[1],details=body.children.find(node=>node.tag==='details'),chipRow=details.children.find(node=>node.className==='arrival-chips'),programme=details.children.find(node=>node.className==='programme-time');
 assert(chipRow);assert.equal(chipRow.children.length,4);assert(chipRow.children.every(node=>!node.hidden));assert.equal(programme.textContent,'Time behind the latest shared sound is unknown.');
 assert(details.children.some(node=>node.textContent.includes('Shared ')&&node.textContent.includes('Original arrival unknown')));assert(details.children.some(node=>node.textContent.includes('Copy on this device')));
 assert.equal(header.children.find(node=>node.className==='card-time').textContent,'');assert.equal(body.children[0].textContent,manual.value.caption);const media=api.mediaTarget({clipId:'one'}), order=descendants(body), play=order.find(node=>node.dataset.action==='play');
 assert(play && !play.hidden && media && order.indexOf(body.children[0])<order.indexOf(play) && order.indexOf(play)<order.indexOf(media));
 api.setProgrammeTime(()=>'Clip ends ≈ 2m behind latest received sound');api.render([manual]);assert.equal(f.timeline.firstElementChild,row);assert.equal(programme.parentElement,header);assert.match(programme.textContent,/2m behind/);
});


test('social clip shows the original local arrival and only its own signed recording interval',()=>{
 const f=fixture(), receivedAtMs=1710000000000;
 const card={...clip,value:{...clip.value,roomId:'room',sourceKey:'sharer',signature:'original'}};
 const position={roomId:'room',sourceKey:'sharer',subject:{kind:'clip',id:'one',signature:'original'},startMs:5000,endMs:15000,precision:'estimated'};
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false,receivedAtMs}),()=>{});
 api.setSocialFeed(true);
 const arrival=new Date(receivedAtMs).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const detail=()=>f.timeline.firstElementChild.children[1].children.find(n=>n.tag==='details').children.find(n=>n.textContent.includes('Arrived ')).textContent;
 api.setFragmentPosition(()=>position);api.render([card]);
 const original=detail();assert(original.includes('Arrived '+arrival));assert(original.includes('About 0:05–0:15 into the sharer’s recording'));
 api.render([]);api.render([card]);assert.equal(detail(),original);
 for (const other of [{...position,sourceKey:'other'},{...position,roomId:'other'},{...position,subject:{...position.subject,signature:'stale'}}]) {
   api.setFragmentPosition(()=>other);api.render([card]);assert(detail().includes('Arrived '+arrival));assert(!detail().includes('recording'));
 }
});

test('linked correction moves into clip details without changing draft or selected video',()=>{
 const f=fixture({persistentComposer:'top'}),pending=new f.Element('details'),pendingContent=new f.Element('div');pending.id='transcript-pending';pendingContent.id='transcript-pending-content';pending.append(pendingContent);f.timeline.parentElement.append(pending);const card={...clip,value:{...clip.value,roomId:'room',sourceKey:'source',signature:'clip-signature',manifest:{sha256:'hash'}}};
 const entry={id:'fragment',roomId:'room',sourceKey:'source',signature:'entry-signature',revision:0,text:'Correction to the earlier description, it was a pass, not a',startMs:1200,endMs:2000};
 const part={key:'transcript:fragment',type:'transcript',value:{members:[entry]}},complete={key:'transcript:complete',type:'transcript',value:{members:[{...entry,id:'complete',text:'The defender clears the ball. Another player collects the loose ball.',signature:'complete-signature'}]}};
 const pos=(kind,id)=>kind==='clip'?{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'clip-signature'},recordingId:'r',startMs:0,endMs:5000,uncertaintyMs:0}:{roomId:'room',sourceKey:'source',subject:{kind,id,signature:id==='fragment'?'entry-signature':'complete-signature'},recordingId:'r',startMs:1200,endMs:2000,uncertaintyMs:0};
 f.api.setSocialFeed(true);f.api.setFragmentPosition(pos);f.api.render([card,complete]);const target=f.api.mediaTarget({clipId:'one'}),video=new f.Element('video');video.id='clip-player';video.currentSrc='blob:clip';video.currentTime=12;video.paused=false;target.append(video);f.player=video;f.input.value='Unsent draft';f.doc.activeElement=f.input;f.emit('focusin',{target:f.input});f.emit('input',{target:f.input});const y=f.input.getBoundingClientRect().top;
 f.api.render([card,complete,part]);const nodes=n=>[n,...n.children.flatMap(nodes)],all=nodes(f.timeline),fragment=all.find(n=>n.dataset.transcriptFragments!==undefined);assert(fragment);assert(all.some(n=>n.textContent===entry.text));assert.equal(all.filter(n=>n.dataset.entryType==='transcript').length,1);assert.equal(f.input.value,'Unsent draft');assert.equal(f.input.getBoundingClientRect().top,y);assert.equal(video.currentSrc,'blob:clip');assert.equal(video.currentTime,12);assert.equal(video.paused,false);assert.equal(video.parentElement,target);assert.equal(f.actions,0);assert.equal(pending.hidden,true);
 f.api.setFragmentPosition((kind,id)=>kind==='transcript'?{...pos(kind,id),subject:{kind,id,signature:'stale'}}:pos(kind,id));f.api.render([card,complete,part]);assert.equal(pending.hidden,false);assert(pendingContent.children.some(x=>x.children.some(y=>y.textContent===entry.text)));assert.equal(fragment.children.length,0);
});


test('focused fragment correction reads current revision and rejects revision during prompt in clip and pending details',()=>{
 for(const linked of [true,false]){
  const edits=[],f=fixture({persistentComposer:'top',correctTranscript:(id,text)=>edits.push({id,text})}),pending=new f.Element('details'),content=new f.Element('div');pending.id='transcript-pending';content.id='transcript-pending-content';pending.append(content);f.timeline.parentElement.append(pending);
  const card={...clip,value:{...clip.value,roomId:'room',sourceKey:'source',signature:'cs',manifest:{sha256:'hash'}}};const entry={id:'f',roomId:'room',sourceKey:'source',signature:'s0',revision:0,text:'Correction: earlier words',startMs:1000,endMs:2000};
  const item=e=>({key:'transcript:f',type:'transcript',value:{members:[e]}});const position=(kind,id)=>({roomId:'room',sourceKey:'source',subject:{kind,id,signature:kind==='clip'?'cs':current.signature},recordingId:'r',startMs:kind==='clip'?0:1000,endMs:kind==='clip'?5000:2000,uncertaintyMs:0});let current=entry;
  f.api.setSocialFeed(true);if(linked)f.api.setFragmentPosition(position);f.api.render([card,item(current)]);const nodes=n=>[n,...n.children.flatMap(nodes)],button=nodes(linked?f.timeline:content).find(n=>n.dataset.action==='correct-transcript');assert(button);button.focus();f.input.value='draft';f.input.selectionStart=2;f.input.selectionEnd=4;const top=f.input.getBoundingClientRect().top;
  current={...entry,revision:1,signature:'s1',text:'Correction: newer words'};f.api.render([card,item(current)]);assert.equal(f.doc.activeElement,button);let promptInput;const originalWindow=globalThis.window;globalThis.window={prompt:(_label,value)=>{promptInput=value;return 'manual correction'}};
  try{button.listeners.get('click')[0]();assert.equal(promptInput,'Correction: newer words');assert.deepEqual(edits,[{id:'f',text:'manual correction'}]);
   globalThis.window.prompt=(_label,value)=>{assert.equal(value,current.text);current={...current,revision:2,signature:'s2',text:'Correction: newest words'};f.api.render([card,item(current)]);return 'obsolete edit'};button.listeners.get('click')[0]();assert.equal(edits.length,1);assert.equal(f.doc.activeElement,button);assert.equal(f.input.value,'draft');assert.deepEqual([f.input.selectionStart,f.input.selectionEnd],[2,4]);assert.equal(f.input.getBoundingClientRect().top,top);
  }finally{globalThis.window=originalWindow}
 }
});

test('focused fragment follows ambiguity and resolved association without stale copies',async()=>{
 const f=fixture({correctTranscript:()=>{}}),pending=new f.Element('details'),content=new f.Element('div');pending.id='transcript-pending';content.id='transcript-pending-content';pending.append(content);f.timeline.parentElement.append(pending);
 const card={...clip,value:{...clip.value,roomId:'room',sourceKey:'source',signature:'cs',manifest:{sha256:'hash'}}},other={...card,key:'clip:two',value:{...card.value,clipId:'two',signature:'cs2'}};
 const entry={id:'f',roomId:'room',sourceKey:'source',signature:'ts',revision:0,text:'Correction: the incomplete passage',startMs:1000,endMs:2000},item={key:'transcript:f',type:'transcript',value:{members:[entry]}};
 let mismatch=false;const position=(kind,id)=>({roomId:'room',sourceKey:'source',subject:{kind,id,signature:kind==='transcript'?'ts':id==='one'?'cs':'cs2'},recordingId:kind==='transcript'&&mismatch?'different':'r',startMs:kind==='clip'?0:1000,endMs:kind==='clip'?10000:2000,uncertaintyMs:0});
 const nodes=n=>[n,...n.children.flatMap(nodes)],button=n=>nodes(n).find(x=>x.dataset.action==='correct-transcript'),copies=()=>[...nodes(f.timeline),...nodes(content)].filter(n=>n.textContent===entry.text).length;
 f.api.setSocialFeed(true);f.api.setFragmentPosition(position);f.api.render([card,item]);let focused=button(f.timeline);focused.focus();assert.equal(copies(),1);
 mismatch=true;f.api.render([card,item]);focused=button(content);assert.equal(copies(),1);assert.equal(f.doc.activeElement,focused);assert.equal(pending.hidden,false);assert.equal(pending.open,true);
 mismatch=false;f.api.render([card,other,item]);assert.equal(copies(),1);assert.equal(f.doc.activeElement,focused,'ambiguity keeps the pending control');
 f.api.render([card,item]);focused=button(f.timeline);assert.equal(copies(),1);assert.equal(f.doc.activeElement,focused);assert.equal(pending.hidden,true);
 mismatch=true;f.api.render([card,item]);focused=button(content);focused.listeners.get('blur')[0]();f.doc.activeElement=f.input;await Promise.resolve();assert.equal(copies(),1);assert.equal(pending.hidden,false);
});

test('another fragment can move while a pending correction stays focused',()=>{
 const f=fixture({correctTranscript:()=>{}}),pending=new f.Element('details'),content=new f.Element('div');pending.id='transcript-pending';content.id='transcript-pending-content';pending.append(content);f.timeline.parentElement.append(pending);
 const card={...clip,value:{...clip.value,roomId:'room',sourceKey:'source',signature:'cs',manifest:{sha256:'hash'}}},e=id=>({id,roomId:'room',sourceKey:'source',signature:'s'+id,revision:0,text:'Correction: fragment '+id,startMs:1000,endMs:2000}),a=e('a'),b=e('b'),item=x=>({key:'transcript:'+x.id,type:'transcript',value:{members:[x]}});let linkB=false;
 f.api.setSocialFeed(true);f.api.setFragmentPosition((kind,id)=>kind==='clip'?{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'cs'},recordingId:'r',startMs:0,endMs:10000,uncertaintyMs:0}:id==='b'&&linkB?{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'sb'},recordingId:'r',startMs:1000,endMs:2000,uncertaintyMs:0}:undefined);f.api.render([card,item(a),item(b)]);
 const nodes=n=>[n,...n.children.flatMap(nodes)],control=nodes(content).find(n=>n.dataset.fragmentKey===JSON.stringify(['room','source','a']));control.focus();linkB=true;f.api.render([card,item(a),item(b)]);assert.equal(f.doc.activeElement,control);assert.equal(nodes(content).filter(n=>n.textContent===b.text).length,0);assert.equal(nodes(f.timeline).filter(n=>n.textContent===b.text).length,1);
});

test('social feed holds single corrections while retaining signed words and navigation',()=>{
 const f=fixture(),pending=new f.Element('details'),content=new f.Element('div');pending.id='transcript-pending';content.id='transcript-pending-content';pending.append(content);f.timeline.parentElement.append(pending);f.api.setSocialFeed(true);
 const base={id:'f',roomId:'room',sourceKey:'source',signature:'signed',revision:0,startMs:1000,endMs:2000};
 const entry=text=>({...base,text});const item=(members,extra={})=>({key:'transcript:f',type:'transcript',value:{members,...extra}});const nodes=n=>[n,...n.children.flatMap(nodes)];
 for(const text of ['Correction: the referee gave a free kick, not a penalty.','Correction: it was a save, not a goal.','Correction: the umpire called a wide, not a no-ball.']){
  f.api.render([item([entry(text)])]);const rows=nodes(f.timeline).filter(n=>n.dataset.entryType==='transcript');assert.equal(rows.length,0);assert(nodes(content).some(n=>n.textContent===text));assert(!pending.hidden);assert(f.api.correctionTarget('source','f'));
 }
 for(const [text,extra,concern] of [['Correction.',{},false],['Correction: he wasn’t.',{},false],['Correction: it was a save, not a',{},false],['Correction: it was a save, not a goal.',{uncertainStart:true},false],['Correction: it was a save, not a goal.',{},true],['Correction: it was a possible save, not a goal.',{},false]]){
  const e={...entry(text),...(concern?{concern:'repetitive-speech'}:{})};f.api.render([item([e],extra)]);assert(!nodes(f.timeline).some(n=>n.dataset.entryType==='transcript'&&!n.hidden),text);assert(nodes(content).some(n=>n.textContent===text),text);
 }
 const first=entry('Correction: it was a save,'),second={...entry('not a goal.'),id:'g',signature:'second',startMs:2000,endMs:3000};f.api.render([item([first,second])]);assert(!nodes(f.timeline).some(n=>n.dataset.entryType==='transcript'&&!n.hidden));assert(nodes(content).some(n=>n.textContent===first.text));assert(nodes(content).some(n=>n.textContent===second.text));
});

test('an older AI correction is folded, retains exact source and remains a navigation target',()=>{
 const f=fixture(),pending=new f.Element('details'),content=new f.Element('div');pending.id='transcript-pending';content.id='transcript-pending-content';pending.append(content);f.timeline.parentElement.append(pending);
 const view=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:false,available:0,busy:false}),()=>{},undefined,()=>false,undefined,()=> 'current');view.setSocialFeed(true);
 const text='Correction: it was a save, not a goal.';
 const proof={id:'speech',roomId:'room',sourceKey:'A'.repeat(43),signature:'signed-source',revision:0,startMs:0,endMs:1000,text};
 const original={key:'transcript:speech',type:'transcript',value:{members:[proof]}};
 const id='B'.repeat(43),commentary={key:'commentary:'+id,type:'commentary',value:{id,version:'semk2-commentary/2',kind:'correction',headline:'Shot saved',roomId:'room',sourceKey:proof.sourceKey,signature:'signed-ai',revision:0,text,evidence:[{transcript:proof,quote:text}],edited:false,withdrawn:false}};
 const nodes=n=>[n,...n.children.flatMap(nodes)];view.render([original,commentary]);
 const row=view.storyTarget(id);assert(row);assert.equal(row.dataset.heldCopy,'false','a one-sentence correction is shown, not folded away');assert(nodes(row).some(x=>x.textContent===text));assert(nodes(content).some(n=>n.textContent===text));assert(view.correctionTarget(proof.sourceKey,proof.id));
 view.setSharedPost('ai:'+id+':'+proof.sourceKey,()=>false);view.render([original,commentary]);assert(view.hasMatchedSharedPost());assert.equal(view.storyTarget(id),row);
 view.render([original]);assert.equal(view.storyTarget(id),undefined);
});

test('restoring a signed disclosure on document and nested scrolling keeps it open without playback',()=>{
 for(const nested of [false,true]){
  const f=fixture({nested}),post={...clip,value:{...clip.value,manifest:{sha256:'signed'},expiresAtMs:8000}};
  f.api.render([post]);const row=f.timeline.firstElementChild;
  const details=row.children[1].children.find(node=>node.tag==='details');
  assert.ok(details);details.open=true;f.reader=row;f.y=nested?100:-100;
  const saved=f.api.durableAnchor();
  assert.equal(saved.detailsOpen,true);
  details.open=false;
  if(nested)f.timeline.scrollTop+=24;else f.y+=24;
  assert.equal(f.api.restoreDurableAnchor(saved.post,'unrelated',saved.offset,true),undefined);
  assert.equal(details.open,false);
  assert.equal(f.api.restoreDurableAnchor(saved.post,saved.asset,saved.offset,true),true);
  assert.equal(details.open,true);assert.equal(f.actions,0);
 }
});

test('an Editor post links to the one clip whose signed position covers its cited words, and the link never starts playback',()=>{
 const f=fixture(),card={...clip,value:{...clip.value,roomId:'room',sourceKey:'source',signature:'clip-signature',manifest:{sha256:'hash'}}};
 const transcript={id:'cited',roomId:'room',sourceKey:'source',signature:'entry-signature',revision:0,text:'The referee points to the spot.',startMs:1200,endMs:2000};
 const post={key:'commentary:desk',type:'commentary',value:{id:'desk',version:'semk2-commentary/2',kind:'key-moment',headline:'Penalty given',significance:3,text:'The referee points to the spot.',model:'deepseek-flash',revision:0,edited:false,withdrawn:false,evidence:[{transcript,quote:'points to the spot'}]}};
 const pos=(kind,id)=>kind==='clip'?{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'clip-signature'},recordingId:'r',startMs:0,endMs:5000,uncertaintyMs:0}:{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'entry-signature'},recordingId:'r',startMs:1200,endMs:2000,uncertaintyMs:0};
 const nodes=n=>[n,...n.children.flatMap(nodes)],link=()=>nodes(f.timeline).find(n=>n.dataset.action==='moment-clip');
 f.api.setSocialFeed(true);f.api.render([card,post]);f.api.render([card,post]);assert.equal(link().hidden,true,'no position, no link');
 f.api.setFragmentPosition(pos);f.api.render([card,post]);f.api.render([card,post]);assert.equal(link().hidden,false);assert.equal(link().dataset.clipId,'one');
 const before=f.actions;for(const listener of link().listeners.get('click'))listener({});assert.equal(f.actions,before,'the link moves the reader; it does not play or fetch');
 const focused=f.doc.activeElement;assert(focused&&['play','get'].includes(focused.dataset.action));
 const second={...transcript,id:'other',signature:'other-signature',startMs:9000,endMs:9800};
 const mixed={...post,value:{...post.value,evidence:[...post.value.evidence,{transcript:second,quote:'points'}]}};
 f.api.setFragmentPosition((kind,id)=>kind==='transcript'&&id==='other'?{...pos(kind,id),subject:{kind,id,signature:'other-signature'},startMs:9000,endMs:9800}:pos(kind,id));f.api.render([card,mixed]);assert.equal(link().hidden,true,'one matching citation is not enough for a clip link');
 const cardRow=f.timeline.children.find(r=>r.dataset.entryType==='clip'),copy=nodes(cardRow).find(n=>n.className==='clip-editor-copy');assert(!copy||copy.hidden,'copy and link agree when another citation is elsewhere');
 f.api.setFragmentPosition((kind,id)=>kind==='transcript'?{...pos(kind,id),startMs:9000,endMs:9800}:pos(kind,id));f.api.render([card,post]);assert.equal(link().hidden,true,'words outside the clip interval are not linked');
});

test('Editor source details are available on demand and sharer edits hide the old headline',()=>{
 const f=fixture(),source={id:'speech',roomId:'room',sourceKey:'publisher',signature:'signed',revision:0,startMs:1200,endMs:2000,text:'The penalty is cancelled.'};
 const post={key:'commentary:desk',type:'commentary',value:{id:'desk',version:'semk2-commentary/2',kind:'correction',headline:'Correction',significance:3,text:source.text,model:'deepseek-flash',revision:0,edited:false,withdrawn:false,evidence:[{transcript:source,quote:source.text}]}};
 f.api.render([post]);const row=f.timeline.firstElementChild,nodes=n=>[n,...n.children.flatMap(nodes)],all=()=>nodes(row);
 const headline=all().find(n=>n.className==='card-headline'),details=all().find(n=>n.tag==='details');
 assert.equal(headline.hidden,false);assert.equal(headline.textContent,'Correction');assert.equal(details.open,undefined,'details start closed');
 assert(all().some(n=>n.textContent==='Correction'));assert(all().some(n=>n.textContent.startsWith('Room')));
 assert(details.children.some(n=>/Source offsets 1\.2–2\.0s/.test(n.textContent)));assert(!details.children.some(n=>!n.hidden&&/DeepSeek|\bAI\b/.test(n.textContent)));
 assert(nodes(details).some(n=>n.textContent==='“The penalty is cancelled.” — signed transcript'));
 const edited={...post,value:{...post.value,edited:true,text:'The sharer changed the account.'}};f.api.render([edited]);
 assert.equal(f.timeline.firstElementChild,row);assert.equal(headline.hidden,true);assert.equal(headline.textContent,'');assert(all().some(n=>n.textContent==='Live text'));assert(all().some(n=>/Edited by sharer/.test(n.textContent)));assert(all().some(n=>n.textContent==='The sharer changed the account.'));
 assert(nodes(details).some(n=>/quote does not verify the claim/.test(n.textContent)),'editing restores the excerpt caveat');
});


test('recap lookup finds only the matching visible post and does not move focus or scroll',()=>{
 const f=fixture(),source={id:'speech',roomId:'room',sourceKey:'publisher',signature:'signed',revision:0,startMs:1200,endMs:2000,text:'Correction: the penalty is cancelled.'};
 const post={key:'commentary:desk',type:'commentary',value:{id:'desk',version:'semk2-commentary/2',kind:'correction',headline:'Correction',significance:3,text:source.text,model:'deepseek-flash',revision:0,edited:false,withdrawn:false,evidence:[{transcript:source,quote:source.text}]}};
 f.api.render([message('other'),post]);f.input.focus();const before=f.calls,target=f.api.recapTarget('commentary:desk');
 assert.equal(target,f.timeline.children.find(n=>n.dataset.entryType==='commentary'));assert.equal(f.doc.activeElement,f.input);assert.equal(f.calls,before);
 assert.equal(f.api.recapTarget('commentary:missing'),undefined);target.hidden=true;assert.equal(f.api.recapTarget('commentary:desk'),undefined,'hidden target is not navigable');target.hidden=false;
 f.api.render([message('other'),post]);assert.equal(f.api.recapTarget('commentary:desk'),target,'normal rerenders preserve the target');assert.equal(f.doc.activeElement,f.input,'rerender does not steal focus');
});

test('an Editor post offers Share only where the app allows it, and a shared link selects exactly that signed post',()=>{
 const f=fixture(),id='E'.repeat(43),source='S'.repeat(43),heard={id:'heard',roomId:'room',sourceKey:source,signature:'s1',revision:0,text:'The referee points to the spot.',startMs:1200,endMs:2000};
 const value={id,version:'semk2-commentary/2',kind:'key-moment',headline:'Penalty given',significance:3,updated:false,text:'The referee points to the spot.',model:'deepseek-flash',revision:0,edited:false,withdrawn:false,sourceKey:source,evidence:[{transcript:heard,quote:'points to the spot'}]};
 const post={key:'commentary:'+id,type:'commentary',value},other={key:'commentary:other',type:'commentary',value:{...value,id:'F'.repeat(43),headline:'Play goes on'}};
 const nodes=n=>[n,...n.children.flatMap(nodes)],shares=()=>nodes(f.timeline).filter(n=>n.dataset.action==='share-editor'&&!n.hidden),card=key=>f.timeline.children.find(r=>r.dataset.entryType==='commentary'&&nodes(r).some(n=>n.textContent===key));
 f.api.render([post,other]);assert.equal(shares().length,0,'no Share without the app\'s permission');
 let opened;f.api.setShareEditor({allowed:e=>e.id===id,open:e=>{opened=e.id}});f.api.render([post,other]);assert.equal(shares().length,1);shares()[0].onclick();assert.equal(opened,id);
 f.api.setShareEditor({allowed:()=>false,open(){}});f.api.render([post,other]);assert.equal(shares().length,0);
 // A newcomer's link: wrong source key matches nothing; the right one marks that card only.
 f.api.setSharedPost(`ai:${id}:${'T'.repeat(43)}`,()=>false);f.api.render([post,other]);assert.equal(f.api.hasMatchedSharedPost(),false);
 f.api.setSharedPost(`ai:${id}:${source}`,()=>false);f.api.render([post,other]);assert.equal(f.api.hasMatchedSharedPost(),true);
 assert.equal(card('Penalty given').dataset.sharedPost,`ai:${id}:${source}`);assert.equal(card('Play goes on').dataset.sharedPost,undefined);
 // Withdrawn: not a destination, and the rest of the room still renders.
 f.api.setSharedPost(`ai:${id}:${source}`,()=>false);f.api.render([{...post,value:{...value,withdrawn:true,text:'',headline:''}},other]);assert.equal(f.api.hasMatchedSharedPost(),false);assert(card('Play goes on'));
});

test('source words are marked only for the exact excerpt ids and revisions a standing Editor post cites',()=>{
 const f=fixture(),source='S'.repeat(43),excerpt=(id,text,startMs,revision=0)=>({id,roomId:'room',sourceKey:source,signature:'sig-'+id+revision,revision,text,startMs,endMs:startMs+800});
 const cited=excerpt('cited','The referee points to the spot.',1200),skipped=excerpt('skipped','The crowd are on their feet.',400),after=excerpt('after','Play goes on.',5000),revised=excerpt('revised','It is a corner.',9000,1);
 const value={id:'E'.repeat(43),version:'semk2-commentary/2',kind:'key-moment',headline:'Penalty given',significance:3,updated:false,text:cited.text,model:'deepseek-flash',revision:0,edited:false,withdrawn:false,sourceKey:source,evidence:[{transcript:cited,quote:'points to the spot'},{transcript:{...revised,revision:0,text:'It is a corner kick.'},quote:'It is a corner'}]};
 const post={key:'commentary:e',type:'commentary',value},row=e=>({key:'transcript:'+e.id,type:'transcript',value:{members:[e]}}),items=[row(skipped),row(cited),row(after),row(revised)];
 const nodes=n=>[n,...n.children.flatMap(nodes)],card=e=>f.timeline.children.find(r=>r.dataset.entryType==='transcript'&&nodes(r).some(n=>n.dataset.transcriptId===e.id)),member=e=>nodes(card(e)).find(n=>n.dataset.transcriptId===e.id);
 f.api.render(items);for(const e of [skipped,cited,after,revised])assert.equal(card(e).dataset.cited,undefined,'no Editor post, no marks');
 f.api.render([...items,post]);
 assert.equal(card(cited).dataset.cited,'true');assert.equal(member(cited).dataset.cited,'true');assert.equal(member(cited).title,'Quoted in the room');
 assert.equal(card(skipped).dataset.cited,undefined,'earlier words the Editor skipped are not marked');assert.equal(card(after).dataset.cited,undefined);
 assert.equal(card(revised).dataset.cited,undefined,'the post cited revision 0; revision 1 of that excerpt is not what it cited');
 for(const e of [skipped,cited,after,revised]){assert.equal(card(e).hidden,false,'source words stay shown');assert.equal(card(e).style.opacity??'','','never dimmed')}
 // Marking does not replace nodes: the same elements, so focus and position survive.
 const before=member(cited),focus=nodes(card(after)).find(n=>n.tabIndex===-1||n.tag==='button');f.doc.activeElement=focus;f.api.render([...items,post]);assert.equal(member(cited),before);assert.equal(f.doc.activeElement,focus);
 // A separately signed conflicting version can have the very same id and revision.
 const conflict={...cited,text:'A different decision.',signature:'different-signed-words'};
 f.api.render([row(conflict),post]);assert.equal(member(conflict).dataset.cited,undefined);
 f.api.render([...items,{...post,value:{...value,version:'semk2-commentary/1'}}]);assert.equal(member(cited).dataset.cited,undefined);
 // A withdrawn post cites nothing; the marks go and the words remain.
 f.api.render([...items,{...post,value:{...value,withdrawn:true,text:'',headline:''}}]);assert.equal(card(cited).dataset.cited,undefined);assert.equal(member(cited).dataset.cited,undefined);assert.equal(card(cited).hidden,false);
 // Two excerpts in one passage: the passage is marked, the uncited excerpt inside it is not.
 const g=fixture(),joined={key:'transcript:joined',type:'transcript',value:{members:[skipped,cited]}};g.api.render([joined,post]);
 const all=n=>[n,...n.children.flatMap(all)],m=id=>all(g.timeline).find(n=>n.dataset.transcriptId===id);assert.equal(m('cited').dataset.cited,'true');assert.equal(m('skipped').dataset.cited,undefined);
});

test('the Editor\'s copy is the text of the feed: read transcript folds to source words, the clip carries the post, and the score stands on its own line',()=>{
 const card={...clip,value:{...clip.value,caption:'Recorded moment · about 2026-11-17T13:57:00Z · partial context',roomId:'room',sourceKey:'source',signature:'clip-signature',manifest:{sha256:'hash'}}};
 let description;const f=fixture({clipState:()=>({local:true,available:1,busy:false,description})});
 const excerpt=(id,text,startMs)=>({id,roomId:'room',sourceKey:'source',signature:'sig-'+id,revision:0,text,startMs,endMs:startMs+800});
 const before=excerpt('before','The defender stops the attack. The ball rolls away.',200),cited=excerpt('cited','The referee points to the spot. The players wait nearby.',1200),after=excerpt('after','Play goes on now. The home side keeps possession.',9000);
 const copy='The referee points to the spot after a tangle in the area. The home side have a penalty and the speakers think it is the right call.',line=' Score on screen: ESP 0–0 ENG (8:42).';
 const value={id:'desk',version:'semk2-commentary/2',kind:'key-moment',headline:'Penalty given',significance:3,updated:false,text:copy+line,model:'deepseek-flash',revision:0,edited:false,withdrawn:false,sourceKey:'source',roomId:'room',evidence:[{transcript:cited,quote:'points to the spot'}]};
 const post={key:'commentary:desk',type:'commentary',value},row=e=>({key:'transcript:'+e.id,type:'transcript',value:{members:[e]}});
 const pos=(kind,id)=>kind==='clip'?{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'clip-signature'},recordingId:'r',startMs:0,endMs:5000,uncertaintyMs:0}:{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'sig-'+id},recordingId:'r',startMs:1200,endMs:2000,uncertaintyMs:0};
 const nodes=n=>[n,...n.children.flatMap(nodes)],tr=e=>f.timeline.children.find(r=>r.dataset.entryType==='transcript'&&nodes(r).some(n=>n.dataset.transcriptId===e.id)),prose=e=>nodes(tr(e)).find(n=>n.className==='card-body').children[0];
 const items=[row(before),row(cited),card,post,row(after)];
 f.api.setSocialFeed(true);f.api.setFragmentPosition(pos);f.api.render(items.filter(i=>i!==post));
 for(const e of [before,cited,after]){assert.equal(tr(e).dataset.deskRead,undefined);assert.equal(prose(e).hidden,false,'with no Editor post the transcript is the text')}
 f.api.render(items);f.api.render(items);
 // Source words at or before the last cited passage fold away; later words the Editor has not reached stay readable.
 assert.equal(tr(cited).dataset.deskRead,'true');assert.equal(prose(cited).hidden,true);assert.equal(tr(before).dataset.deskRead,undefined,'uncited words remain visible');assert.equal(prose(before).hidden,false);
 assert.equal(tr(after).dataset.deskRead,undefined);assert.equal(prose(after).hidden,false);
 assert.equal(tr(cited).hidden,false,'folded, not removed');assert(!nodes(tr(cited)).some(n=>!n.hidden&&/written up by the Editor/i.test(n.textContent)));assert(nodes(tr(cited)).some(n=>n.textContent==='Read the source words'));assert(nodes(tr(cited)).some(n=>n.dataset.transcriptId==='cited'),'the excerpt is still there to open');assert(nodes(tr(cited)).some(n=>/Transcript/.test(n.textContent)),'opened source details retain the automatic transcript warning');
 // The post: copy without the score sentence, score on its own line.
 const editor=f.timeline.children.find(r=>r.dataset.entryType==='commentary');assert(nodes(editor).some(n=>n.textContent===copy));assert(!nodes(editor).some(n=>n.className==='card-body'&&n.textContent.includes('Score on screen')));
 const score=nodes(editor).find(n=>n.className==='score-line');assert.equal(score.textContent,'Screen: ESP 0–0 ENG · 8:42');assert.equal(score.hidden,false);
 const screenNotice=nodes(editor).find(n=>n.dataset.screenObservation==='true');
 assert(screenNotice&&!screenNotice.hidden);assert.equal(screenNotice.parentElement.tag,'details');
 assert.match(screenNotice.textContent,/This sentence describes a screen observation, which may be wrong or from a replay/);
 assert.match(screenNotice.textContent,/Labels retain the sentence's order/);assert.doesNotMatch(screenNotice.textContent,/automatic|detected|verified|current score|home|away/iu);
 // The clip: the same copy as its text, labelled as AI.
 const clipRow=f.timeline.children.find(r=>r.dataset.entryType==='clip'),clipCopy=nodes(clipRow).find(n=>n.className==='clip-editor-copy');assert(clipCopy&&!clipCopy.hidden);assert.equal(clipCopy.dataset.editorPost,'desk');
 assert.deepEqual(clipCopy.children.map(n=>n.textContent),['Penalty given','',copy,'']);
 // A new signed score sentence keeps its exact labels in the post and its source-linked clip.
 const longLine=' At 12:34 UTC the scoreboard showed IRE 0–2 POR with 65:43 on screen.';
 f.api.render(items.map(i=>i===post?{...post,value:{...value,text:copy+longLine}}:i));
 assert(nodes(editor).some(n=>n.className==='card-body'&&n.textContent===copy+longLine),'current score prose remains part of the signed post display');
 assert.equal(score.hidden,true,'a legacy score label cannot remain after updating to current prose');
 assert.deepEqual(clipCopy.children.map(n=>n.textContent),['Penalty given','',copy+longLine,'']);
 assert.equal(clipCopy.dataset.editorPost,'desk','the displayed prose still belongs to the same source-linked post');
 assert.match(screenNotice.textContent,/IRE 0–2 POR · 65:43 · 12:34 UTC/);
 const clipScreenNotice=nodes(clipRow).find(n=>n.dataset.screenObservation==='true');assert(clipScreenNotice&&!clipScreenNotice.hidden);assert.equal(clipScreenNotice.parentElement.tag,'details');assert.equal(clipScreenNotice.textContent,screenNotice.textContent);
 f.api.render(items);assert.equal(score.textContent,'Screen: ESP 0–0 ENG · 8:42');assert.equal(score.hidden,false,'old signed data still displays after a newer sentence');
 // The same card receives its signed audio transcript after its Editor post.
 const systemWords=/From the shared screen|available in details|possible moment/;
 assert(!nodes(clipRow).some(n=>systemWords.test(n.textContent)),'a clip with nothing to say carries no caption');
 const words='The referee points to the spot and gives the penalty.';
 description={type:'clip-audio-transcript',roomId:'room',sourceKey:'source',clipId:card.value.clipId,manifestSha256:'hash',durationMs:card.value.durationMs,signature:'signed-sample',text:words,evidence:[{transcript:{text:words,sampleStartMs:0,sampleEndMs:3000}}]};
 f.api.render(items);assert(nodes(clipRow).some(n=>n.textContent.includes(words)),'the words from the clip are kept with it');assert(!nodes(clipRow).some(n=>systemWords.test(n.textContent)));
 description=undefined;f.api.render(items);assert(!nodes(clipRow).some(n=>systemWords.test(n.textContent)));

 // The host's edit must never keep the AI's superseded headline beside the new words.
 f.api.render(items.map(i=>i===post?{...post,value:{...value,edited:true,text:'The sharer changed the account.'}}:i));
 assert.equal(screenNotice.hidden,true);assert.equal(clipScreenNotice.hidden,true,'superseded screen observations do not remain under an edited post');
 assert.equal(clipCopy.children[0].hidden,true);assert.equal(clipCopy.children[0].textContent,'');assert.equal(clipCopy.children[2].textContent,'The sharer changed the account.');assert.match(clipCopy.children[3].textContent,/Edited by the sharer/);
 f.api.render(items);assert.equal(clipCopy.children[0].textContent,'Penalty given');
 // Editing a sentence that happens to have the old app suffix cannot claim automatic observation provenance.
 f.api.render(items.map(i=>i===post?{...post,value:{...value,edited:true,text:copy+longLine}}:i));
 assert.equal(screenNotice.hidden,true);assert.equal(clipScreenNotice.hidden,true);
 // Withdrawn: the clip loses the copy and the source words come back as text.
 f.api.render(items.map(i=>i===post?{...post,value:{...value,withdrawn:true,text:'',headline:''}}:i));
 assert.equal(screenNotice.hidden,true);assert.equal(clipScreenNotice.hidden,true);
 assert(!nodes(clipRow).includes(clipCopy),'withdrawn Editor copy is removed from the clip');assert.equal(tr(cited).dataset.deskRead,undefined);assert.equal(prose(cited).hidden,false);assert.equal(prose(before).hidden,false);
});

test('a scoreboard-shaped model sentence does not establish automatic reading provenance',()=>{
 const f=fixture(),text='The visitors win a corner. At 12:34 UTC the scoreboard showed IRE 0–2 POR with 65:43 on screen.';
 // This rendering fixture has no capture, OCR engine or reading state. Even an unedited signed post's wording alone cannot authenticate an OCR origin.
 const post={key:'commentary:model-board',type:'commentary',value:{id:'model-board',version:'semk2-commentary/2',kind:'update',headline:'A corner',significance:2,text,signature:'signed-post',edited:false,withdrawn:false,revision:0,evidence:[{quote:'A corner.',transcript:{id:'speech',revision:0,text:'A corner.',startMs:0,endMs:1000}}]}};
 f.api.render([post]);
 const nodes=n=>[n,...n.children.flatMap(nodes)],all=nodes(f.timeline),notice=all.find(n=>n.dataset.screenObservation==='true');
 assert(notice&&!notice.hidden);assert.match(notice.textContent,/This sentence describes a screen observation/);
 assert.match(notice.textContent,/may be wrong or from a replay/);assert.doesNotMatch(notice.textContent,/automatic|detected|verified|confirmed/iu);
 assert(all.some(n=>n.className==='card-body'&&n.textContent===text),'the exact received sentence remains visible without an invented origin');
});

test('position snapshot is lazy, built once per render and refreshed across renders',()=>{
 const f=fixture(),api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),()=>{});let snapshots=0,lookups=0;
 api.setSocialFeed(true);api.setFragmentPositionSnapshot(()=>{snapshots++;return()=>{lookups++;return undefined}});
 api.render([]);assert.equal(snapshots,0,'no clip position needed');api.render([clip]);assert.equal(snapshots,1);assert(lookups>0);api.render([clip]);assert.equal(snapshots,2,'new render takes a fresh snapshot');
});

test('nested renders use distinct position snapshots and restore the outer snapshot',()=>{
 const f=fixture(),api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),()=>{});let snapshots=0,nested=false;const seen=[];
 api.setSocialFeed(true);api.setFragmentPositionSnapshot(()=>{const number=++snapshots;if(!nested){nested=true;api.render([{...clip,value:{...clip.value,clipId:'nested'},key:'clip:nested'}])}return(kind,id)=>{seen.push({number,kind,id});return undefined}});
 api.render([clip]);assert.equal(snapshots,2);assert(seen.some(x=>x.number===2&&x.id==='nested'));assert(seen.some(x=>x.number===1&&x.id===clip.value.clipId));
});

test('open source quotes keep their nodes as posts arrive and reflect revised evidence in time order',()=>{
 const f=fixture();
 const evidence=(quote,startMs)=>({quote,transcript:{id:quote,revision:0,startMs,endMs:startMs+1000}});
 const first=evidence('First words',1000),second=evidence('Second words',2000);
 const post={key:'commentary:demo',type:'commentary',value:{id:'demo',text:'The match continues.',evidence:[second,first]}};
 f.api.render([post]);
 const details=f.timeline.firstElementChild.children.find(node=>node.tag==='details');
 const quotes=details.lastElementChild;
 const [a,b]=quotes.children;
 assert.match(a.textContent,/“First words”/);
 assert.match(b.textContent,/“Second words”/);
 details.open=true;
 f.api.render([post,message('new')]);
 assert.deepEqual(quotes.children,[a,b]);
 assert.equal(details.open,true);
 const amended={...post,value:{...post.value,evidence:[evidence('Revised words',3000),second]}};
 f.api.render([amended]);
 assert.equal(quotes.children[0],a);
 assert.equal(quotes.children[1],b);
 assert.match(a.textContent,/“Second words”/);
 assert.match(b.textContent,/“Revised words”/);
 f.api.render([{...post,value:{...post.value,evidence:[first]}}]);
 assert.deepEqual(quotes.children,[a]);
 assert.equal(b.parentElement,null);
 assert.match(a.textContent,/“First words”/);
});

test('clip controls read current peer state once per row and refresh their local time on each render',()=>{
 const f=fixture(),reads=[];
 let local=false;
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,id=>{reads.push(id);return {local,available:1,busy:false}},()=>{});
 const items=['one','two'].map((id,i)=>({key:'clip:'+id,type:'clip',value:{...clip.value,clipId:id,issuedAtMs:Date.UTC(2026,10,16,12,1,i)}}));
 const playButtons=()=>f.timeline.children.map(row=>row.children.flatMap(function walk(el){return [el,...el.children.flatMap(walk)]}).find(el=>el.dataset.action==='play'));
 const zone=process.env.TZ;
 try{
  process.env.TZ='UTC';api.setSocialFeed(true);api.render(items);
  assert.deepEqual(reads.sort(),['one','two']);
  const buttons=playButtons(),labels=buttons.map(b=>b.getAttribute('aria-label'));
  assert(buttons.every(b=>b.hidden));
  local=true;process.env.TZ='America/New_York';reads.length=0;
  api.render(items);
  assert.deepEqual(reads.sort(),['one','two']);
  assert(buttons.every(b=>!b.hidden));
  for(const [i,b] of buttons.entries()){
   assert.equal(b,playButtons()[i]);
   assert.notEqual(b.getAttribute('aria-label'),labels[i]);
  }
 }finally{if(zone===undefined)delete process.env.TZ;else process.env.TZ=zone}
});

test('the score on a highlight survives the arrival and withdrawal of a related Editor post',()=>{
 const f=fixture({});
 const identity={roomId:'room',sourceKey:'source'};
 const scoreClip={...clip,value:{...clip.value,...identity,signature:'clip-sig',caption:'Score: LIL RED 1-2>2-2'}};
 const transcript={...identity,id:'speech',signature:'speech-sig',revision:0,startMs:1000,endMs:2000,text:'The ball stays in play. The defender clears it away.'};
 const input={key:'transcript:speech',type:'transcript',value:{members:[transcript]}};
 const post={key:'commentary:desk',type:'commentary',value:{...identity,id:'desk',version:'semk2-commentary/2',kind:'key-moment',
  headline:'Play continues',text:'The ball stays in play. The defender clears it away.',significance:3,updated:false,revision:0,edited:false,withdrawn:false,
  evidence:[{transcript,quote:'stays in play'}]}};
 f.api.setSocialFeed(true);
 f.api.setFragmentPosition((kind,id)=>({...identity,subject:{kind,id,signature:kind==='clip'?'clip-sig':'speech-sig'},
  recordingId:'one',startMs:kind==='clip'?0:1000,endMs:kind==='clip'?3000:2000,uncertaintyMs:0}));
 const nodes=n=>[n,...n.children.flatMap(nodes)];
 let firstRow;
 for(const items of [[input,scoreClip],[input,scoreClip,post],[input,scoreClip,{...post,value:{...post.value,withdrawn:true}}]]){
  f.api.render(items);
  const row=f.timeline.children.find(r=>r.dataset.entryType==='clip');
  if(firstRow)assert.equal(row,firstRow);
  firstRow=row;
  const outcome=nodes(row).find(n=>n.textContent==='The scoreboard showed LIL 2–2 RED.');
  assert(outcome && !outcome.hidden);
  const copy=nodes(row).find(n=>n.className==='clip-editor-copy');
  if(items.includes(post))assert(copy && !copy.hidden && copy.dataset.editorPost==='desk');
  else assert(!copy || copy.hidden);
 }
});

test('social narrative holds a thin signed transcript and preserves its correction control',()=>{
 const f=fixture({correctTranscript:()=>{}}),pending=new f.Element('details'),content=new f.Element('div');pending.id='transcript-pending';content.id='transcript-pending-content';pending.append(content);f.timeline.parentElement.append(pending);f.api.setSocialFeed(true);
 const entry={id:'thin',roomId:'room',sourceKey:'source',signature:'signed',revision:0,startMs:0,endMs:1000,text:'A cross from the right.'};
 f.api.render([{key:'transcript:thin',type:'transcript',value:{members:[entry]}}]);
 const nodes=n=>[n,...n.children.flatMap(nodes)];assert(!nodes(f.timeline).some(n=>n.dataset.entryType==='transcript'&&!n.hidden));assert(nodes(content).some(n=>n.textContent===entry.text));assert(nodes(content).some(n=>n.dataset.action==='correct-transcript'));
});


test('a readable transcript paragraph stays visible while the next sentence is unfinished',()=>{
 const f=fixture();f.api.setSocialFeed(true);
 const entry={id:'para',roomId:'room',sourceKey:'source',signature:'signed',revision:0,startMs:0,endMs:1000,text:'The home side wins the ball. A cross reaches the far post. The keeper then'};
 f.api.render([{key:'transcript:para',type:'transcript',value:{members:[entry]}}]);
 const row=f.timeline.children.find(n=>n.dataset.entryType==='transcript');
 assert(row&&!row.hidden);
});

test('an automatic video carries programme words while Get waits and after arrival, until the evidence changes',()=>{
 let local=false;
 const f=fixture({clipState:()=>({local,available:1,busy:false})});
 f.api.setSocialFeed(true);
 const identity={roomId:'room',sourceKey:'source'};
 const card={...clip,value:{...clip.value,...identity,signature:'video',
  caption:'Recorded moment · about 2026-11-17T13:57:00Z · Audio suggests a possible moment · partial context'}};
 const entry={...identity,id:'speech',signature:'words',revision:0,startMs:1200,endMs:2500,
  text:'The goalkeeper palms the shot away. The defender clears the loose ball.'};
 const passage={key:'transcript:speech',type:'transcript',value:{members:[entry]}};
 let recording='r';
 f.api.setFragmentPosition((kind,id)=>({...identity,subject:{kind,id,signature:kind==='clip'?'video':'words'},
  recordingId:kind==='clip'?'r':recording,startMs:kind==='clip'?0:1200,endMs:kind==='clip'?10000:2500,uncertaintyMs:30}));
 const nodes=n=>[n,...n.children.flatMap(nodes)];
 const render=(row=passage,video=card)=>{
  f.api.render([video,row]);
  return f.timeline.children.find(r=>r.dataset.entryType==='clip');
 };
 const initial=render();
 const summary=nodes(initial).find(n=>n.textContent===entry.text&&n.tag==='p');
 assert(summary && !summary.hidden);
 assert.equal(initial.dataset.postFormat,'text');
 assert(nodes(initial).some(n=>n.tag==='button'&&!n.hidden&&n.textContent==='Get video'));
 local=true;
 assert.equal(render(),initial);
 assert.equal(summary.textContent,entry.text);
 recording='different';
 render();
 assert.equal(summary.textContent,'');
 recording='r';
 render({...passage,value:{members:[{...entry,text:'A revised statement awaits a new signed time.',signature:'new-signature',revision:1}]}});
 assert.equal(summary.textContent,'');
 render(passage,{...card,value:{...card.value,caption:'The goalkeeper warms up'}});
 assert.equal(summary.textContent,'The goalkeeper warms up');
 assert.equal(f.actions,0);
});

test('signed dialogue cards display source order, including same-clock late join upgrades and short questions',()=>{
 const f=fixture(),view=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),()=>{},undefined,()=>false,undefined,()=> 'current');view.setSocialFeed(true);
 const parts=['Where are they?','I kept the letters.','Here.'];
 const make=(index,modern=true,group='g')=>{const text=parts[index],proof={id:'s'+index,roomId:'room',sourceKey:'source',signature:'proof',revision:0,startMs:index*1000,endMs:index*1000+900,text};return {key:'commentary:'+group+index,type:'commentary',value:{id:group+index,version:modern?'semk2-commentary/4':'semk2-commentary/2',...(modern?{dialogue:{id:group,index,total:3}}:{}),kind:'quote',headline:'From the scene',significance:1,updated:false,roomId:'room',sourceKey:'source',signature:'signed',revision:0,text,evidence:[{transcript:proof,quote:text}],edited:false,withdrawn:false,receivedAtMs:1000}}};
 const modern=parts.map((_,i)=>make(i)),old=parts.map((_,i)=>make(i,false));
 view.render(old);assert.deepEqual(f.timeline.children.map(n=>[0,1,2].find(i=>view.storyTarget('g'+i)===n)).map(i=>'g'+i),['g2','g1','g0']);
 view.render(modern);assert.deepEqual(f.timeline.children.map(n=>[0,1,2].find(i=>view.storyTarget('g'+i)===n)).map(i=>'g'+i),['g0','g1','g2']);
 for(const i of [0,1,2]){const row=view.storyTarget('g'+i);assert.equal(row.dataset.heldCopy,'false');assert(descendants(row).some(n=>n.textContent===parts[i]));}
 const late=fixture(),second=createTimelineView(late.timeline,new late.Element(),late.latest,()=>({local:true,available:1,busy:false}),()=>{},undefined,()=>false,undefined,()=> 'current');second.setSocialFeed(true);second.render([modern[2],modern[0],modern[1]]);assert.deepEqual(late.timeline.children.map(n=>[0,1,2].find(i=>second.storyTarget('g'+i)===n)).map(i=>'g'+i),['g0','g1','g2']);
});

test('source-signed drama narrative renders the captured complete sentences; football and incomplete copy stay held',()=>{
 const f=fixture();let proofState='current';const view=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),()=>{},undefined,()=>false,undefined,()=>proofState);view.setSocialFeed(true);
 const texts=["Ten minutes is enough for them, since they're only one, and then they urge someone to go.",'One speaker tells Celia they must follow their passion, saying they want to be awesome in space while Celia has robotics.'];
 const make=(text,i,drama=true)=>{const proof={id:'s'+i,roomId:'room',sourceKey:'source',signature:'proof',revision:0,startMs:i*1000,endMs:i*1000+900,text:'A signed source excerpt.'};return {key:'commentary:p'+i,type:'commentary',value:{id:'p'+i,version:drama?'semk2-commentary/4':'semk2-commentary/2',...(drama?{profile:'drama'}:{}),kind:'update',headline:'From the scene',significance:1,updated:false,roomId:'room',sourceKey:'source',signature:'signed',revision:0,text,evidence:[{transcript:proof,quote:proof.text}],edited:false,withdrawn:false}}};
 const items=texts.map((t,i)=>make(t,i));view.render(items);for(let i=0;i<2;i++){const row=view.storyTarget('p'+i);assert.equal(row.dataset.heldCopy,'false');assert(descendants(row).some(n=>n.textContent===texts[i]));}
 const row=id=>f.timeline.children.find(r=>r.dataset.commentaryId===id||descendants(r).some(n=>n.dataset?.commentaryId===id));
 view.render([make(texts[0],0,false),make('Because the voice is',1)]);assert.equal(view.storyTarget('p0'),undefined,'copy that is not fit to read is not shown to the room');assert.equal(view.storyTarget('p1'),undefined);
 proofState='stale';view.render(items);assert.equal(view.storyTarget('p0'),undefined,'an out-of-date post is not shown to the room either');
});

test('held commentary remains available to its author without hiding readable source words or offering a dead share link',()=>{
 const id='E'.repeat(43), sourceKey='S'.repeat(43), otherKey='T'.repeat(43);
 const speech='The referee points to the spot. Both teams wait for the restart.';
 const proof={id:'speech',roomId:'room',sourceKey,signature:'signed speech',revision:0,startMs:1200,endMs:2000,text:speech};
 const held={id,roomId:'room',sourceKey,signature:'signed post',revision:0,version:'semk2-commentary/2',kind:'update',
  headline:'At the spot',significance:1,text:'Because the referee is',edited:false,withdrawn:false,evidence:[{transcript:proof,quote:speech}]};
 const post={key:'commentary:'+id,type:'commentary',value:held};
 const transcript={key:'transcript:speech',type:'transcript',value:{members:[proof]}};
 const foreign={...post,key:'commentary:other',value:{...held,id:'other',sourceKey:otherKey}};
 let viewerSource=sourceKey, proofState='current', opens=0;
 const f=fixture();
 const api=createTimelineView(f.timeline,new f.Element(),f.latest,()=>({local:true,available:1,busy:false}),
  ()=>{},undefined,entry=>!!entry&&entry.sourceKey===viewerSource,undefined,()=>proofState);
 api.setShareEditor({allowed:()=>true,open:()=>{opens++}});
 api.setSocialFeed(true);
 api.render([post,transcript,foreign]);
 const row=api.storyTarget(id);
 assert(row);
 assert(descendants(row).some(n=>n.textContent==='Not shown to the room'));
 assert(descendants(row).some(n=>!n.hidden&&n.textContent==='Edit'));
 assert.equal(api.storyTarget('other'),undefined,'another source cannot review or amend the held post');
 assert.equal(descendants(row).find(n=>n.dataset.action==='share-editor'),undefined);

 viewerSource=undefined;
 api.setSharedPost(`ai:${id}:${sourceKey}`,()=>false);
 api.render([post,transcript]);
 assert.equal(api.hasMatchedSharedPost(),false);
 assert.equal(api.storyTarget(id),undefined);
 const sourceRow=api.recapTarget(transcript.key);
 assert(sourceRow);
 assert.equal(sourceRow.dataset.deskRead,undefined);
 const prose=descendants(sourceRow).find(n=>n.className==='card-body').children[0];
 assert.equal(prose.hidden,false);

 viewerSource=sourceKey;
 const corrected={...post,value:{...held,text:speech}};
 api.render([corrected,transcript]);
 const share=descendants(api.storyTarget(id)).find(n=>n.dataset.action==='share-editor');
 assert.equal(share.hidden,false);
 share.onclick();
 assert.equal(opens,1);
 proofState='stale';
 share.onclick();
 assert.equal(opens,1,'the offer is rechecked before it can open');
 proofState='current';
 viewerSource=undefined;
 api.render([corrected,transcript]);
 assert.equal(api.hasMatchedSharedPost(),true);
 descendants(api.storyTarget(id)).find(n=>n.tag==='summary').focus();
 proofState='stale';
 api.render([corrected,transcript]);
 assert.equal(api.hasMatchedSharedPost(),false);
 assert.equal(f.doc.activeElement,f.latest,'focus leaves a newly hidden card');
});
