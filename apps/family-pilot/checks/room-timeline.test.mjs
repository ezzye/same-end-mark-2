import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {createRoomTimeline} from './src/room-timeline';export {createTimelineView} from './src/timeline-view';export {createRoomFeed} from './src/room-feed';export {sharedClipTime} from './src/clip-presentation';export {createDirectorScroll} from './src/director-scroll';export {createStreamScrollIntent} from './src/stream-scroll-intent';",resolveDir:process.cwd(),sourcefile:'timeline-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});const {createRoomTimeline,createTimelineView,createRoomFeed,sharedClipTime,createDirectorScroll,createStreamScrollIntent}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
const text=(id,body='message')=>({id,name:'',text:body,role:'viewer',own:false,recipients:[],queued:[],accepted:[]});
const clip=id=>({clipId:id,caption:'clip',durationMs:2000,totalBytes:1024});
const bound=(card,text)=>({clipId:card.clipId,roomId:card.roomId,sourceKey:card.sourceKey,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,signature:'signed',text,evidence:[{transcript:{sampleStartMs:0,sampleEndMs:1000}}]});
test('local accepted order separates peers with identical wire IDs and clip keys',()=>{const m=createRoomTimeline(),a=text('same'),b=text('same'),c=clip('same');assert(m.addText(a));assert(m.addClip(c));assert(m.addText(b));assert.equal(m.addText(a),false);assert.equal(m.addClip(c),false);const list=m.reconcile([a,b],[c]);assert.deepEqual(list.map(x=>x.type),['text','clip','text']);assert.equal(new Set(list.map(x=>x.key)).size,3)});
test('eviction and expiry prune local ordering; clear prevents cross-room history',()=>{const m=createRoomTimeline(),a=text('a'),b=text('b'),c=clip('c');m.addText(a);m.addClip(c);m.addText(b);assert.deepEqual(m.reconcile([b],[]).map(x=>x.value),[b]);m.clear();assert.deepEqual(m.reconcile([],[]),[]);const n=text('new');m.addText(n);assert.deepEqual(m.reconcile([n],[]).map(x=>x.value),[n])});
test('feed insertion fires only for accepted text, including same UUID from different peers',()=>{const accepted=[],feed=createRoomFeed(()=>true,()=>{},()=>1000,e=>accepted.push(e)),id='12345678-1234-1234-1234-123456789abc',message=JSON.stringify({type:'text',id,name:'',text:'hello'});feed.receive('p1','viewer',message);feed.receive('p1','viewer',message);feed.receive('p2','viewer',message);feed.receive('p1','viewer',JSON.stringify({type:'ack',id}));assert.equal(accepted.length,2);assert.equal(feed.entries.length,2);assert.notEqual(accepted[0],accepted[1])});
test('feed limit emits 201 insertions but retains only newest 200',()=>{let now=0;const accepted=[],feed=createRoomFeed(()=>true,()=>{},()=>{now+=1000;return now},e=>accepted.push(e));for(let i=0;i<201;i++){const id=`00000000-0000-0000-0000-${String(i).padStart(12,'0')}`;feed.receive('p','viewer',JSON.stringify({type:'text',id,name:'',text:'hello'}))}assert.equal(accepted.length,201);assert.equal(feed.entries.length,200);assert.equal(feed.entries.includes(accepted[0]),false)});
class Node {constructor(tag='div'){this.tag=tag;this.children=[];this.parent=null;this.dataset={};this.attrs={};this.textContent='';this.style={};this.scrollTop=0;this.clientHeight=80;this._listeners={};const classes=new Set();this.classList={contains:name=>classes.has(name),add:(...names)=>names.forEach(name=>classes.add(name)),remove:(...names)=>names.forEach(name=>classes.delete(name)),toggle:(name,force)=>{const present=force===undefined?!classes.has(name):Boolean(force);if(present)classes.add(name);else classes.delete(name);return present}};}append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n)}}replaceChildren(...nodes){for(const child of [...this.children])child.remove();this.append(...nodes)}insertBefore(node,ref){node.remove();const index=this.children.indexOf(ref);if(index<0)return this.append(node);node.parent=this;this.children.splice(index,0,node)}after(node){this.afterNode=node;node.parent=new Node('root');node.parent.children.push(node)}get parentElement(){return this.parent}remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}addEventListener(k,fn){this._listeners[k]=fn}click(){this._listeners.click?.()}focus(){document.activeElement=this}contains(n){return n===this||this.children.some(x=>x.contains(n))}get isConnected(){return this.tag==='ol'||!!this.parent}get scrollHeight(){return this.children.length*40}getBoundingClientRect(){if(this.tag==='ol')return {top:0,bottom:80,height:80};const root=this.parent;if(root?.tag==='ol'){const top=root.children.indexOf(this)*40-root.scrollTop;return {top,bottom:top+40,height:40}}return {top:0,bottom:0,left:0,right:0,width:0,height:0}}}
function find(node,predicate){if(predicate(node))return node;for(const child of node.children){const found=find(child,predicate);if(found)return found}}
const action=(node,name)=>find(node,n=>n.dataset.action===name);
const rowOf=(container,type,id)=>container.children.find(row=>row.dataset.entryType===type&&(id===undefined||row.dataset.clipId===id||row.dataset.parentClipId===id));
function viewFixture(){globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),announcement=new Node(),latest=new Node('button'),calls=[],status={available:1,local:false,busy:false};return {container,announcement,latest,calls,status,view:createTimelineView(container,announcement,latest,()=>status,(id,action)=>calls.push([id,action]))}}
test('an independently signed programme photo needs a native image and targets only its own signed reference',()=>{
 const f=viewFixture(), model=createRoomTimeline(), stream=new Node('section');stream.append(f.container);
 const now=Date.now(), card={stillId:'P'.repeat(43),sourceKey:'S'.repeat(43),capturedAtMs:now,issuedAtMs:now,expiresAtMs:now+60000,
  caption:'Pressure builds on the touchline.\nThe players wait for the restart.',width:32,height:18,signature:'signed'};
 const older={...card,stillId:'O'.repeat(43),capturedAtMs:now-1000};
 const chat=text('after','Newer room message'), requested=[], shared=[];
 const pictures=new Map(), states=new Map([[card.stillId,'offered']]);let lease=false;
 f.view.setProgrammeStills({picture:id=>pictures.get(id),state:id=>states.get(id)||'unavailable',request:id=>requested.push(id),
  rejectPicture(){},share:{allowed:()=>lease,open:photo=>shared.push(photo)}});
 f.view.setSocialFeed(true);
 model.addProgrammeStill(card);model.addText(chat);model.addProgrammeStill(older);
 assert.equal(model.addProgrammeStill(card),false);
 const reconcile=(photos=[card,older])=>model.reconcile([chat],[],[],[],[],[],[],[],photos);
 const items=reconcile();
 f.view.render(items);
 const row=f.container.children.find(node=>node.dataset.stillId===card.stillId), image=find(row,node=>node.tag==='img');
 const recovery=find(stream,node=>node.dataset.programmeStillRecovery!==undefined);
 assert.equal(row.hidden,true);
 assert.equal(recovery.hidden,false);
 action(recovery,'get-programme-still').onclick();
 assert.deepEqual(requested,[card.stillId]);
 assert.equal(find(row,node=>node.tag==='figcaption').textContent,'');
 pictures.set(card.stillId,{card,url:'blob:one-photo',blob:new Blob()});states.set(card.stillId,'ready');
 f.view.render(items);
 assert.equal(row.hidden,true,'object URL without matching native decode is insufficient');
 Object.assign(image,{complete:true,naturalWidth:32,naturalHeight:18});
 const share=action(row,'share-programme-still');
 const wrongRef=`still:${card.stillId}:${'X'.repeat(43)}`, exactRef=`still:${card.stillId}:${card.sourceKey}`;
 f.view.setSharedPost(wrongRef,()=>true);
 assert.equal(f.view.hasMatchedSharedPost(),false);
 f.view.setSharedPost(exactRef,()=>true);
 assert.equal(f.view.hasMatchedSharedPost(),true);
 assert.equal(row.hidden,false);
 assert.equal(row.dataset.sharedPost,exactRef);
 assert.equal(row.dataset.parentClipId,undefined);
 assert.equal(recovery.hidden,true);
 assert.equal(find(row,node=>node.tag==='figcaption').textContent,card.caption);
 assert.deepEqual(f.container.children.filter(node=>!node.hidden).map(node=>node.dataset.entryType),['text','programme-still']);
 assert.equal(share.hidden,true);
 lease=true;f.view.render(items);share.onclick();assert.deepEqual(shared,[card]);
 f.view.render(reconcile([older]));assert.equal(f.view.hasMatchedSharedPost(),false);assert.equal(row.isConnected,false);
 f.view.clear();
});
test('keyed updates keep focus and buttons while guarding disabled actions',()=>{const f=viewFixture(),m=createRoomTimeline(),a=text('a'),c=clip('c');m.addText(a);m.addClip(c);f.view.render(m.reconcile([a],[c]));const row=rowOf(f.container,'clip','c'),get=action(row,'get');get.focus();f.status.available=0;f.view.render(m.reconcile([a],[c]));assert.equal(rowOf(f.container,'clip','c'),row);assert.equal(document.activeElement,get);assert.equal(get.getAttribute('aria-disabled'),'true');get.click();assert.deepEqual(f.calls,[]);f.status.available=1;f.view.render(m.reconcile([a],[c]));get.click();assert.deepEqual(f.calls,[['c','get']])});
test('expiration preserves a surviving reader anchor and moves removed focus to latest',()=>{const f=viewFixture(),m=createRoomTimeline(),texts=Array.from({length:7},(_,i)=>text(String(i))),c=clip('c');m.addText(texts[0]);m.addText(texts[1]);m.addClip(c);for(const e of texts.slice(2))m.addText(e);f.view.render(m.reconcile(texts,[c]));const removed=rowOf(f.container,'clip','c'),survivor=f.container.children[f.container.children.indexOf(removed)+1];f.container.scrollTop=f.container.children.indexOf(removed)*40;const before=survivor.getBoundingClientRect().top;action(removed,'get').focus();f.view.render(m.reconcile(texts,[]));assert.equal(survivor.getBoundingClientRect().top,before);assert.equal(document.activeElement,f.latest);assert.match(f.announcement.textContent,/no longer available/);f.latest.click();assert.equal(f.container.scrollTop,0)});
test('consecutive new-entry notifications change the live region without receipt updates',async()=>{const f=viewFixture(),changes=[];let value='';Object.defineProperty(f.announcement,'textContent',{get:()=>value,set:v=>{value=v;changes.push(v)}});f.view.announce('text');await Promise.resolve();f.view.announce('text');await Promise.resolve();assert.equal(changes.filter(x=>x==='New message.').length,2);const count=changes.length;f.view.render([]);assert.equal(changes.length,count);f.view.announce('clip');f.view.clear();await Promise.resolve();assert.equal(value,'')});

test('chat observer failures cannot undo an accepted entry',()=>{const feed=createRoomFeed(()=>true,()=>{throw Error('observer')},()=>1000,()=>{throw Error('observer')}),id='12345678-1234-1234-1234-123456789abc';assert.doesNotThrow(()=>feed.receive('p','viewer',JSON.stringify({type:'text',id,name:'',text:'hello'})));assert.equal(feed.entries.length,1)});

test('ordering stays bounded even if a renderer misses updates',()=>{const m=createRoomTimeline(),texts=Array.from({length:205},(_,i)=>text(String(i))),cards=Array.from({length:67},(_,i)=>clip(String(i)));for(const e of texts)m.addText(e);for(const c of cards)m.addClip(c);const rows=m.reconcile(texts,cards);assert.equal(rows.filter(x=>x.type==='text').length,200);assert.equal(rows.filter(x=>x.type==='clip').length,64);assert.equal(rows.some(x=>x.value===texts[0]),false);assert.equal(rows.some(x=>x.value===cards[0]),false)});
test('receipt updates patch the existing text row without a new announcement or reorder',()=>{const f=viewFixture(),m=createRoomTimeline(),entry={...text('same'),own:true,recipients:['p'],queued:['p'],accepted:[]},card=clip('card');m.addText(entry);m.addClip(card);f.view.render(m.reconcile([entry],[card]));const row=rowOf(f.container,'text'),details=find(row,n=>n.tag==='details'),receipt=find(details,n=>n.tag==='small');assert.match(receipt.textContent,/Accepted by 0/);entry.accepted.push('p');f.view.render(m.reconcile([entry],[card]));assert.equal(rowOf(f.container,'text'),row);assert.match(receipt.textContent,/Accepted by 1/);assert.equal(f.announcement.textContent,'');assert.match(find(details,n=>n.tag==='p').textContent,/Queued for 1.*accepted by 1.*0 not yet confirmed or unknown/);assert.match(receipt.textContent,/not read receipts/)});
test('new entries preserve an older reading position and follow near the top',()=>{const f=viewFixture(),m=createRoomTimeline(),entries=Array.from({length:5},(_,i)=>text(String(i)));for(const e of entries.slice(0,4))m.addText(e);f.view.render(m.reconcile(entries.slice(0,4),[]));f.container.scrollTop=40;const anchor=f.container.children[1],before=anchor.getBoundingClientRect().top;m.addText(entries[4]);f.view.render(m.reconcile(entries,[]));assert.equal(anchor.getBoundingClientRect().top,before);f.container.scrollTop=12;const next=text('next');m.addText(next);f.view.render(m.reconcile([...entries,next],[]));assert.equal(f.container.scrollTop,0)});
test('consecutive clips each produce a concise new-item live update',async()=>{const f=viewFixture(),changes=[];let value='';Object.defineProperty(f.announcement,'textContent',{get:()=>value,set:v=>{value=v;changes.push(v)}});f.view.announce('clip');await Promise.resolve();f.view.announce('clip');await Promise.resolve();assert.equal(changes.filter(x=>x==='New clip.').length,2)});
test('clip Play requires local readiness while Get remains available during other transfer',()=>{const f=viewFixture(),m=createRoomTimeline(),c=clip('c');m.addClip(c);f.status.busy=true;f.view.render(m.reconcile([],[c]));const row=f.container.children[0],get=action(row,'get'),skip=action(row,'skip'),play=action(row,'play');assert.equal(play.hidden,true);assert.equal(play.getAttribute('aria-disabled'),'true');assert.equal(get.getAttribute('aria-disabled'),'false');get.click();skip.click();play.click();assert.deepEqual(f.calls,[['c','get'],['c','skip']]);f.status.available=0;f.view.render(m.reconcile([],[c]));assert.equal(get.getAttribute('aria-disabled'),'true');f.status.local=true;f.view.render(m.reconcile([],[c]));assert.equal(play.hidden,false);assert.equal(play.getAttribute('aria-disabled'),'false');play.click();assert.deepEqual(f.calls.at(-1),['c','play'])});

test('a replay is a separate bounded timeline item tied to its original card',()=>{const m=createRoomTimeline(),card={...clip('old'),manifest:{sha256:'a'.repeat(64)},issuedAtMs:1000};const cue={id:'event',clipId:'old',manifestSha256:'a'.repeat(64),issuedAtMs:2000,expiresAtMs:Date.now()+60000};m.addClip(card);assert(m.addReplay(cue));assert.equal(m.addReplay(cue),false);const rows=m.reconcile([],[card],[],[],[],[cue]);assert.deepEqual(rows.map(x=>x.type),['clip','replay']);assert.notEqual(rows[0].key,rows[1].key);assert.equal(m.reconcile([],[{...card,manifest:{sha256:'b'.repeat(64)}}],[],[],[],[cue]).some(x=>x.type==='replay'),false);for(let i=0;i<15;i++)m.addReplay({...cue,id:'e'+i});assert.equal(m.reconcile([],[card],[],[],[],Array.from({length:15},(_,i)=>({...cue,id:'e'+i}))).filter(x=>x.type==='replay').length,12);m.clear();assert.deepEqual(m.reconcile([],[card],[],[],[],[cue]),[])});
test('replay row uses original caption and first-sharing time, with manual play and focus preserved',()=>{globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),announcement=new Node(),latest=new Node('button'),calls=[];const card={...clip('earlier'),caption:'Earlier goal <img src=x onerror=bad>',issuedAtMs:1000,manifest:{sha256:'a'.repeat(64)}};const cue={id:'event',clipId:card.clipId,manifestSha256:card.manifest.sha256,issuedAtMs:5000,expiresAtMs:Date.now()+60000};const view=createTimelineView(container,announcement,latest,()=>({card,available:1,local:true,busy:false,replayAllowed:true}),(id,kind,presentation)=>calls.push([id,kind,presentation]));const m=createRoomTimeline();m.addClip(card);m.addReplay(cue);view.render(m.reconcile([],[card],[],[],[],[cue]));const original=rowOf(container,'clip'),replay=rowOf(container,'replay');assert.equal(original.dataset.entryType,'clip');assert.equal(replay.dataset.entryType,'replay');assert.equal(replay.dataset.parentClipId,card.clipId);assert.equal(replay.children[0].children[0].textContent,'Replay');assert.equal(replay.children[1].children[1].textContent,card.caption);assert.equal(replay.children[1].children[2].textContent,'');assert.match(replay.children[1].children[3].children[1].textContent,/First shared/);const play=action(replay,'play');play.focus();view.render(m.reconcile([],[card],[],[],[],[cue]));assert.equal(rowOf(container,'replay'),replay);assert.equal(document.activeElement,play);play.click();assert.deepEqual(calls,[[card.clipId,'play',cue]]);view.render(m.reconcile([],[card],[],[],[],[]));assert.equal(document.activeElement,latest)});
test('social replay separates Get for a reported copy from Play for local readiness',()=>{globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),calls=[],card={...clip('earlier'),manifest:{sha256:'a'}},cue={id:'event',clipId:'earlier',manifestSha256:'a',issuedAtMs:5000,expiresAtMs:Date.now()+60000},state={card,available:1,local:false,busy:false};const view=createTimelineView(container,new Node(),new Node('button'),()=>state,(...args)=>calls.push(args));view.setSocialFeed(true);const items=[{key:'replay:event',type:'replay',value:cue}];view.render(items);const row=rowOf(container,'replay'),play=action(row,'play'),get=action(row,'get');assert.equal(play.hidden,true);assert.equal(get.hidden,false);get.click();assert.deepEqual(calls,[['earlier','get']]);state.manualGet='preparing';view.render(items);assert.equal(get.textContent,'Preparing video…');assert.equal(get.getAttribute('aria-disabled'),'true');state.local=true;view.render(items);assert.equal(rowOf(container,'replay'),row);assert.equal(get.hidden,true);assert.equal(play.hidden,false);play.click();assert.deepEqual(calls[1],['earlier','play',cue])});
test('social replay explains a missing holder and advances through request and ready states',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const container=new Node('ol');
 const calls=[];
 const now=Date.now();
 const card={...clip('earlier'),caption:'A saved chance',manifest:{sha256:'a'},issuedAtMs:now-1000,expiresAtMs:now+60000};
 const cue={id:'event',clipId:card.clipId,manifestSha256:'a',issuedAtMs:now,expiresAtMs:now+60000};
 const other=text('other','Another post');
 const state={card,available:0,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),()=>state,(...args)=>calls.push(args));
 const model=createRoomTimeline();
 view.setSocialFeed(true);
 model.addClip(card);
 model.addReplay(cue);
 model.addText(other);
 const render=(replay=cue)=>view.render(model.reconcile([other],[card],[],[],[],[replay]));
 render();

 const row=rowOf(container,'replay');
 const notice=find(row,n=>n.dataset.replayAvailability!==undefined);
 const caption=find(row,n=>n.tag==='p'&&n.textContent===card.caption);
 const button=action(row,'play'),get=action(row,'get');
 assert.equal(row.hidden,false);
 assert(caption);
 const heading=find(row,n=>n.tag==='strong');
 assert.equal(heading.hidden,true);
 assert.equal(row.children[0].children[0].textContent,'Replay');
 assert.equal(find(row,n=>n.className==='small replay-provenance').textContent,'');
 assert.equal(notice.textContent,'No video copy is available here yet.');
 assert.equal(notice.hidden,false);
 assert.equal(button.hidden,true);
 assert(rowOf(container,'text'));
 assert.deepEqual(calls,[]);

 state.description=bound(card,'The players return to position. The ball remains in play.');
 render();
 assert.equal(heading.hidden,false);
 assert.equal(heading.textContent,card.caption);
 assert(find(row,n=>n.tag==='p'&&n.textContent==='The players return to position. The ball remains in play.'));
 state.description=undefined;
 render();
 assert.equal(heading.hidden,true);

 state.available=1;
 render();
 assert.equal(rowOf(container,'replay'),row);
 assert.equal(notice.hidden,true);
 assert.equal(button.hidden,true);
 assert.equal(get.hidden,false);
 assert.equal(get.textContent,'Get video');
 get.click();
 assert.deepEqual(calls,[[card.clipId,'get']]);

 state.manualGet='queued';
 state.available=0;
 render();
 assert.equal(notice.hidden,true);
 assert.equal(get.textContent,'Video queued…');
 assert.equal(get.getAttribute('aria-disabled'),'true');
 get.click();
 assert.equal(calls.length,1);

 state.manualGet=undefined;
 state.progressiveReady=true;
 render();
 assert.equal(button.hidden,true,'native canplay alone does not prove a viable source for the rest');
 state.progressiveReady=false;
 state.local=true;
 render();
 assert.equal(button.hidden,false);
 button.click();
 assert.deepEqual(calls[1],[card.clipId,'play',cue]);
 assert.equal(button.textContent,'Play video');
 assert.equal(notice.hidden,true);

 render({...cue,expiresAtMs:now-1});
 assert.equal(rowOf(container,'replay'),undefined);
 assert(rowOf(container,'text'));
});
test('only the sharer sees an enabled show-again control and it does not invoke viewer play',()=>{globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),announcement=new Node(),latest=new Node('button'),calls=[];let host=false,ready=true;const view=createTimelineView(container,announcement,latest,()=>({available:1,local:true,busy:false,replayAllowed:ready}),()=>assert.fail('viewer action'),undefined,()=>host,undefined,undefined,undefined,undefined,id=>calls.push(id));const m=createRoomTimeline(),c=clip('c');m.addClip(c);view.render(m.reconcile([],[c]));const button=action(container.children[0],'replay');assert.equal(button.hidden,true);button.click();assert.deepEqual(calls,[]);host=true;view.render(m.reconcile([],[c]));assert.equal(button.hidden,false);button.click();assert.deepEqual(calls,['c']);ready=false;view.render(m.reconcile([],[c]));button.click();assert.deepEqual(calls,['c'])});

test('AI replay summary keeps the sharer caption separately labelled and literal',()=>{globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),announcement=new Node(),latest=new Node('button');const card={...clip('earlier'),caption:'Original recorded moment <b>literal</b>',issuedAtMs:1000,manifest:{sha256:'a'.repeat(64)}};const cue={id:'event',clipId:card.clipId,manifestSha256:card.manifest.sha256,issuedAtMs:5000,expiresAtMs:Date.now()+60000};const view=createTimelineView(container,announcement,latest,()=>({card,available:1,local:true,busy:false,description:bound(card,'A chance is saved')}),()=>{});const m=createRoomTimeline();m.addReplay(cue);view.render(m.reconcile([],[card],[],[],[],[cue]));const row=container.children[0];const content=row.children[1],provenance=content.children[2],details=content.children[3];assert.equal(content.children[1].textContent,'A chance is saved');assert.equal(provenance.className,'small replay-provenance');assert.equal(provenance.textContent,'');assert.equal(provenance.parentElement,content);assert.equal(details.contains(provenance),false);assert.equal(!!details.open,false);assert.match(details.children[1].textContent,/First shared.*replay shared/);assert.equal(details.children[2].textContent,'Sharer’s original caption: '+card.caption);assert.equal(details.children[2].hidden,false);assert.equal(action(row,'play').getAttribute('aria-label'),`Play earlier video: ${card.caption} · first shared ${sharedClipTime(card.issuedAtMs)}`)});

test('shared media target stays stable across updates and disappears with its card',()=>{const f=viewFixture(),m=createRoomTimeline(),card=clip('c');m.addClip(card);f.view.render(m.reconcile([],[card]));const target=f.view.mediaTarget({clipId:'c'}),player=new Node('video');target.append(player);f.status.local=true;f.view.render(m.reconcile([],[card]));assert.equal(f.view.mediaTarget({clipId:'c'}),target);assert.equal(player.parent,target);assert.equal(action(f.container.children[0],'play').dataset.action,'play');f.view.render(m.reconcile([],[]));assert.equal(f.view.mediaTarget({clipId:'c'}),undefined)});
test('still cards preserve discovery order, bind to live parent hash, expire and stay bounded',()=>{const m=createRoomTimeline(),cards=Array.from({length:67},(_,i)=>({...clip(String(i)),manifest:{sha256:'a'},issuedAtMs:1})),stills=cards.map(c=>({clipId:c.clipId,manifestSha256:'a',expiresAtMs:Date.now()+10000,issuedAtMs:1,atMs:100,width:2,height:2}));for(const c of cards)m.addClip(c);for(const image of stills)assert(m.addImage(image));assert.equal(m.addImage(stills[66]),false);let list=m.reconcile([],cards,[],[],[],[],stills);assert.equal(list.filter(x=>x.type==='image').length,64);const still=stills[66];list=m.reconcile([],cards.map(c=>c.clipId===still.clipId?{...c,manifest:{sha256:'b'}}:c),[],[],[],[],stills);assert(!list.some(x=>x.type==='image'&&x.value.clipId===still.clipId));const last=stills[65];list=m.reconcile([],cards,[],[],[],[],stills.map(x=>x===last?{...x,expiresAtMs:0}:x));assert(!list.some(x=>x.type==='image'&&x.value.clipId===last.clipId));});
test('image card uses the existing picture URL and explicit capture time',()=>{const f=viewFixture(),m=createRoomTimeline(),card={...clip('c'),manifest:{sha256:'a'}},still={clipId:'c',manifestSha256:'a',expiresAtMs:Date.now()+10000,issuedAtMs:1000,atMs:1500,width:640,height:360};f.status.card=card;f.status.picture={url:'blob:picture',available:true,busy:false};m.addClip(card);m.addImage(still);f.view.render(m.reconcile([],[card],[],[],[],[],[still]));const row=f.container.children[1],image=find(row,n=>n.tag==='img');assert.equal(image.getAttribute('src'),'blob:picture');assert.equal(image.hidden,false);assert.match(find(row,n=>n.tag==='details').children[1].textContent,/1.5 seconds/)});

test('generated clip title is readable while exact caption and first sharing time remain available',()=>{const f=viewFixture(),m=createRoomTimeline(),caption='Recorded moment · 2026-11-04T12:34:56.000Z · audio hint: goal',card={...clip('c'),caption,issuedAtMs:1000};m.addClip(card);f.view.render(m.reconcile([],[card]));const row=f.container.children[0],header=row.children[0],details=find(row,n=>n.tag==='details');assert.equal(header.children[1].textContent,`Clip shared at ${sharedClipTime(card.issuedAtMs)}`);assert.match(header.children[2].textContent,/1 person reports a copy/);assert.doesNotMatch(header.children[2].textContent,/First shared/i);assert.equal(details.children[2].textContent,'Sharer’s original caption: '+caption)});

const audioAsset=(id,expiresAtMs=Date.now()+60000)=>({clipId:id,manifestSha256:'a',issuedAtMs:1000,expiresAtMs,durationMs:9500,audioDescriptor:{lengthBytes:34567}});
test('audio discovery is bounded, separately keyed, and removed with an expired or changed parent',()=>{
 const m=createRoomTimeline(),now=Date.now(),parents=Array.from({length:66},(_,i)=>({...clip(String(i)),manifest:{sha256:'a'},expiresAtMs:now+60000})),audio=parents.map(parent=>audioAsset(parent.clipId,now+60000));
 for(const card of audio)assert(m.addAudio(card));assert.equal(m.addAudio(audio[65]),false);
 let rows=m.reconcile([],parents,[],[],[],[],[],audio);assert.equal(rows.filter(row=>row.type==='audio').length,64);
 assert(!rows.some(row=>row.key==='audio:0'));assert(rows.some(row=>row.key==='audio:65'));
 const changed=parents.map(parent=>parent.clipId==='65'?{...parent,manifest:{sha256:'b'}}:parent);
 rows=m.reconcile([],changed,[],[],[],[],[],audio);assert(!rows.some(row=>row.key==='audio:65'));
 rows=m.reconcile([],parents.map(parent=>parent.clipId==='64'?{...parent,expiresAtMs:now-1}:parent),[],[],[],[],[],audio);
 assert(!rows.some(row=>row.key==='audio:64'));
 const expired=audio.map(card=>card.clipId==='63'?{...card,expiresAtMs:now-1}:card);
 rows=m.reconcile([],parents,[],[],[],[],[],expired);assert(!rows.some(row=>row.key==='audio:63'));
});

test('audio row keeps one stable media target, renders literal descriptions and requires an available copy',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const container=new Node('ol'),announcement=new Node(),latest=new Node('button'),calls=[];
 const parent={...clip('p'),caption:'<img onerror=bad>',manifest:{sha256:'a'},issuedAtMs:1000,expiresAtMs:Date.now()+60000};
 const asset=audioAsset('p'),state={parent,available:1,local:false,busy:false,selected:false};
 const view=createTimelineView(container,announcement,latest,()=>({available:0,local:false,busy:false}),()=>{},
  undefined,undefined,undefined,undefined,undefined,undefined,undefined,{audioState:()=>state,playAudio:id=>calls.push(id)});
 const timeline=createRoomTimeline();timeline.addClip(parent);timeline.addAudio(asset);
 const items=()=>timeline.reconcile([],[parent],[],[],[],[],[],[asset]);view.render(items());
 const row=container.children[1],slot=view.audioMediaTarget('p'),player=new Node('audio'),button=action(row,'listen');slot.append(player);
 assert.equal(row.dataset.entryType,'audio');assert.equal(row.dataset.parentClipId,'p');assert.equal(row.dataset.clipId,undefined);
 assert.equal(row.children[0].children[1].textContent,parent.caption);
 assert.equal(row.children[1].children[1].textContent,'<img onerror=bad>');
 assert.match(find(row,n=>n.tag==='details').children[1].textContent,/9.5 seconds · 34 KB/);
 button.click();assert.deepEqual(calls,['p']);button.focus();state.available=0;view.render(items());
 assert.equal(view.audioMediaTarget('p'),slot);assert.equal(player.parent,slot);assert.equal(document.activeElement,button);
 assert.equal(button.getAttribute('aria-disabled'),'true');button.click();assert.deepEqual(calls,['p']);
 assert.match(row.children[1].children[3].textContent,/unavailable/);
 state.local=true;state.selected=true;state.description=bound(parent,'<b>sampled speech</b>');view.render(items());
 assert.equal(button.getAttribute('aria-disabled'),'false');assert.equal(row.dataset.selected,'true');
 assert.equal(row.children[1].children[1].textContent,'<b>sampled speech</b>');
 const details=find(row,n=>n.tag==='details'),provenance=row.children[1].children[2];assert(!details.open);assert.equal(provenance.className,'small audio-provenance');assert.equal(provenance.textContent,'');assert.equal(details.children[2].textContent,'Sharer’s original caption: '+parent.caption);
 state.description=undefined;view.render(items());assert.equal(row.children[1].children[1].textContent,parent.caption);assert.equal(provenance.textContent,'');assert.doesNotMatch(provenance.textContent,/AI description/);assert.equal(details.children[2].textContent,'Sharer’s original caption: '+parent.caption);
 view.render([]);assert.equal(view.audioMediaTarget('p'),undefined);assert.equal(document.activeElement,latest);
});

test('two versions of a clip picture are separate timeline cards and expire with their parent',()=>{
 const model=createRoomTimeline(),parent={...clip('c'),manifest:{sha256:'a'}},first={clipId:'c',version:'semk2-clip-still/1',manifestSha256:'a',expiresAtMs:Date.now()+10000,issuedAtMs:1,atMs:100},second={...first,version:'semk2-clip-still/2',atMs:8000,imageDescriptor:{sha256:'a'.repeat(64)}};
 model.addClip(parent);assert(model.addImage(first));assert(model.addImage(second));let rows=model.reconcile([],[parent],[],[],[],[],[first,second]);assert.deepEqual(rows.filter(x=>x.type==='image').map(x=>x.key),['image:c','image:extra:c:8000:'+'a'.repeat(64)]);
 rows=model.reconcile([],[{...parent,manifest:{sha256:'b'}}],[],[],[],[],[first,second]);assert.equal(rows.filter(x=>x.type==='image').length,0);
});

const transcript=(id,startMs,endMs,extra={})=>({type:'automatic-transcript',version:'semk2-transcript/1',id,roomId:'room',sourceKey:'source',startMs,endMs,text:'Excerpt '+id+'.',revision:0,signature:'signed',...extra});
test('interleaved cards keep discovery order and existing transcript controls, focus and correction identity',()=>{
 const f=viewFixture(),m=createRoomTimeline(),calls=[],a=transcript('a',0,10000),b=transcript('b',10500,20000),chat=text('chat'),video=clip('video');
 globalThis.window={prompt:()=>'<corrected literal>'};const view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{},(id,value)=>calls.push([id,value]),()=>true);
 m.addTranscript(a);m.addClip(video);view.render(m.reconcile([],[video],[a]));const row=rowOf(f.container,'transcript'),videoRow=rowOf(f.container,'clip'),member=find(row,n=>n.dataset.transcriptId==='a'),button=action(member,'correct-transcript');button.focus();
 m.addText(chat);m.addTranscript(b);view.render(m.reconcile([chat],[video],[a,b]));assert.equal(f.container.children[3],row);assert.equal(f.container.children[2],videoRow);assert.equal(find(row,n=>n.dataset.transcriptId==='a'),member);assert.equal(document.activeElement,button);assert(!find(row,n=>n.dataset.transcriptId==='b'));assert(find(f.container.children[0],n=>n.dataset.transcriptId==='b'));assert.deepEqual(f.container.children.map(node=>node.dataset.entryType),['transcript','text','clip','transcript']);assert.deepEqual(m.reconcile([chat],[video],[a,b]).map(item=>item.type),['transcript','clip','text','transcript']);assert.match(row.children[0].children[1].textContent,/Transcript/);
 button.click();assert.deepEqual(calls,[['a','<corrected literal>']]);const revised={...a,revision:1,text:'<corrected literal>.'};view.render(m.reconcile([chat],[video],[revised,b]));assert.equal(find(row,n=>n.dataset.transcriptId==='a'),member);assert.match(find(member,n=>n.tag==='p').textContent,/<corrected literal>/);assert.match(find(member,n=>n.tag==='strong').textContent,/corrected by host/);assert.equal(document.activeElement,button);
});
test('passage pruning keeps at most 200 signed references and does not replace surviving group rows',()=>{
 const m=createRoomTimeline(),all=Array.from({length:205},(_,i)=>transcript(String(i),i*1000,(i+1)*1000));for(const e of all)m.addTranscript(e);const rows=m.reconcile([],[],all);const members=rows.filter(r=>r.type==='transcript').flatMap(r=>r.value.members);assert.equal(members.length,200);assert.deepEqual(members.map(e=>e.id),all.slice(5).map(e=>e.id));assert(rows.every(r=>r.type!=='transcript'||r.value.members.length<=4));
});
test('removing a focused excerpt moves focus to latest without deleting remaining excerpts',()=>{
 const f=viewFixture(),m=createRoomTimeline(),a=transcript('a',0,1000),b=transcript('b',1000,2000);const view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{},()=>{},()=>true);m.addTranscript(a);m.addTranscript(b);view.render(m.reconcile([],[],[a,b]));const row=f.container.children[0],first=find(row,n=>n.dataset.transcriptId==='a');action(first,'correct-transcript').focus();view.render(m.reconcile([],[],[b]));assert.equal(f.container.children[0],row);assert(find(row,n=>n.dataset.transcriptId==='b'));assert.equal(document.activeElement,f.latest);assert.match(f.announcement.textContent,/no longer available/);
});

test('start following stays at the newest passage for a new member or a correction',()=>{
 const f=viewFixture(),m=createRoomTimeline(),a=transcript('a',0,1000),b=transcript('b',1000,2000);m.addTranscript(a);f.view.render(m.reconcile([],[],[a]));f.container.scrollTop=0;
 m.addTranscript(b);f.view.render(m.reconcile([],[],[a,b]));assert.equal(f.container.scrollTop,0);
 f.container.scrollTop=0;f.view.render(m.reconcile([],[],[{...a,revision:1,text:'corrected'},b]));assert.equal(f.container.scrollTop,0);
});
test('upthread reader is not moved when last passage gains a member',()=>{
 const f=viewFixture(),m=createRoomTimeline(),chats=Array.from({length:6},(_,i)=>text(String(i))),a=transcript('a',0,1000),b=transcript('b',1000,2000);for(const c of chats)m.addText(c);m.addTranscript(a);f.view.render(m.reconcile(chats,[],[a]));f.container.scrollTop=40;const anchor=f.container.children[1],before=anchor.getBoundingClientRect().top;
 m.addTranscript(b);f.view.render(m.reconcile(chats,[],[a,b]));assert.equal(anchor.getBoundingClientRect().top,before);
});

test('six-second gaps are visible as missing excerpts, never inferred silence',()=>{
 const f=viewFixture(),m=createRoomTimeline(),a=transcript('a',0,10000),b=transcript('b',16000,25000),c=transcript('c',35001,40000);m.addTranscript(a);m.addTranscript(b);m.addTranscript(c);const rows=m.reconcile([],[],[a,b,c]);assert.equal(rows.filter(x=>x.type==='transcript').length,2);f.view.render(rows);
 const member=find(f.container,n=>n.dataset.transcriptId==='b'),gap=find(member,n=>n.className==='transcript-gap');assert.equal(gap.hidden,false);assert.equal(gap.textContent,'No excerpt for ~6.0s');assert(!gap.textContent.toLowerCase().includes('silence'));
});

test('removing an excerpt preserves discovery order and the surviving card and member',()=>{
 const f=viewFixture(),m=createRoomTimeline();
 const a=transcript('a',0,5000),b=transcript('b',14000,19000),c=transcript('c',28000,33000),chat=text('chat');
 m.addTranscript(a);m.addText(chat);m.addTranscript(b);m.addTranscript(c);
 f.view.render(m.reconcile([chat],[],[a,b,c]));
 const original=f.container.children.find(row=>find(row,n=>n.dataset.transcriptId==='a')),chatRow=rowOf(f.container,'text'),laterRow=f.container.children.find(row=>find(row,n=>n.dataset.transcriptId==='c'));
 const survivingMember=find(laterRow,n=>n.dataset.transcriptId==='c');assert(survivingMember);
 const items=m.reconcile([chat],[],[a,c]);f.view.render(items);
 assert.deepEqual(items.map(item=>item.type),['transcript','text','transcript']);
 assert.equal(f.container.children[2],original);assert.equal(f.container.children[1],chatRow);assert.equal(f.container.children[0],laterRow);
 assert.equal(find(laterRow,n=>n.dataset.transcriptId==='c'),survivingMember);
 assert.equal(items[2].value.members[0].id,'c');
});

test('media follow retains reader intent while prepend compensation preserves its document anchor',()=>{
 const f=viewFixture(),m=createRoomTimeline(),viewport=new EventTarget(),panelClasses=new Set(),panel={following:false,contains:()=>false,classList:{contains(name){return name==='media-following'?panel.following:panelClasses.has(name)},toggle(name,enabled){if(enabled)panelClasses.add(name);else panelClasses.delete(name)}}};let growth=0;
 viewport.innerHeight=600;viewport.scrollY=0;viewport.getComputedStyle=()=>({overflowY:'visible'});viewport.scrollTo=({top})=>{viewport.scrollY=top};viewport.scrollBy=(options,delta)=>{viewport.scrollY+=typeof options==='object'?(options.top??0):(delta??0)};
 document.defaultView=viewport;document.body={};document.documentElement={};document.getElementById=()=>null;f.container.ownerDocument=document;f.container.closest=()=>panel;f.container.getBoundingClientRect=()=>({top:-viewport.scrollY,bottom:580+growth-viewport.scrollY,height:580+growth});
 const view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{}),a=transcript('a',0,1000),b=transcript('b',1000,2000),c=transcript('c',13000,14000);m.addTranscript(a);view.render(m.reconcile([],[],[a]));
 const passage=f.container.children[0];passage.getBoundingClientRect=()=>{const top=f.container.children.indexOf(passage)*40-viewport.scrollY;return {top,bottom:top+40,height:40}};const initialTop=passage.getBoundingClientRect().top;
 const body=passage.children[1],append=body.append.bind(body);body.append=(...nodes)=>{growth+=100;append(...nodes)};
 const appendRow=f.container.append.bind(f.container);f.container.append=(...nodes)=>{growth+=nodes.filter(node=>node.dataset.entryType==='transcript').length*100;appendRow(...nodes)};
 viewport.dispatchEvent(new Event('wheel'));assert(panelClasses.has('reader-anchoring'));panel.following=true;view.render(m.reconcile([],[],[a]));panel.following=false;assert(panelClasses.has('reader-anchoring'),'media following must not erase deliberate reading');
 m.addTranscript(b);view.render(m.reconcile([],[],[a,b]));assert.equal(viewport.scrollY,0);viewport.dispatchEvent(new Event('scroll'));
 m.addTranscript(c);view.render(m.reconcile([],[],[a,b,c]));assert.equal(viewport.scrollY,40);assert.equal(passage.getBoundingClientRect().top,initialTop);viewport.dispatchEvent(new Event('scroll'));assert(panelClasses.has('reader-anchoring'));view.clear();assert(!panelClasses.has('reader-anchoring'));
});
test('director counts only signed transcript words and verifies the live decoded image cache',()=>{
 const oldRect=Node.prototype.getBoundingClientRect;
 Node.prototype.getBoundingClientRect=function(){return {top:0,bottom:200,height:200,width:300}};
 try{
  const f=viewFixture();
  const viewport={innerHeight:844,scrollY:0,getComputedStyle:()=>({overflowY:'visible',display:'block',visibility:'visible',opacity:'1'}),addEventListener(){}};
  f.container.ownerDocument={defaultView:viewport};f.container.closest=()=>null;
  const words=Array.from({length:60},(_,i)=>`word${i}`),members=Array.from({length:4},(_,i)=>({id:`t${i}`,text:words.slice(i*15,i*15+15).join(' ')+(i===3?'.':''),startMs:i*10000,endMs:i*10000+5000,signature:`sig${i}`,revision:0}));
  const item={key:'passage',type:'transcript',value:{members}};f.view.render([item]);
  const candidate=f.view.directorCandidates().find(c=>c.key==='passage');assert.equal(candidate.words,60);assert(candidate.readable);
  const buttons=[];const collect=n=>{if(n.dataset.action==='correct-transcript')buttons.push(n);n.children.forEach(collect)};collect(f.container);assert.equal(buttons.length,4);assert(buttons.every(button=>button.hidden));
  const card={...clip('c'),manifest:{sha256:'a'}},still={clipId:'c',manifestSha256:'a',expiresAtMs:Date.now()+10000,issuedAtMs:1000,atMs:1500,width:640,height:360};
  f.status.card=card;f.status.picture={url:'blob:picture',available:true,busy:false};f.view.render([{key:'image:c',type:'image',value:still}]);
  const image=find(f.container,n=>n.tag==='img');image.complete=true;image.naturalWidth=640;
  assert(f.view.directorCandidates()[0].readable);f.status.picture={available:true,busy:false};
  assert.equal(image.getAttribute('src'),'blob:picture');assert.equal(f.view.directorCandidates()[0].readable,false);
 }finally{Node.prototype.getBoundingClientRect=oldRect}
});
test('wheel after focused composer anchors reading card until input resumes',()=>{
 let y=0;const listeners={};globalThis.document={activeElement:null,body:{},documentElement:{},createElement:tag=>new Node(tag)};
 const viewport={innerHeight:844,get scrollY(){return y},scrollTo({top}){y=top},scrollBy(options,delta){y+=typeof options==='object'?(options.top??0):(delta??0)},getComputedStyle:()=>({overflowY:'visible'}),addEventListener(type,fn){(listeners[type]??=[]).push(fn)}};
 const container=new Node('ol');container.ownerDocument={defaultView:viewport,body:document.body,documentElement:document.documentElement,getElementById:()=>null,get activeElement(){return document.activeElement}};container.closest=()=>null;container.getBoundingClientRect=()=>({top:-y,bottom:1200-y,height:1200});
 const composer=new Node('textarea');composer.getBoundingClientRect=()=>({top:500+(container.children.length-1)*120-y,bottom:540+(container.children.length-1)*120-y,height:40});document.activeElement=composer;composer.parent=new Node();
 const view=createTimelineView(container,new Node(),new Node('button'),()=>({available:0,local:false,busy:false}),()=>{});
 const a={key:'a',type:'text',value:text('a')},b={key:'b',type:'text',value:text('b')},c={key:'c',type:'text',value:text('c')};view.render([a]);
 const marker=container.children[0];marker.getBoundingClientRect=()=>({top:300-y,bottom:380-y,height:80});const before=marker.getBoundingClientRect().top;
 listeners.wheel[0]({});view.render([a,b]);assert.equal(marker.getBoundingClientRect().top,before);assert.equal(document.activeElement,composer);
 const inputBefore=composer.getBoundingClientRect().top;listeners.input[0]({target:composer});view.render([a,b,c]);assert.equal(composer.getBoundingClientRect().top,inputBefore);assert.equal(document.activeElement,composer);
});
test('generated caption is normalized across video, audio, replay and accessible picture labels',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),latest=new Node('button'),original='Recorded moment · about 2026-11-04T12:34:56Z · audio hint: goal · partial context';const card={...clip('c'),caption:original,issuedAtMs:1000,manifest:{sha256:'a'}},cue={id:'r',clipId:'c',manifestSha256:'a',issuedAtMs:5000,expiresAtMs:Date.now()+60000},asset=audioAsset('c'),picture={url:'blob:picture',available:true,busy:false,width:4,height:3},state=()=>({card,available:1,local:true,busy:false,picture,replayAllowed:true});const view=createTimelineView(container,new Node(),latest,state,()=>{},undefined,undefined,undefined,undefined,undefined,undefined,()=>{}, {audioState:()=>({parent:card,available:1,local:true}),playAudio:()=>{}});view.render([{key:'clip:c',type:'clip',value:card},{key:'audio:c',type:'audio',value:asset},{key:'replay:r',type:'replay',value:cue}]);const video=rowOf(container,'clip'),audio=rowOf(container,'audio'),replay=rowOf(container,'replay'),title=`Clip shared at ${sharedClipTime(card.issuedAtMs)}`;assert.equal(video.children[0].children[1].textContent,title);assert.equal(action(video,'play').getAttribute('aria-label'),'Play: '+title);assert.equal(find(video,n=>n.tag==='img').alt,'Picture from clip: '+title);assert.equal(action(audio,'listen').getAttribute('aria-label'),'Listen to clip: '+title);assert.equal(audio.children[1].children[1].textContent,'');assert.equal(replay.children[1].children[1].textContent,'');assert.equal(action(replay,'play').getAttribute('aria-label'),'Play earlier video: '+title);assert.equal(find(replay,n=>n.tag==='img').alt,'Earlier highlight: '+title);for(const row of [video,audio,replay])assert(find(row,n=>n.textContent==='Sharer’s original caption: '+original));assert.match(replay.children[1].children[3].children[1].textContent,/First shared.*replay shared/);
});

test('review disclosure preserves words and keyed focus; director counts only safe members',()=>{
 const oldRect=Node.prototype.getBoundingClientRect;Node.prototype.getBoundingClientRect=()=>({top:0,bottom:200,height:200,width:300});
 try{const f=viewFixture();f.container.ownerDocument={defaultView:{innerHeight:844,scrollY:0,getComputedStyle:()=>({overflowY:'visible',display:'block',visibility:'visible',opacity:'1'}),addEventListener(){}}};f.container.closest=()=>null;
 const bad={id:'bad',text:'unchanged repeated words.',startMs:0,endMs:100,signature:'a',revision:0,version:'semk2-transcript/2',concern:'repetitive-speech'},good={id:'good',text:'A safe phrase.',startMs:100,endMs:200,signature:'b',revision:0};const item={key:'p',type:'transcript',value:{members:[bad,good]}};f.view.render([item]);
 const disclosure=find(f.container,n=>n.dataset.speechReview!==undefined),button=action(f.container,'correct-transcript');assert(disclosure&&!disclosure.hidden);assert(find(disclosure,n=>n.textContent===bad.text));assert.equal(button.textContent,'Edit or confirm words');disclosure.open=true;button.focus();f.view.render([item]);assert.equal(document.activeElement,button);assert.equal(disclosure.open,true);assert.equal(f.view.directorCandidates()[0].words,3);
 f.view.render([{...item,value:{members:[bad]}}]);assert.equal(f.view.directorCandidates().length,0);
 }finally{Node.prototype.getBoundingClientRect=oldRect}
});
test('peer confirmation moves focused disclosure to the surviving transcript without scrolling',()=>{
 const f=viewFixture(),bad={id:'bad',text:'Original words.',startMs:0,endMs:100,signature:'a',revision:0,version:'semk2-transcript/2',concern:'repetitive-speech'};const item={key:'p',type:'transcript',value:{members:[bad]}};
 f.view.render([item]);const disclosure=find(f.container,n=>n.dataset.speechReview!==undefined),summary=disclosure.children[0];disclosure.open=true;summary.focus();f.container.scrollTop=40;
 const corrected={...bad,version:'semk2-transcript/1',revision:1,signature:'b'};delete corrected.concern;f.view.render([{...item,value:{members:[corrected]}}]);
 const timing=find(f.container,n=>n.tag==='summary'&&n.textContent==='Audio excerpt timing');assert(timing);assert.equal(!!timing.parentElement.open,false);assert.match(timing.parentElement.children[1].textContent,/Audio 0.0–0.1s/);assert.equal(disclosure.hidden,true);assert.equal(document.activeElement.tag,'strong');assert.notEqual(document.activeElement.parentElement,timing.parentElement);assert.match(document.activeElement.textContent,/corrected by host/);assert.equal(f.container.scrollTop,40);assert.equal(find(disclosure.parentElement,n=>n.tag==='p'&&n.textContent===bad.text).parentElement,disclosure.parentElement);
});


test('moment titles and frame references identify same-caption clips and two frames without requesting media',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const container=new Node('ol'),announcement=new Node(),latest=new Node('button'),calls=[],now=Date.now(),caption='Recorded moment · about 2026-11-04T12:34:56Z · audio hint: goal',hash='a'.repeat(64);
 const first={...clip('first'),caption,issuedAtMs:1000,expiresAtMs:now+60000,manifest:{sha256:'a'}},second={...first,clipId:'second',issuedAtMs:62000},cards=[first,second];
 const frames=[{clipId:'first',version:'semk2-clip-still/1',manifestSha256:'a',expiresAtMs:now+60000,issuedAtMs:1000,atMs:1500,width:640,height:360},{clipId:'first',version:'semk2-clip-still/2',manifestSha256:'a',expiresAtMs:now+60000,issuedAtMs:1000,atMs:8000,width:640,height:360,imageDescriptor:{sha256:hash}}];
 const audio=[audioAsset('first',now+60000),audioAsset('second',now+60000)],cue={id:'replay',clipId:'first',manifestSha256:'a',issuedAtMs:90000,expiresAtMs:now+60000},model=createRoomTimeline();
 for(const c of cards)model.addClip(c);for(const a of audio)model.addAudio(a);for(const f of frames)model.addImage(f);model.addReplay(cue);
 const parent=id=>cards.find(c=>c.clipId===id||id.startsWith(`extra:${c.clipId}:`)),state=id=>({card:parent(id),available:1,local:true,busy:false,replayAllowed:true,picture:{url:'blob:existing',available:true,busy:false,width:640,height:360}});
 const view=createTimelineView(container,announcement,latest,state,(...args)=>calls.push(args),undefined,()=>true,undefined,undefined,undefined,id=>calls.push(['picture',id]),undefined,{audioState:id=>({parent:parent(id),available:1,local:true,busy:false}),playAudio:id=>calls.push(['audio',id])});
 const items=()=>model.reconcile([],cards,[],[],[],[cue],frames,audio);view.render(items());assert.deepEqual(calls,[]);
 const rows=type=>container.children.filter(row=>row.dataset.entryType===type),one=`Clip shared at ${sharedClipTime(first.issuedAtMs)}`,two=`Clip shared at ${sharedClipTime(second.issuedAtMs)}`;
 const videos=cards.map(card=>rowOf(container,'clip',card.clipId)),sounds=cards.map(card=>rowOf(container,'audio',card.clipId)),pictures=frames.map(frame=>rows('image').find(row=>row.dataset.stillVersion===frame.version)),replay=rows('replay')[0];assert.equal(videos.length,2);assert.equal(sounds.length,2);assert.equal(pictures.length,2);
 assert.deepEqual(videos.map(row=>row.children[0].children[1].textContent),[one,two]);assert.deepEqual(sounds.map(row=>row.children[0].children[1].textContent),[one,two]);assert.equal(replay.children[0].children[1].textContent,one);
 assert.match(action(videos[0],'play').getAttribute('aria-label'),new RegExp(one));assert.match(action(videos[1],'play').getAttribute('aria-label'),new RegExp(two));assert.match(action(sounds[0],'listen').getAttribute('aria-label'),new RegExp(one));assert.match(action(replay,'play').getAttribute('aria-label'),new RegExp(one));
 for(const [i,row] of pictures.entries()){const frame=`Frame ${(frames[i].atMs/1000).toFixed(1)}s into this video`,img=find(row,n=>n.tag==='img');assert.equal(row.children[0].children[1].textContent,one);assert(row.children[1].children.some(n=>n.textContent===frame&&n.tag!=='details'));assert(action(row,'picture').getAttribute('aria-label').includes(frame));assert(img.alt.includes(frame));assert(img.alt.includes(one));assert.doesNotMatch(img.alt,/2026-|goal/i)}
 const play=action(videos[0],'play');play.focus();const node=videos[0];view.render(items());assert.equal(rowOf(container,'clip',first.clipId),node);assert.equal(document.activeElement,play);assert.deepEqual(calls,[]);
});

test('manual clip title remains literal while accessible reference adds first sharing time',()=>{
 const f=viewFixture(),m=createRoomTimeline(),card={...clip('manual'),caption:'Family <b>literal</b> caption',issuedAtMs:1000},reference=`${card.caption} · first shared ${sharedClipTime(card.issuedAtMs)}`;f.status.card=card;f.status.picture={url:'blob:existing',available:true,busy:false,width:4,height:3};m.addClip(card);f.view.render(m.reconcile([],[card]));const row=f.container.children[0];assert.equal(row.children[0].children[1].textContent,card.caption);assert.equal(action(row,'play').getAttribute('aria-label'),'Play: '+reference);assert.equal(find(row,n=>n.tag==='img').alt,'Picture from clip: '+reference);assert.equal(find(row,n=>n.tag==='details').children[2].textContent,'Sharer’s original caption: '+card.caption);assert.deepEqual(f.calls,[]);
});

test('late parent and AI descriptions update keyed media labels without a new fetch or lost focus',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),calls=[],caption='Recorded moment · about 2026-11-04T12:34:56Z',parent={...clip('late'),caption,issuedAtMs:62000,manifest:{sha256:'a'}},still={clipId:'late',version:'semk2-clip-still/1',manifestSha256:'a',issuedAtMs:1000,expiresAtMs:Date.now()+60000,atMs:1500,width:4,height:3},asset=audioAsset('late');let availableParent,description;
 const state=()=>({card:availableParent,available:1,local:true,busy:false,picture:{available:true,busy:false,width:4,height:3}}),view=createTimelineView(container,new Node(),new Node('button'),state,()=>{},undefined,()=>true,undefined,undefined,undefined,id=>calls.push(id),undefined,{audioState:()=>({parent:availableParent,description,available:1,local:true}),playAudio:id=>calls.push(id)}),items=[{key:'image:late',type:'image',value:still},{key:'audio:late',type:'audio',value:asset}];
 view.render(items);const image=rowOf(container,'image'),audio=rowOf(container,'audio'),button=action(image,'picture');assert.equal(button.hidden,false);assert.equal(button.getAttribute('aria-disabled'),'false');button.focus();assert.equal(image.children[0].children[1].textContent,'Picture from a video');assert.equal(audio.children[0].children[1].textContent,'Audio from shared clip');
 availableParent=parent;description=bound(parent,'The sampled speech describes a chance.');view.render(items);const title=`Clip shared at ${sharedClipTime(parent.issuedAtMs)}`;assert.equal(rowOf(container,'image'),image);assert.equal(rowOf(container,'audio'),audio);assert.equal(document.activeElement,button);assert.equal(button.hidden,false);assert.equal(button.getAttribute('aria-disabled'),'false');assert.equal(image.children[0].children[1].textContent,title);assert.equal(audio.children[0].children[1].textContent,title);assert.equal(audio.children[1].children[1].textContent,description.text);assert.equal(audio.children[1].children[2].textContent,'');assert.equal(find(audio,n=>n.tag==='details').children[2].textContent,'Sharer’s original caption: '+caption);assert.deepEqual(calls,[]);
});

test('clip arrival chips follow only bound local and reported state, preserving rows and controls',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const container=new Node('ol'),card={...clip('first'),roomId:'room',sourceKey:'source',manifest:{sha256:'hash'},issuedAtMs:1000},other={...card,clipId:'other'},states=new Map([[card.clipId,{available:0,local:false,busy:true}],[other.clipId,{available:0,local:false,busy:true}]]),sound={available:0,local:false,busy:true},otherSound={available:0,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),id=>states.get(id)||{available:0,local:false,busy:false},()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:id=>id==='first'?sound:otherSound,playAudio(){}}),items=[{key:'clip:first',type:'clip',value:card},{key:'clip:other',type:'clip',value:other}];
 const chip=(row,kind)=>find(row,n=>n.dataset.arrival===kind);view.render(items);const row=rowOf(container,'clip','first'),second=rowOf(container,'clip','other'),play=action(row,'play'),get=action(row,'get'),target=view.mediaTarget({clipId:'first'}),words=chip(row,'words');
 assert.equal(chip(row,'video').textContent,'Video · not here yet');assert.equal(chip(row,'picture').textContent,'Picture · not here yet');assert.equal(chip(row,'sound').textContent,'Sound · not here yet');assert.equal(words.textContent,'Words · no sampled text yet');
 const first=states.get('first');first.available=2;first.momentPicture={local:false,reported:true};sound.available=1;view.render(items);assert.equal(chip(row,'video').textContent,'Video · copy reported');assert.equal(chip(row,'picture').textContent,'Picture · copy reported');assert.equal(chip(row,'sound').textContent,'Sound · copy reported');assert.equal(chip(second,'video').textContent,'Video · not here yet');assert.equal(chip(second,'sound').textContent,'Sound · not here yet');assert.equal(chip(second,'picture').textContent,'Picture · not here yet');
 assert.equal(get.hidden,false);get.focus();
 first.local=true;first.momentPicture={local:true,reported:true};sound.local=true;first.description={signature:'sig',roomId:'room',sourceKey:'source',clipId:'first',manifestSha256:'hash',durationMs:2000,text:'Sample',evidence:[{transcript:{sampleStartMs:0,sampleEndMs:1000}}]};view.render(items);assert.equal(words.textContent,'Words · caption here');for(const kind of ['picture','sound','video'])assert.match(chip(row,kind).textContent,/copy here/);assert.equal(rowOf(container,'clip','first'),row);assert.equal(chip(row,'words'),words);assert.equal(view.mediaTarget({clipId:'first'}),target);assert.equal(document.activeElement,play.parentElement);
 assert.equal(play.hidden,false);play.focus();
 first.description={...first.description,text:'   '};view.render(items);assert.equal(words.textContent,'Words · no sampled text yet');assert.equal(document.activeElement,play);first.description={...first.description,text:'Sample',manifestSha256:'other'};first.local=false;first.available=0;first.momentPicture={local:false,reported:false};sound.local=false;sound.available=0;view.render(items);assert.equal(words.textContent,'Words · no sampled text yet');assert.equal(chip(row,'video').textContent,'Video · not here yet');assert.equal(chip(row,'picture').textContent,'Picture · not here yet');assert.equal(chip(row,'sound').textContent,'Sound · not here yet');
 otherSound.local=true;view.render(items);assert.equal(chip(second,'sound').textContent,'Sound · copy here');assert.equal(chip(row,'sound').textContent,'Sound · not here yet');otherSound.local=false;otherSound.available=1;view.render(items);assert.equal(chip(second,'sound').textContent,'Sound · copy reported');otherSound.available=0;view.render(items);assert.equal(chip(second,'sound').textContent,'Sound · not here yet');view.render([items[0]]);assert.equal(container.children.length,1);assert.equal(container.children[0],row);assert.equal(view.mediaTarget({clipId:'first'}),target);assert.equal(document.activeElement,play.parentElement);
});

test('delivery note keeps a followed player, active composer or reader anchored',()=>{
 for(const mode of ['player','composer','ended','reader']){
  const f=viewFixture(),card={...clip('hold'),issuedAtMs:1000},item={key:'clip:hold',type:'clip',value:card};let y=200,growth=0;const following=mode!=='reader',handlers={},panel={classList:{contains:name=>name==='media-following'&&following,add(){},remove(){},toggle(){}},contains:()=>true};f.container.closest=()=>panel;
  const viewport={innerHeight:600,innerWidth:375,get scrollY(){return y},scrollTo({top}){y=top},scrollBy(options,delta){y+=typeof options==='object'?(options.top??0):(delta??0)},getComputedStyle:()=>({overflowY:'visible',display:'block',visibility:'visible'}),addEventListener:(name,fn)=>{handlers[name]=fn}};
  let player,playback;const doc={defaultView:viewport,body:{},documentElement:{},activeElement:null,getElementById:id=>id==='clip-playback'?playback:id==='clip-player'?player:null,elementFromPoint:()=>f.container.children[0]};f.container.ownerDocument=doc;
  f.view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{});f.view.render([item]);playback=new Node();player=new Node('video');const editor=new Node('input'),parent=new Node();parent.append(editor);playback.append(player);player.currentSrc='blob:received-clip';player.paused=false;player.ended=mode==='ended';player.error=null;editor.matches=s=>s==='input, textarea, select';
  const rect=(base,height)=>()=>({top:base+growth-y,bottom:base+growth-y+height,height});player.getBoundingClientRect=rect(100,800);playback.querySelector=()=>player;editor.getBoundingClientRect=rect(500,30);const row=f.container.children[0];row.getBoundingClientRect=rect(450,100);f.view.mediaTarget({clipId:'hold'}).append(playback);
  if(mode==='composer'||mode==='reader'){doc.activeElement=editor;handlers.focusin({target:editor});if(mode==='reader')handlers.wheel({target:row})}
  let hidden=true;const note={get hidden(){return hidden},set hidden(v){hidden=v;growth=v?0:60}};const target=mode==='composer'?editor:mode==='reader'?row:player,before=target.getBoundingClientRect().top;f.view.setFeedNoticeVisible(note,true);assert.equal(note.hidden,false);assert.equal(target.getBoundingClientRect().top,before+(mode==='ended'?60:0),mode+' insertion');f.view.setFeedNoticeVisible(note,false);assert.equal(note.hidden,true);assert.equal(target.getBoundingClientRect().top,before,mode+' removal');
  if(mode==='reader'){handlers.input({target:editor});const editorTop=editor.getBoundingClientRect().top;f.view.setFeedNoticeVisible(note,true);assert.equal(editor.getBoundingClientRect().top,editorTop,'typing reclaims the composer anchor')}
 }
});

test('local arrival is captured on acceptance and never sent in text or receipts',()=>{
 let clock=100000;const sent=[],feed=createRoomFeed((peer,raw)=>(sent.push({peer,message:JSON.parse(raw)}),true),()=>{},()=>clock);assert(feed.send('Me','hello',['p'],'viewer'));const own=feed.entries[0];assert.equal(own.arrivedAtMs,100000);assert.deepEqual(Object.keys(sent[0].message).sort(),['id','name','text','type']);clock=170000;feed.receive('p','host',JSON.stringify({type:'ack',id:own.id}));assert.equal(own.arrivedAtMs,100000);assert.deepEqual(own.accepted,['p']);const id='00000000-0000-0000-0000-000000000123';feed.receive('p','host',JSON.stringify({type:'text',id,name:'A',text:'received'}));assert.equal(feed.entries[1].arrivedAtMs,170000);assert.deepEqual(Object.keys(sent.at(-1).message).sort(),['id','type']);clock=NaN;feed.receive('q','viewer',JSON.stringify({type:'text',id,name:'B',text:'unknown'}));assert.equal(feed.entries[2].arrivedAtMs,undefined);
});
test('chat continuation follows displayed newest-first rows while preserving arrival, controls and focus',()=>{
 const f=viewFixture(),m=createRoomTimeline(),a={...text('a'),arrivedAtMs:120000,own:true,recipients:['p'],queued:['p'],accepted:[]},b={...text('b'),arrivedAtMs:121000},separator={...clip('break'),issuedAtMs:1000};
 m.addText(a);m.addText(b);const items=m.reconcile([a,b],[]);f.view.render(items);
 const newest=f.view.directorTarget(items[1].key),older=f.view.directorTarget(items[0].key),clock=newest.children.at(-1),receipt=find(find(older,n=>n.tag==='details'),n=>n.tag==='small');
 assert.deepEqual(f.container.children,[newest,older]);assert.equal(older.dataset.chatContinuation,'true');assert.equal(newest.dataset.chatContinuation,undefined);
 const acceptedDate=new Date(b.arrivedAtMs),acceptedLabel=`${String(acceptedDate.getHours()).padStart(2,'0')}:${String(acceptedDate.getMinutes()).padStart(2,'0')}`;
 assert.equal(newest.dataset.sharedAt,acceptedLabel);assert.equal(clock.textContent,'Arrived '+acceptedLabel);
 receipt.focus();a.accepted.push('p');f.view.render(items);
 assert.equal(f.view.directorTarget(items[1].key),newest);assert.equal(newest.children.at(-1),clock);assert.equal(document.activeElement,receipt);assert.match(receipt.textContent,/Accepted by 1/);assert.equal(older.dataset.chatContinuation,'true');
 f.view.render([items[0],{key:'clip:break',type:'clip',value:separator},items[1]]);
 assert.equal(older.dataset.chatContinuation,undefined);assert.equal(newest.children.at(-1),clock);assert.equal(document.activeElement,receipt);
 f.view.render(items);assert.equal(older.dataset.chatContinuation,'true');
 f.view.render([items[1]]);assert.equal(newest.dataset.chatContinuation,undefined);assert.equal(newest.children.at(-1),clock);assert.equal(document.activeElement,f.latest);
});

test('new above counts only offscreen top-level rows, retains separated moments and preserves focus',()=>{
 let following=false;const f=viewFixture(),handlers={},panel={classList:{contains:name=>name==='media-following'&&following,add(){},remove(){},toggle(){}},contains:()=>false},viewport={innerWidth:375,innerHeight:80,scrollY:0,getComputedStyle:e=>e===f.latest?{position:e.dataset.floating==='true'?'fixed':'static',display:'block',visibility:'visible'}:{overflowY:'auto',display:'block',visibility:'visible'},addEventListener:(name,fn)=>{handlers[name]=fn},scrollBy(){}};document.defaultView=viewport;document.body={};document.documentElement={};document.getElementById=id=>id==='timeline-latest'?f.latest:null;document.querySelector=()=>null;f.container.ownerDocument=document;f.container.closest=()=>panel;f.container.getBoundingClientRect=()=>({top:0,bottom:80,height:80});let inset=12,layoutWrites=0;f.latest.getBoundingClientRect=()=>({top:viewport.innerHeight-inset-20,bottom:viewport.innerHeight-inset,left:100,right:275,width:175,height:20});f.latest.style={setProperty(name,value){layoutWrites++;if(name==='--latest-bottom')inset=parseFloat(value)},removeProperty(){inset=12}};
 const oldResizeObserver=globalThis.ResizeObserver,oldMutationObserver=globalThis.MutationObserver,resizeCallbacks=[],mutationCallbacks=[];globalThis.MutationObserver=class{constructor(fn){mutationCallbacks.push(fn)}observe(){}};globalThis.ResizeObserver=class{constructor(fn){resizeCallbacks.push(fn)}observe(){}unobserve(){}};const oldRect=Node.prototype.getBoundingClientRect;Node.prototype.getBoundingClientRect=function(){if(this.parent?.tag==='ol'){const top=this.parent.children.indexOf(this)*40-this.parent.scrollTop;return {top,bottom:top+40,height:40,left:0,right:375,width:375}}return oldRect.call(this)};
 try{f.view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{});const msg=i=>({key:'text:'+i,type:'text',value:text(String(i))}),initial=Array.from({length:5},(_,i)=>msg(i));Object.defineProperty(f.container,'scrollHeight',{configurable:true,get:()=>f.container.children.length?f.container.children.length*40:500});f.view.render([]);handlers.wheel({target:f.container});f.view.render(initial);assert.equal(f.latest.textContent,'Back to latest','first populated hydration is not new');handlers.wheel({target:f.container});const one=msg(5);f.view.render([...initial,one]);assert.equal(f.latest.textContent,'1 new · Back to latest');assert.equal(f.latest.dataset.floating,'true');const beforeOwnMutation=layoutWrites;for(let i=0;i<100;i++)mutationCallbacks.at(-1)([{target:f.latest}]);assert.equal(layoutWrites,beforeOwnMutation,'own button text mutations must not trigger observer feedback');mutationCallbacks.at(-1)([{target:f.container}]);assert(layoutWrites>beforeOwnMutation,'external feed changes still refresh placement');const focusedControl={matches:()=>false,getBoundingClientRect:()=>({top:45,bottom:70,left:100,right:275,width:175,height:25})};document.activeElement=focusedControl;handlers.focusin({target:focusedControl});assert(f.latest.getBoundingClientRect().bottom<=45,'pill avoids keyboard-focused control');viewport.innerHeight=100;handlers.resize();const afterResize=f.latest.getBoundingClientRect();assert(afterResize.bottom<=45||afterResize.top>=70,'resizing repositions around focused control');const blocker={matches:()=>false,getBoundingClientRect:()=>({top:0,bottom:viewport.innerHeight,left:0,right:viewport.innerWidth,width:viewport.innerWidth,height:viewport.innerHeight})};document.activeElement=blocker;handlers.focusin({target:blocker});assert.equal(f.latest.dataset.floating,undefined,'no safe space must not cover the focused control');assert.equal(f.latest.textContent,'1 new · Back to latest','count survives in-flow fallback');document.activeElement=null;handlers.focusin({target:null});viewport.innerHeight=80;handlers.resize();const oneRow=f.view.directorTarget(one.key),firstTime=oneRow.children.at(-1);one.value.accepted.push('p');f.view.render([...initial,one]);assert.equal(f.latest.textContent,'1 new · Back to latest');assert.equal(oneRow.children.at(-1),firstTime);
  const card={...clip('c'),issuedAtMs:1000,manifest:{sha256:'a'}},video={key:'clip:c',type:'clip',value:card},sound={key:'audio:c',type:'audio',value:audioAsset('c')};f.view.render([...initial,one,video,sound]);assert.equal(f.latest.textContent,'2 new · Back to latest','grouped sound must not add a count');
  const boundary=msg(6),picture={key:'image:c',type:'image',value:{clipId:'c',version:'semk2-clip-still/1',atMs:0,issuedAtMs:1000,width:1,height:1}};f.view.render([...initial,one,video,sound,boundary,picture]);assert.equal(f.latest.textContent,'4 new · Back to latest','separate picture is a top-level row');f.view.render([...initial,one,video,sound,picture,boundary]);assert.equal(f.latest.textContent,'4 new · Back to latest','existing rows never move to create a retroactive moment');assert.equal(f.view.directorTarget(picture.key).dataset.moment,undefined);
  f.latest.focus();const focused=f.latest;f.view.render([...initial,one,video,sound,picture]);assert.equal(f.latest,focused);assert.equal(document.activeElement,focused);assert.equal(f.latest.textContent,'3 new · Back to latest','expired row pruned');f.container.scrollTop=120;f.container._listeners.scroll();assert.equal(f.latest.textContent,'2 new · Back to latest','seeing a counted row prunes it');following=true;f.view.refreshLatest();assert.equal(f.latest.textContent,'2 new · Back to latest','media following does not erase unseen new rows');assert.equal(document.activeElement,focused);const playing={getBoundingClientRect:()=>({top:40,bottom:75,left:100,right:275,width:175,height:35})};document.getElementById=id=>id==='timeline-latest'?f.latest:id==='clip-player'?playing:null;resizeCallbacks.at(-1)();assert(f.latest.getBoundingClientRect().bottom<=40,'focused pill repositions after media resize');following=false;f.latest.click();assert.equal(f.latest.textContent,'Back to latest');assert.equal(f.latest.dataset.floating,'true','focused button remains visible');document.activeElement=null;handlers.focusin({target:null});assert.equal(f.latest.dataset.floating,undefined);assert.equal(f.container.scrollTop,0);f.view.clear();assert.equal(f.latest.textContent,'Back to latest');
 }finally{Node.prototype.getBoundingClientRect=oldRect;globalThis.ResizeObserver=oldResizeObserver;globalThis.MutationObserver=oldMutationObserver}
});

test('each video keeps the same poster slot as the single player moves between cards',()=>{
 const f=viewFixture(),m=createRoomTimeline(),a=clip('a'),b=clip('b');f.status.poster={url:'blob:verified-poster',width:640,height:360};m.addClip(a);m.addClip(b);const items=m.reconcile([],[a,b]);f.view.render(items);const first=f.view.mediaTarget({clipId:'a'}),second=f.view.mediaTarget({clipId:'b'}),image=find(first,n=>n.tag==='img');assert(first&&second);assert.equal(find(first,n=>n.tag==='figure').dataset.videoPlaceholder,'');assert.equal(image.dataset.videoPoster,'');assert.equal(image.getAttribute('src'),'blob:verified-poster');assert.equal(image.hidden,false);assert.equal(find(first,n=>n.tag==='figure').hidden,false);const player=new Node('div');first.append(player);f.view.render(items);assert.equal(f.view.mediaTarget({clipId:'a'}),first);assert.equal(image.getAttribute('src'),'blob:verified-poster');second.append(player);f.view.render(items);assert.equal(f.view.mediaTarget({clipId:'b'}),second);assert.equal(image.getAttribute('src'),'blob:verified-poster');assert.equal(player.parent,second);assert(find(first,n=>n.tag==='figure'));assert(find(second,n=>n.tag==='figure'));
});
test('video and replay show no fake poster before or after an associated image',()=>{
 const f=viewFixture(),m=createRoomTimeline(),c={...clip('c'),manifest:{sha256:'a'}},cue={id:'r',clipId:'c',manifestSha256:'a',issuedAtMs:1000,expiresAtMs:Date.now()+60000};m.addClip(c);m.addReplay(cue);f.view.render(m.reconcile([],[c],[],[],[],[cue]));const slots=[f.view.mediaTarget({clipId:'c'}),f.view.mediaTarget({clipId:'c',replayId:'r'})];assert(slots.every(Boolean));const images=slots.map(slot=>find(slot,n=>n.tag==='img'));for(const image of images){assert.equal(image.hidden,true);assert.equal(image.getAttribute('src'),null);assert.equal(image.alt,'')}
 f.status.poster={url:'blob:verified',width:640,height:360};f.view.render(m.reconcile([],[c],[],[],[],[cue]));for(const image of images){assert.equal(image.getAttribute('src'),'blob:verified');assert.notEqual(image.alt,'Video preview unavailable')}
 f.status.poster=undefined;f.view.render(m.reconcile([],[c],[],[],[],[cue]));for(const image of images){assert.equal(image.hidden,true);assert.equal(image.getAttribute('src'),null)};
});


test('timeline restoration claims only its own scroll before the focus detector observes it',()=>{
 const listeners=[];const viewport={scrollY:0,innerHeight:80,innerWidth:400,getComputedStyle:()=>({overflowY:'auto'}),addEventListener:(name,fn)=>{if(name==='scroll')listeners.push(fn)},scrollBy(options,delta){this.scrollY+=typeof options==='object'?(options.top??0):(delta??0)}};
 const doc={activeElement:null,body:new Node('body'),documentElement:new Node('html'),defaultView:viewport,createElement:tag=>new Node(tag),getElementById:()=>null};globalThis.document=doc;
 const container=new Node('ol');container.ownerDocument=doc;container.closest=()=>null;const marker=new Node(),latest=new Node('button'),director=createDirectorScroll(container),intent=createStreamScrollIntent({windowY:0,timelineY:0});
 const view=createTimelineView(container,marker,latest,()=>({available:1,local:false,busy:false}),()=>{},...Array(8).fill(undefined),director);const m=createRoomTimeline(),entries=Array.from({length:4},(_,i)=>text(String(i)));for(const entry of entries.slice(0,3))m.addText(entry);view.render(m.reconcile(entries.slice(0,3),[]));
 container.scrollTop=40;for(const listener of listeners)listener();assert.equal(intent.observe({windowY:0,timelineY:40},{window:director.ownsWindow(),timeline:director.ownsElement()}),true);
 m.addText(entries[3]);view.render(m.reconcile(entries,[]));assert.equal(container.scrollTop,80);assert.equal(director.ownsElement(),true);for(const listener of listeners)listener();assert.equal(intent.observe({windowY:0,timelineY:80},{window:director.ownsWindow(),timeline:director.ownsElement()}),false);
 container.scrollTop=120;assert.equal(director.ownsElement(),false);for(const listener of listeners)listener();assert.equal(intent.observe({windowY:0,timelineY:120},{window:director.ownsWindow(),timeline:director.ownsElement()}),true);
});


test('focus geometry uses the live media target instead of an empty poster',()=>{const f=viewFixture(),m=createRoomTimeline(),a=clip('a'),b=clip('b');m.addClip(a);m.addClip(b);f.view.render(m.reconcile([],[a,b]));const first=f.view.mediaTarget({clipId:'a'}),frame=find(first,n=>n.tag==='figure'),focus=f.view.videoTargets().find(x=>x.id==='a');assert.equal(focus.element,first);assert.notEqual(focus.element,frame);const player=new Node('div');first.append(player);assert.equal(player.parent,first);assert.equal(frame.parent,first);f.view.render(m.reconcile([],[a,b]));assert.equal(f.view.videoTargets().find(x=>x.id==='a').element,first);f.view.mediaTarget({clipId:'b'}).append(player);assert.equal(f.view.videoTargets().find(x=>x.id==='a').element,first)});
test('mounting controls preserves the reader anchor through an owned timeline correction',()=>{
 const listeners=[],viewport={scrollY:0,innerHeight:80,innerWidth:400,getComputedStyle:()=>({overflowY:'auto'}),addEventListener:(name,fn)=>{if(name==='scroll')listeners.push(fn)},scrollBy(options,delta){this.scrollY+=typeof options==='object'?(options.top??0):(delta??0)}};const doc={activeElement:null,body:new Node('body'),documentElement:new Node('html'),defaultView:viewport,createElement:tag=>new Node(tag),getElementById:()=>null};globalThis.document=doc;
 const container=new Node('ol');container.ownerDocument=doc;container.closest=()=>null;const director=createDirectorScroll(container),view=createTimelineView(container,new Node(),new Node('button'),()=>({available:1,local:false,busy:false}),()=>{},...Array(8).fill(undefined),director);const m=createRoomTimeline(),entries=[text('a'),text('b'),text('c')];for(const entry of entries)m.addText(entry);view.render(m.reconcile(entries,[]));container.scrollTop=40;for(const listener of listeners)listener();let growth=0;const anchor=container.children[1];anchor.getBoundingClientRect=()=>{const top=40-container.scrollTop+growth;return {top,bottom:top+40,height:40}};
 view.layoutMedia(()=>{growth=60});assert.equal(container.scrollTop,100);assert(director.ownsElement());
});

function latestActivationFixture({obstacle}={}) {
 const f=viewFixture(),handlers={},oldRect=Node.prototype.getBoundingClientRect;
 const panel={classList:{contains:()=>false,add(){},remove(){},toggle(){}},contains:()=>false};
 const viewport={
  innerWidth:375,innerHeight:80,scrollY:0,
  getComputedStyle:element=>element===f.latest
   ?{position:element.dataset.floating==='true'?'fixed':'static',display:'block',visibility:'visible'}
   :{overflowY:'auto',display:'block',visibility:'visible'},
  addEventListener:(name,fn)=>{handlers[name]=fn},scrollBy(){},
 };
 document.defaultView=viewport;document.body={};document.documentElement={};
 const protectedBox=new Node('video');protectedBox.getBoundingClientRect=()=>obstacle;
 document.getElementById=id=>id==='timeline-latest'?f.latest:id==='clip-player'&&obstacle?protectedBox:null;
 document.querySelector=()=>null;f.container.ownerDocument=document;f.container.closest=()=>panel;
 f.container.getBoundingClientRect=()=>({top:0,bottom:80,height:80});
 let inset=12,left,writes=0,textWrites=0,currentText='';
 Object.defineProperty(f.latest,'textContent',{configurable:true,get:()=>currentText,set:value=>{textWrites++;currentText=value}});
 f.latest.getBoundingClientRect=()=>{const compact=f.latest.dataset.compact==='true',width=compact?44:175,height=compact?44:20,x=left??(viewport.innerWidth-width)/2;return {top:viewport.innerHeight-inset-height,bottom:viewport.innerHeight-inset,left:x,right:x+width,width,height}};
 f.latest.style={setProperty(name,value){writes++;if(name==='--latest-bottom')inset=parseFloat(value);if(name==='--latest-left')left=parseFloat(value)},removeProperty(name){writes++;if(name==='--latest-bottom')inset=12;if(name==='--latest-left')left=undefined}};
 Node.prototype.getBoundingClientRect=function(){
  if(this.parent?.tag==='ol'){const top=this.parent.children.indexOf(this)*40-this.parent.scrollTop;return {top,bottom:top+40,height:40,left:0,right:375,width:375}}
  return oldRect.call(this);
 };
 f.view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{});
 const message=i=>({key:`text:${i}`,type:'text',value:text(String(i))});
 const initial=Array.from({length:5},(_,i)=>message(i));
 f.view.render([]);handlers.wheel({target:f.container});f.view.render(initial);
 handlers.wheel({target:f.container});const one=message(5);f.view.render([...initial,one]);
 return {...f,handlers,initial,one,message,setObstacle(value){obstacle=value},metrics:()=>({writes,textWrites,text:f.latest.textContent,name:f.latest.getAttribute('aria-label'),count:f.latest.dataset.count,floating:f.latest.dataset.floating,compact:f.latest.dataset.compact}),restore(){Node.prototype.getBoundingClientRect=oldRect}};
}

test('Latest pointer press holds position and label through focus, render and layout until actual click',()=>{
 const f=latestActivationFixture();
 try{
  assert.equal(f.latest.dataset.floating,'true');
  const before=f.metrics(),target=f.latest;
  f.handlers.pointerdown({button:0,target});
  target.focus();f.handlers.focusin({target});
  f.view.render([...f.initial,f.one,f.message(6)]);f.handlers.resize();f.view.refreshLatest();
  assert.equal(f.latest,target);
  assert.deepEqual(f.metrics(),before,'pressed target must not move or rewrite');
  f.handlers.pointerup({target});target.click();
  assert.equal(f.latest.textContent,'Back to latest');
  assert.equal(document.activeElement,target);
  assert(f.metrics().writes>before.writes,'click releases hold and refreshes placement');
 }finally{f.restore()}
});

test('Latest pointer cancellation releases placement and updates pending count',()=>{
 const f=latestActivationFixture();
 try{
  const before=f.metrics();f.handlers.pointerdown({button:0,target:f.latest});
  f.view.render([...f.initial,f.one,f.message(6)]);
  assert.deepEqual(f.metrics(),before);
  f.handlers.pointercancel({target:f.latest});
  assert.equal(f.latest.textContent,'2 new · Back to latest');
  assert(f.metrics().writes>before.writes);
 }finally{f.restore()}
});

test('Latest keyboard activation holds through reflow and cancelled key release times out safely',()=>{
 const f=latestActivationFixture(),realSetTimeout=globalThis.setTimeout,realClearTimeout=globalThis.clearTimeout;
 const timers=[];
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms!==500)return realSetTimeout(fn,ms,...args);const timer={fn,cleared:false};timers.push(timer);return timer};
 globalThis.clearTimeout=timer=>{if(timer&&typeof timer==='object'&&'cleared' in timer)timer.cleared=true;else realClearTimeout(timer)};
 try{
  f.latest.focus();const before=f.metrics();f.handlers.keydown({key:'Enter',target:f.latest});
  f.view.render([...f.initial,f.one,f.message(6)]);f.handlers.resize();
  assert.deepEqual(f.metrics(),before);
  f.handlers.keyup({key:'Enter',target:f.latest});assert.equal(timers.length,1);
  timers[0].fn();assert.equal(f.latest.textContent,'2 new · Back to latest');
  const next=f.metrics();f.handlers.keydown({key:' ',target:f.latest});
  f.view.render([...f.initial,f.one,f.message(6),f.message(7)]);assert.deepEqual(f.metrics(),next);
  f.handlers.keyup({key:' ',target:f.latest});f.latest.click();
  assert.equal(timers[1].cleared,true);assert.equal(f.latest.textContent,'Back to latest');
 }finally{globalThis.setTimeout=realSetTimeout;globalThis.clearTimeout=realClearTimeout;f.restore()}
});

test('clear cancels a pending Latest release timer and leaves no held placement',()=>{
 const f=latestActivationFixture(),realSetTimeout=globalThis.setTimeout,realClearTimeout=globalThis.clearTimeout;
 const timers=[];
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms!==500)return realSetTimeout(fn,ms,...args);const timer={fn,cleared:false};timers.push(timer);return timer};
 globalThis.clearTimeout=timer=>{if(timer&&typeof timer==='object'&&'cleared' in timer)timer.cleared=true;else realClearTimeout(timer)};
 try{
  f.handlers.pointerdown({button:0,target:f.latest});f.handlers.pointerup({target:f.latest});
  assert.equal(timers.length,1);f.view.clear();assert.equal(timers[0].cleared,true);
  assert.equal(f.latest.textContent,'Back to latest');
  const after=f.metrics();f.view.refreshLatest();assert(f.metrics().writes>after.writes,'clear must not leave a hold behind');
 }finally{globalThis.setTimeout=realSetTimeout;globalThis.clearTimeout=realClearTimeout;f.restore()}
});

test('Latest uses one accessible compact target only when the full label has no safe slot',()=>{
 const f=latestActivationFixture({obstacle:{left:60,right:375,top:0,bottom:80,width:315,height:80}});
 try{
  f.container.scrollTop=120;f.handlers.wheel({target:f.container});
  const target=f.latest,rect=target.getBoundingClientRect();
  assert.equal(target.dataset.compact,'true');
  assert.equal(rect.width,44);assert.equal(rect.height,44);
  assert(rect.right<=60,'compact solver must avoid the protected content');
  assert.equal(target.getAttribute('aria-label'),'1 new item above. Back to latest');
  assert.equal(target.title,target.getAttribute('aria-label'));assert.equal(target.dataset.count,'1');
  const before=f.metrics();f.handlers.pointerdown({button:0,target});target.focus();f.handlers.focusin({target});
  f.view.render([...f.initial,f.one,f.message(6)]);f.handlers.resize();
  assert.deepEqual(f.metrics(),before,'pressed compact target keeps its count, name and placement');
  f.handlers.pointercancel({target});assert.equal(target.dataset.count,'2');assert(f.view.directorTarget(f.one.key).getBoundingClientRect().bottom<=0);assert(f.view.directorTarget(f.message(6).key).getBoundingClientRect().bottom<=0);
  assert.equal(target.getAttribute('aria-label'),'2 new items above. Back to latest');
  f.setObstacle(undefined);f.view.refreshLatest();
  assert.equal(f.latest,target);assert.equal(document.activeElement,target);
  assert.equal(target.dataset.compact,undefined,'full caption returns when there is space');
  assert.match(target.textContent,/2 new/);
 }finally{f.restore()}
});

test('pending Latest stays available during persistent composer typing but not an ordinary editor',()=>{
 const f=latestActivationFixture();
 try{
  const composer=new Node('div'),editor=new Node('input');composer.parent=new Node('div');composer.append(editor);
  composer.getBoundingClientRect=()=>({left:0,right:50,top:0,bottom:10,width:50,height:10});editor.getBoundingClientRect=()=>({left:0,right:50,top:0,bottom:10,width:50,height:10});editor.matches=selector=>selector.includes('input');
  const panel=f.container.closest(),originalContains=panel.contains;panel.contains=node=>node===composer||originalContains(node);
  const originalGet=document.getElementById;document.getElementById=id=>id==='room-composer'?composer:originalGet(id);document.querySelector=selector=>selector==='#room-feed .composer'?composer:null;
  const style=document.defaultView.getComputedStyle;document.defaultView.getComputedStyle=element=>element===composer?{position:'sticky',display:'block',visibility:'visible',opacity:'1'}:style(element);
  document.activeElement=editor;f.handlers.focusin({target:editor});f.handlers.input({target:editor});
  assert.equal(f.latest.dataset.count,'1');assert.equal(f.latest.dataset.floating,'true');assert.match(f.latest.getAttribute('aria-label'),/1 new item above/);assert.equal(document.activeElement,editor);
  document.getElementById=originalGet;document.querySelector=()=>null;f.handlers.focusin({target:editor});f.handlers.input({target:editor});
  assert.equal(f.latest.dataset.floating,undefined,'ordinary inline editing remains protected');assert.equal(f.latest.dataset.count,'1');assert.equal(document.activeElement,editor);
 }finally{f.restore()}
});

test('Latest retains ordinary flow when neither full nor compact control fits safely',()=>{
 const f=latestActivationFixture({obstacle:{left:0,right:375,top:0,bottom:80,width:375,height:80}});
 try{
  assert.equal(f.latest.dataset.floating,undefined);
  assert.equal(f.latest.dataset.compact,undefined);
  assert.equal(f.latest.getAttribute('aria-label'),'1 new item above. Back to latest');
  assert.equal(f.latest.textContent,'1 new · Back to latest');
 }finally{f.restore()}
});

test('local event evidence appears as text and updates when transcript changes',()=>{const f=viewFixture(),m=createRoomTimeline(),c=clip('e');let evidence='Selected from transcript: crowd goes wild. Timing is estimated.';f.view.setEventEvidence(()=>evidence);m.addClip(c);f.view.render(m.reconcile([],[c]));const frame=f.view.videoTargets().find(x=>x.id===c.clipId).element,figure=frame.children[0],poster=figure.children[0];assert.equal(figure.dataset.videoPlaceholder,'');assert.equal(poster.dataset.videoPoster,'');const find=node=>node.textContent===evidence?node:node.children.flatMap(find);assert(find(f.container).length>0);evidence='The transcript has since changed or is unavailable.';f.view.render(m.reconcile([],[c]));assert(find(f.container).length>0);assert.equal(f.view.videoTargets().find(x=>x.id===c.clipId).element,frame);assert.equal(figure.children[0],poster)});

test('parking media claims its own reflow after cancellation but not preceding reader movement',()=>{
 for(const earlierMovement of [false,true]){
  const listeners=[],viewport={scrollY:0,innerHeight:80,innerWidth:400,getComputedStyle:()=>({overflowY:'auto'}),addEventListener:(name,fn)=>{if(name==='scroll')listeners.push(fn)},scrollBy(options,delta){this.scrollY+=typeof options==='object'?(options.top??0):(delta??0)}};
  const doc={activeElement:null,body:new Node('body'),documentElement:new Node('html'),defaultView:viewport,createElement:tag=>new Node(tag),getElementById:()=>null};globalThis.document=doc;
  const container=new Node('ol');container.ownerDocument=doc;container.closest=()=>null;const director=createDirectorScroll(container),intent=createStreamScrollIntent({windowY:0,timelineY:0});
  const view=createTimelineView(container,new Node(),new Node('button'),()=>({available:1,local:false,busy:false}),()=>{},...Array(8).fill(undefined),director);
  director.cancel();if(earlierMovement)container.scrollTop=20;
  view.layoutMedia(()=>{container.scrollTop+=40});
  const owned=director.ownsElement();assert.equal(owned,!earlierMovement);
  for(const listener of listeners)listener();
  assert.equal(intent.observe({windowY:0,timelineY:container.scrollTop},{window:director.ownsWindow(),timeline:owned}),earlierMovement);
 }
});

test('usable feed hides announced media but keeps the same staging targets until actual readiness',()=>{
 const f=viewFixture(),m=createRoomTimeline(),card={...clip('ready'),manifest:{sha256:'a'}},cue={id:'replay',clipId:'ready',manifestSha256:'a',issuedAtMs:1000,expiresAtMs:Date.now()+60000};let videoReady=false;
 f.status.local=true;f.status.available=1;f.view.setMediaUsability((kind,id)=>kind==='video'&&id==='ready'&&videoReady);m.addClip(card);m.addReplay(cue);const items=m.reconcile([],[card],[],[],[],[cue]);f.view.render(items);
 const row=rowOf(f.container,'clip','ready'),replay=rowOf(f.container,'replay','ready'),target=f.view.mediaTarget({clipId:'ready'});assert(row.hidden&&replay.hidden);assert(target&&row.contains(target));assert.equal(f.view.videoTargets().length,0);assert.equal(f.container.children.filter(x=>!x.hidden).length,0);
 videoReady=true;f.view.render(items);assert.equal(rowOf(f.container,'clip','ready'),row);assert.equal(f.view.mediaTarget({clipId:'ready'}),target);assert.equal(row.hidden,false);assert.equal(replay.hidden,false);assert.equal(f.view.videoTargets().length,2);assert.equal(f.view.videoTargets().find(item=>item.id==='ready').element,target);for(const kind of ['words','picture','sound','video'])assert.equal(find(row,n=>n.dataset.arrival===kind).hidden,true);assert.equal(f.container.children.filter(x=>!x.hidden).length,2);
});
test('image row reveals only its actual decoded image and retains its keyed node',async()=>{
 const f=viewFixture(),m=createRoomTimeline(),card={...clip('image-parent'),manifest:{sha256:'a'}},still={version:'semk2-clip-still/1',clipId:'image-parent',manifestSha256:'a',issuedAtMs:1000,atMs:1500,width:640,height:360};f.status.card=card;f.status.picture={url:'blob:image',available:true,busy:false};f.view.setMediaUsability(()=>false);m.addClip(card);m.addImage(still);f.view.render(m.reconcile([],[card],[],[],[],[],[still]));
 const row=rowOf(f.container,'image'),image=find(row,n=>n.tag==='img');assert.equal(image.loading,'eager');assert.equal(row.hidden,true);assert.equal(image.getAttribute('src'),'blob:image');image.complete=true;image.naturalWidth=640;image._listeners.load();await Promise.resolve();assert.equal(row.hidden,false);assert.equal(rowOf(f.container,'image'),row);image.naturalWidth=0;image._listeners.error();await Promise.resolve();assert.equal(row.hidden,true);
});
test('uncertain transcript words remain visible and clearly labelled; blank shells hide',()=>{
 const f=viewFixture(),bad={id:'bad',text:'uncertain words preserved.',startMs:0,endMs:100,signature:'a',revision:0,version:'semk2-transcript/2',concern:'repetitive-speech'},good={id:'good',text:'A complete clear phrase.',startMs:100,endMs:200,signature:'b',revision:0},item={key:'passage',type:'transcript',value:{members:[bad]}};f.view.setMediaUsability(()=>false);f.view.render([item]);const row=rowOf(f.container,'transcript'),review=find(row,n=>n.dataset.speechReview!==undefined);assert.equal(row.hidden,false);assert.equal(review.open,true);assert(find(row,n=>n.textContent===bad.text));assert.match(review.children[0].textContent,/may be inaccurate/);review.open=false;f.view.render([item]);assert.equal(review.open,false,'intentional disclosure choice survives rerender');f.view.render([{...item,value:{members:[bad,good]}}]);assert(find(row,n=>n.textContent===bad.text));assert(find(row,n=>n.textContent===good.text));f.view.render([{...item,value:{members:[{...bad,text:'   ',concern:undefined}]}}]);assert.equal(rowOf(f.container,'transcript'),undefined);
});
test('audio availability is not readiness, while its attached target survives later canplay',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const container=new Node('ol'),parent={...clip('audio-parent'),manifest:{sha256:'a'},expiresAtMs:Date.now()+60000},asset=audioAsset('audio-parent');let ready=false;const view=createTimelineView(container,new Node(),new Node('button'),()=>({available:1,local:true,busy:false}),()=>{},undefined,undefined,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({parent,available:1,local:true,busy:false}),playAudio:()=>{}});view.setMediaUsability((kind,id)=>kind==='audio'&&id==='audio-parent'&&ready);const model=createRoomTimeline();model.addClip(parent);model.addAudio(asset);const items=model.reconcile([],[parent],[],[],[],[],[],[asset]);view.render(items);const row=rowOf(container,'audio'),target=view.audioMediaTarget('audio-parent');assert(row.hidden&&target&&row.contains(target));ready=true;view.render(items);assert.equal(row.hidden,false);assert.equal(view.audioMediaTarget('audio-parent'),target);
});
test('first frame cannot bypass readiness; previously approved paused media survives a temporary dip',()=>{
 const f=viewFixture(),model=createRoomTimeline(),card={...clip('selected'),manifest:{sha256:'a'}};let ready=false;f.view.setMediaUsability(()=>ready);model.addClip(card);const items=model.reconcile([],[card]);f.view.render(items);const row=rowOf(f.container,'clip','selected'),target=f.view.mediaTarget({clipId:'selected'}),media=new Node('video');media.paused=true;media.readyState=2;media.currentSrc='blob:clip';media.setAttribute('src','blob:clip');target.append(media);f.container.ownerDocument={getElementById:id=>id==='clip-player'?media:null};f.view.render(items);assert.equal(row.hidden,true,'readyState 2 cannot bypass the first readiness proof');ready=true;media.readyState=3;f.view.render(items);assert.equal(row.hidden,false);ready=false;media.readyState=2;f.view.render(items);assert.equal(row.hidden,false);assert(row.contains(media));assert.equal(media.paused,true);f.view.render([{...items[0],value:{...items[0].value,manifest:{sha256:'changed'}}}]);assert.equal(row.hidden,true,'proof is fenced to the signed asset');ready=true;f.view.render(items);ready=false;media.currentSrc='blob:other';media.setAttribute('src','blob:other');f.view.render(items);assert.equal(row.hidden,true,'proof is fenced to the mounted source');
});
test('four consecutive same-source excerpts retain full words, stable correction and reset boundaries',()=>{
 const model=createRoomTimeline(),entries=Array.from({length:4},(_,i)=>transcript('g'+i,i*1000,(i+1)*1000));for(const entry of entries)model.addTranscript(entry);let rows=model.reconcile([],[],entries);assert.equal(rows.length,1);assert.deepEqual(rows[0].value.members.map(x=>x.text),entries.map(x=>x.text));const originalKey=rows[0].key,corrected={...entries[1],revision:1,text:'A longer corrected phrase kept in full',signature:'corrected'};rows=model.reconcile([],[],[entries[0],corrected,...entries.slice(2)]);assert.equal(rows[0].key,originalKey);assert.equal(rows[0].value.members[1].text,corrected.text);const fifth=transcript('g4',4000,5000);model.addTranscript(fifth);rows=model.reconcile([],[],[entries[0],corrected,...entries.slice(2),fifth]);assert.equal(rows.length,2);assert.equal(rows[1].value.members.length,1);const reset=transcript('reset',0,500);model.addTranscript(reset);rows=model.reconcile([],[],[entries[0],corrected,...entries.slice(2),fifth,reset]);assert.equal(rows.length,3);assert.deepEqual(rows.map(x=>x.value.members.length),[4,1,1]);
});

test('Latest stays hidden until a real rendered feed item exists',()=>{
 const f=viewFixture(),model=createRoomTimeline(),card={...clip('unready'),manifest:{sha256:'a'}};f.view.setMediaUsability(()=>false);model.addClip(card);f.view.render(model.reconcile([],[card]));assert.equal(f.latest.hidden,true);
 const message={id:'real',text:'A complete message',arrivedAtMs:Date.now()};f.view.render([{key:'text:real',type:'text',value:message}]);assert.equal(f.latest.hidden,false);f.view.render([]);assert.equal(f.latest.hidden,true);
});

test('feed visibility reflow is owned but a pending reader scroll is never adopted',()=>{
 const listeners=[],viewport={scrollY:0,innerHeight:80,innerWidth:400,getComputedStyle:()=>({overflowY:'auto'}),addEventListener:(name,fn)=>{if(name==='scroll')listeners.push(fn)},scrollBy(options,delta){this.scrollY+=typeof options==='object'?(options.top??0):(delta??0)}};
 const doc={activeElement:null,body:new Node('body'),documentElement:new Node('html'),defaultView:viewport,createElement:tag=>new Node(tag),getElementById:()=>null};globalThis.document=doc;
 const container=new Node('ol');container.ownerDocument=doc;container.closest=()=>null;const director=createDirectorScroll(container),intent=createStreamScrollIntent({windowY:0,timelineY:0});const view=createTimelineView(container,new Node(),new Node('button'),()=>({available:1,local:false,busy:false}),()=>{},...Array(8).fill(undefined),director);
 const item={key:'text:a',type:'text',value:text('a','visible')};view.setMediaUsability(()=>true);view.render([item]);const row=view.directorTarget(item.key);let hidden=row.hidden;Object.defineProperty(row,'hidden',{configurable:true,get:()=>hidden,set(value){const changed=hidden!==value;hidden=value;if(changed&&value)viewport.scrollY=20}});
 view.render([{...item,value:text('a','')}]);assert.equal(viewport.scrollY,20);assert.equal(intent.observe({windowY:20,timelineY:0},{window:director.ownsWindow(),timeline:director.ownsElement()}),false,'visibility reflow belongs to render');for(const listener of listeners)listener();
 viewport.scrollY=40;view.render([{...item,value:text('a','')}]);assert.equal(intent.observe({windowY:40,timelineY:0},{window:director.ownsWindow(),timeline:director.ownsElement()}),true,'an unobserved user movement remains unowned');
});

test('a sentence spanning chat is one chronological visible passage, with chat retained',()=>{
 const m=createRoomTimeline(),f=viewFixture(),chat=text('chat','Hello');
 const a=transcript('a',0,1000,{text:'He passes the ball to'}),b=transcript('b',1000,2000,{text:'the striker.'});
 m.addTranscript(a);f.view.render(m.reconcile([],[],[a]));
 assert.equal(f.container.children.filter(n=>n.dataset.entryType==='transcript'&&!n.hidden).length,0,'unfinished phrase is not a feed card');
 m.addText(chat);m.addTranscript(b);f.view.render(m.reconcile([chat],[],[a,b]));
 const rows=f.container.children.filter(n=>n.dataset.entryType==='transcript'&&!n.hidden);assert.equal(rows.length,1);
 const prose=rows[0].children[1].children[0].textContent;
 assert.equal(prose,'He passes the ball to the striker.');assert(rowOf(f.container,'text'));assert.equal(f.container.children[0],rows[0],'completed passage is the latest event');
});

test('six adjacent sentence fragments survive the four-member boundary and a correction',()=>{
 const m=createRoomTimeline(),f=viewFixture(),fragments=['One','two','three','four','five','six.'].map((v,i)=>transcript(String(i),i*1000,(i+1)*1000,{text:v}));
 for(let i=0;i<fragments.length;i++){m.addTranscript(fragments[i]);f.view.render(m.reconcile([],[],fragments.slice(0,i+1)));}
 let row=rowOf(f.container,'transcript');assert(row&&!row.hidden);let items=m.reconcile([],[],fragments);assert.equal(items.filter(x=>x.type==='transcript').length,1);assert.deepEqual(items[0].value.members.map(x=>x.text),fragments.map(x=>x.text));
 const corrected=fragments.map((v,i)=>i===1?{...v,text:'TWO',revision:1,signature:'revised'}:v);f.view.render(m.reconcile([],[],corrected));assert.equal(rowOf(f.container,'transcript'),row);assert.equal(find(row,n=>n.dataset.transcriptId==='1').children.find(n=>n.tag==='p').textContent,'TWO');
});
test('an incomplete sentence is not joined across a gap or shown as a dangling ending',()=>{
 const m=createRoomTimeline(),f=viewFixture(),a=transcript('a',0,1000,{text:'The pass to'}),b=transcript('b',12001,13001,{text:'the striker.'}),c=transcript('c',13001,14001,{text:'Another chance.'});
 for(const t of [a,b,c])m.addTranscript(t);const items=m.reconcile([],[],[a,b,c]);f.view.render(items);
 const shown=f.container.children.filter(n=>n.dataset.entryType==='transcript'&&!n.hidden);assert.equal(shown.length,1);assert(find(shown[0],n=>n.dataset.transcriptId==='c'));assert(!find(shown[0],n=>n.dataset.transcriptId==='b'));
});

test('a correction removing the only sentence ending returns the card to pending',()=>{
 const m=createRoomTimeline(),f=viewFixture(),a=transcript('a',0,1000,{text:'A finished sentence.'});m.addTranscript(a);f.view.render(m.reconcile([],[],[a]));assert(rowOf(f.container,'transcript'));
 const changed={...a,revision:1,text:'A sentence awaiting',signature:'revised'};f.view.render(m.reconcile([],[],[changed]));assert.equal(rowOf(f.container,'transcript'),undefined);
});

test('one optional pending disclosure retains exact unfinished words and correction identity',()=>{
 const m=createRoomTimeline(),f=viewFixture(),pending=new Node('details'),content=new Node('div');let requested;pending.append(content);
 document.getElementById=id=>id==='transcript-pending'?pending:id==='transcript-pending-content'?content:null;f.container.ownerDocument=document;
 globalThis.window={prompt:(_label,text)=>{requested=text;return 'Corrected sentence.'}};
 const edits=[],view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{},(id,value)=>edits.push([id,value]),()=>true);
 const a=transcript('a',0,1000,{text:'Finished. Beginning'});m.addTranscript(a);view.render(m.reconcile([],[],[a]));
 assert.equal(pending.hidden,false);assert.equal(find(content,n=>n.tag==='p').textContent,'Beginning');action(content,'correct-transcript').click();assert.equal(requested,a.text);assert.deepEqual(edits,[['a','Corrected sentence.']]);
 const b=transcript('b',1000,2000,{text:'continued.'});m.addTranscript(b);view.render(m.reconcile([],[],[a,b]));assert.equal(pending.hidden,true);assert.equal(content.children.length,0);
});

test('a short audio gap is shown in details while related speech stays in one passage',()=>{
 const m=createRoomTimeline(),f=viewFixture(),a=transcript('a',0,1000,{text:'The pass to'}),b=transcript('b',2500,3500,{text:'the striker.'});m.addTranscript(a);m.addTranscript(b);f.view.render(m.reconcile([],[],[a,b]));
 const row=rowOf(f.container,'transcript');assert.equal(row.children[1].children[0].textContent,'The pass to the striker.');const part=find(row,n=>n.dataset.transcriptId==='b');assert.equal(find(part,n=>n.className==='transcript-gap').textContent,'No excerpt for ~1.5s');
});

test('main-card correction prompts with the latest full signed excerpt including pending suffix',()=>{
 const m=createRoomTimeline(),f=viewFixture(),seen=[],edits=[];
 globalThis.window={prompt:(_label,value)=>{seen.push(value);return value}};
 const view=createTimelineView(f.container,f.announcement,f.latest,()=>f.status,()=>{},(id,value)=>edits.push([id,value]),()=>true);
 const original=transcript('a',0,1000,{text:'Finished. Beginning'});m.addTranscript(original);view.render(m.reconcile([],[],[original]));
 const row=rowOf(f.container,'transcript'),button=action(row,'correct-transcript');assert.equal(row.children[1].children[0].textContent,'Finished.');button.click();
 const corrected={...original,text:'Revised. More words',revision:1,signature:'revision'};view.render(m.reconcile([],[],[corrected]));button.click();
 assert.deepEqual(seen,['Finished. Beginning','Revised. More words']);assert.deepEqual(edits,[['a','Finished. Beginning'],['a','Revised. More words']]);
});
test('repetitive transcript shows its specific warning next to prose and preserves disclosure intent',()=>{
 const f=viewFixture(),bad={id:'bad',text:'Repeated repeated words.',startMs:0,endMs:100,signature:'a',revision:0,version:'semk2-transcript/2',concern:'repetitive-speech'},item={key:'p',type:'transcript',value:{members:[bad]}};
 f.view.render([item]);const row=rowOf(f.container,'transcript'),prose=row.children[1].children[0],details=row.children[1].children[1];
 assert.equal(prose.textContent,bad.text);assert.match(row.children[0].children[1].textContent,/repetitive words need review/);assert.equal(details.open,true);assert.match(find(details,n=>n.dataset.speechReview!==undefined).children[0].textContent,/may be inaccurate/);
 details.open=false;f.view.render([item]);assert.equal(details.open,false);assert.equal(prose.textContent,bad.text);
});

test('a correction-split pending tail still receives its continuation across chat',()=>{
 const model=createRoomTimeline(),f=viewFixture();
 const entries=['One','two','three','four','The pass to'].map((body,i)=>
  transcript(`split-${i}`,i*1000,(i+1)*1000,{text:body}));
 for(const entry of entries)model.addTranscript(entry);
 f.view.render(model.reconcile([],[],entries));
 assert.equal(rowOf(f.container,'transcript'),undefined);
 const corrected=entries.map((entry,i)=>i===3?{...entry,text:'four.',revision:1,signature:'corrected'}:entry);
 f.view.render(model.reconcile([],[],corrected));
 const chat=text('split-chat','What a pass!');model.addText(chat);
 const ending=transcript('split-ending',5000,6000,{text:'the striker.'});model.addTranscript(ending);
 const items=model.reconcile([chat],[],[...corrected,ending]);f.view.render(items);
 const tail=items.find(item=>item.type==='transcript'&&item.value.members.some(entry=>entry.id==='split-4'));
 assert.deepEqual(tail.value.members.map(entry=>entry.id),['split-4','split-ending']);
 const prose=f.container.children.filter(node=>node.dataset.entryType==='transcript')
  .map(row=>row.children[1].children[0].textContent);
 assert.deepEqual(prose,['The pass to the striker.','One two three four.']);
 assert.equal(f.container.children[1].dataset.entryType,'text');
});

test('social feed keeps one moment row while ready representations change without selecting playback',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const container=new Node('ol'),announcement=new Node(),latest=new Node('button'),calls=[];
 const parent={...clip('p'),caption:'A real caption',manifest:{sha256:'a'},issuedAtMs:1000,expiresAtMs:Date.now()+60000};
 const asset=audioAsset('p'),still={clipId:'p',manifestSha256:'a',expiresAtMs:Date.now()+60000,issuedAtMs:1000,atMs:1500,width:640,height:360};
 const state={available:1,local:false,busy:false,card:parent,poster:undefined},audio={parent,available:1,local:false,busy:false,selected:false};
 const view=createTimelineView(container,announcement,latest,()=>state,(id,action)=>calls.push([id,action]),undefined,undefined,undefined,undefined,undefined,undefined,undefined,{audioState:()=>audio,playAudio:id=>calls.push([id,'audio'])});
 const m=createRoomTimeline();m.addClip(parent);m.addAudio(asset);m.addImage(still);const items=()=>m.reconcile([],[parent],[],[],[],[],[still],[asset]);
 view.setSocialFeed(true);view.render(items());const row=container.children[0];assert.equal(container.children.length,1);assert.equal(row.dataset.postFormat,'text');const figure=find(row,n=>n.tag==='figure');assert.equal(figure.hidden,true,'text fallback has no empty media placeholder');assert.equal(row.children[0].children[1].textContent,'Shared post','caption appears as readable body rather than a duplicate heading');
 const get=action(row,'get'),videoButton=action(row,'play'),videoActions=get.parentElement;
 assert.equal(get.hidden,false);assert.equal(get.textContent,'Get video');assert(row.children[1].contains(videoActions));
 assert.notEqual(get,videoButton);assert.equal(videoButton.parentElement,videoActions);assert.equal(videoButton.hidden,true);
 get.click();assert.deepEqual(calls,[['p','get']]);calls.length=0;
 state.available=0;view.render(items());assert.match(row.children[0].children[2].textContent,/No video copy is available here yet/);assert(find(row,n=>n.textContent==='A real caption'),'useful words remain available without a holder');assert.deepEqual(calls,[],'missing-holder state never selects playback');
 state.manualFailed=true;view.render(items());assert.equal(get.hidden,false,'a failed attempt remains visible when the holder leaves');assert.match(get.textContent,/Try again/);assert.equal(get.getAttribute('aria-disabled'),'true');get.click();assert.deepEqual(calls,[]);
 state.available=1;view.render(items());assert.equal(get.getAttribute('aria-disabled'),'false');assert.doesNotMatch(row.children[0].children[2].textContent,/Waiting for a peer/);assert.equal(container.children[0],row,'returning holder repairs the same row');state.manualFailed=false;
 state.poster={url:'blob:image',width:640,height:360};const image=find(row,n=>n.tag==='img');assert.equal(image.loading,'eager','hidden local poster must decode without waiting for visibility');image.complete=true;image.naturalWidth=640;view.render(items());assert.equal(container.children[0],row);assert.equal(row.dataset.postFormat,'image');assert.equal(figure.hidden,false,'a loaded image is shown');
 state.available=0;view.render(items());assert.equal(row.dataset.postFormat,'image');assert.match(row.children[0].children[2].textContent,/No video copy is available here yet/,'image does not hide missing video status');assert.equal(action(row,'picture').hidden,false);assert.equal(get.hidden,true);
 audio.local=true;view.render(items());assert.equal(row.dataset.postFormat,'audio');assert.match(row.children[0].children[2].textContent,/No video copy is available here yet/,'audio does not hide missing video status');assert.equal(action(row,'listen').hidden,false);assert.equal(get.hidden,true);assert.deepEqual(calls,[],'waiting does not play audio or video');
 state.available=1;view.render(items());assert.doesNotMatch(row.children[0].children[2].textContent,/Waiting for a peer/,'status clears when a video holder returns');assert.equal(container.children[0],row);assert.equal(get.hidden,false,'remote video remains available alongside ready audio');assert.match(get.getAttribute('aria-label'),/^Get video:/);const audioButton=action(row,'listen');audioButton.click();assert.deepEqual(calls,[['p','audio']]);
 audio.selected=true;state.available=0;view.render(items());assert.match(row.children[0].children[2].textContent,/No video copy is available here yet/,'selected audio retains missing video status');state.available=1;view.render(items());assert.doesNotMatch(row.children[0].children[2].textContent,/Waiting for a peer/);assert.equal(get.hidden,false,'a listener can get the video without stopping audio');get.click();assert.deepEqual(calls,[['p','audio'],['p','get']]);state.local=true;state.available=0;view.render(items());assert.doesNotMatch(row.children[0].children[2].textContent,/Waiting for a peer/,'saved video never claims to be unavailable');assert.equal(row.dataset.postFormat,'audio');assert.equal(container.children[0],row);assert.equal(get.hidden,true);assert.deepEqual(calls,[['p','audio'],['p','get']]);
 assert.equal(action(row,'get'),get);assert.equal(action(row,'play'),videoButton);assert.equal(videoButton.parentElement,videoActions);
 assert.equal(videoButton.hidden,false,'ready video can be chosen without interrupting selected audio');assert.equal(videoButton.getAttribute('aria-disabled'),'false');assert.match(videoButton.getAttribute('aria-label'),/^Play video:/);videoButton.click();assert.deepEqual(calls,[['p','audio'],['p','get'],['p','play']],'only the explicit video choice requests playback');
 audio.selected=false;view.render(items());assert.equal(row.dataset.postFormat,'video');assert.equal(get.hidden,true);assert.equal(container.children.length,1);assert.deepEqual(calls,[['p','audio'],['p','get'],['p','play']]);
});

test('a ready audio choice survives video arriving before the listener presses Play',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const parent={...clip('upgrade'),manifest:{sha256:'a'},issuedAtMs:1000,expiresAtMs:Date.now()+60000};
 const video={available:1,local:false,card:parent};
 const sound={parent,available:0,local:true,selected:false};
 const container=new Node('ol'),calls=[];
 const view=createTimelineView(container,new Node(),new Node('button'),()=>video,
  (id,kind)=>calls.push([id,kind]),undefined,undefined,undefined,undefined,undefined,undefined,undefined,
  {audioState:()=>sound,playAudio:id=>calls.push([id,'audio'])});
 const items=[{key:'clip:upgrade',type:'clip',value:parent}];
 view.setSocialFeed(true);view.render(items);
 const row=container.children[0],listen=action(row,'listen');
 assert.equal(listen.hidden,false);
 listen.focus();
 video.local=true;view.render(items);
 assert.equal(row.dataset.postFormat,'video');
 assert.equal(action(row,'play').hidden,false);
 assert.equal(action(row,'listen'),listen);
 assert.equal(listen.hidden,false,'video readiness must not withdraw an unselected verified audio copy');
 assert.equal(document.activeElement,listen);
 assert.deepEqual(calls,[]);
 listen.click();assert.deepEqual(calls,[['upgrade','audio']]);
 sound.local=false;view.render(items);
 assert.equal(listen.hidden,true,'an evicted audio copy is no longer offered');
 assert.equal(action(row,'play').hidden,false);
});

test('social clip displays AI text only when its signed description binds to that clip',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const card={...clip('bound'),roomId:'room',sourceKey:'source',caption:'Sharer caption',durationMs:2000,manifest:{sha256:'hash'}};
 const entry={signature:'signed',clipId:card.clipId,roomId:card.roomId,sourceKey:card.sourceKey,manifestSha256:card.manifest.sha256,durationMs:card.durationMs,text:'The players return to position. The ball remains in play.',evidence:[{transcript:{sampleStartMs:0,sampleEndMs:1000}}]};
 let description=entry;const container=new Node('ol');
 const view=createTimelineView(container,new Node(),new Node('button'),()=>({available:0,local:false,busy:false,description}),()=>{});
 view.setSocialFeed(true);const item={key:'clip:bound',type:'clip',value:card};view.render([item]);const row=container.children[0];
 const body=row.children[1].children[0];assert.match(body.textContent,/The players return to position/);
 for(const [field,value] of Object.entries({clipId:'other',roomId:'other',sourceKey:'other',manifestSha256:'other',durationMs:3000,signature:''})){
  description={...entry,[field]:value};view.render([item]);assert.equal(container.children[0],row);assert.equal(body.textContent,'Sharer caption',field);assert(!find(row,n=>n.textContent.includes('The players return to position')),field);
 }
 description={...entry,evidence:[]};view.render([item]);assert.equal(body.textContent,'Sharer caption');
 description=entry;view.render([item]);assert.match(body.textContent,/The players return to position/);
});


test('hidden parents expose replies and retained drafts, then restore them without duplication',()=>{
 const f=viewFixture(),item={key:'clip:c',type:'clip',value:clip('c')},parent={kind:'clip',id:'c'},entry={...text('r','A reply'),author:'AAAAAAAAAAAAAAAA',parent};
 f.view.setReplies({entries:()=>[entry],send:()=>false});f.view.render([item]);let row=rowOf(f.container,'clip','c'),section=find(row,n=>n.className==='inline-replies');
 find(section,n=>n.dataset.action==='reply').onclick();const input=find(section,n=>n.tag==='textarea');input.value='my retained draft';input.focus();f.view.setMediaUsability(()=>false);
 const orphan=f.container.afterNode;assert.equal(orphan.hidden,false);assert.equal(document.activeElement,input);assert(orphan.contains(input));assert.equal(input.value,'my retained draft');
 const lines=(node)=>{let n=node.textContent==='A reply'?1:0;for(const c of node.children)n+=lines(c);return n};assert.equal(lines(orphan),1);
 f.view.setMediaUsability(()=>true);assert.equal(row.hidden,false);assert(row.contains(input));assert.equal(input.value,'my retained draft');assert.equal(orphan.hidden,true);assert.equal(lines(row),1);
 f.view.render([]);assert.equal(orphan.hidden,false);assert(orphan.contains(input));assert.equal(document.activeElement,input);find(orphan,n=>n.dataset.action==='cancel-reply').onclick();assert.equal(orphan.contains(input),false);assert.equal(orphan.hidden,false); // saved reply remains visible
});
test('transcript replies follow exact members across regrouping and orphan only after the referenced excerpt disappears',()=>{
 const f=viewFixture(),a=transcript('a',0,1000),b=transcript('b',1000,2000),parent={kind:'transcript',id:'b'},entry={...text('r','Reply to b'),author:'AAAAAAAAAAAAAAAA',parent};
 f.view.setReplies({entries:()=>[entry],send:()=>false});const one={key:'transcript:1',type:'transcript',value:{members:[b]}};f.view.render([one]);let row=rowOf(f.container,'transcript'),section=find(row,n=>n.className==='inline-replies');find(section,n=>n.dataset.action==='reply').onclick();const input=find(section,n=>n.tag==='textarea');input.value='draft for b';input.focus();
 const regroup={key:'transcript:2',type:'transcript',value:{members:[a,b]}};f.view.render([regroup]);row=rowOf(f.container,'transcript');assert(row.contains(input));assert.equal(document.activeElement,input);assert.equal(input.value,'draft for b');assert(find(row,n=>n.textContent==='Reply to b'));assert.equal(f.container.afterNode.hidden,true);
 f.view.render([{key:'transcript:3',type:'transcript',value:{members:[a]}},{key:'transcript:4',type:'transcript',value:{members:[b]}}]);row=f.container.children.find(n=>find(n,x=>x.dataset.transcriptId==='b'));assert(row.contains(input));assert(find(row,n=>n.textContent==='Reply to b'));
 f.view.render([{key:'transcript:3',type:'transcript',value:{members:[a]}}]);assert.equal(f.container.afterNode.hidden,false);assert(f.container.afterNode.contains(input));assert(find(f.container.afterNode,n=>n.textContent==='Reply to b'));assert(!find(f.container.children[0],n=>n.textContent==='Reply to b'));
});
test('receipt detail counts unconfirmed only among queued peers, including immediate rejection and later discard',()=>{
 const f=viewFixture(),e={...text('id'),own:true,author:'AAAAAAAAAAAAAAAA',recipients:['a','b','c'],queued:['a','b'],accepted:['a'],notSent:['c']};f.view.render([{key:'text:1',type:'text',value:e}]);const row=rowOf(f.container,'text'),details=find(row,n=>n.tag==='details');assert.match(find(details,n=>n.tag==='p').textContent,/1 not yet confirmed or unknown/);e.notSent.push('b');f.view.render([{key:'text:1',type:'text',value:e}]);assert.match(find(details,n=>n.tag==='p').textContent,/0 not yet confirmed or unknown/);assert.doesNotMatch(find(details,n=>n.tag==='p').textContent,/-1/);
});

test('old empty reply controls are pruned before adding the 201st post',()=>{
 const f=viewFixture();f.view.setReplies({entries:()=>[],send:()=>false});const items=Array.from({length:201},(_,i)=>({key:'text:'+i,type:'text',value:{...text(String(i)),author:'AAAAAAAAAAAAAAAA'}}));
 f.view.render(items.slice(0,200));assert.equal(f.container.children.filter(row=>find(row,n=>n.dataset.action==='reply')).length,200);
 f.view.render(items.slice(1));const newest=f.container.children.find(row=>find(row,n=>n.textContent==='message')&&find(row,n=>n.dataset.replyParent?.includes('200')));assert(newest);assert(find(newest,n=>n.dataset.action==='reply'));
});

test('a source correction preface and its statement render together in chronological order',()=>{
 const f=viewFixture(),m=createRoomTimeline();
 const a=transcript('prior',90000,100000,{text:'A player takes a shot.'});
 const heading=transcript('heading',110000,117000,{text:'[ Silence ] Correction to the earlier description.'});
 const statement=transcript('statement',120000,124000,{text:'It was a pass, not a shot.'});
 m.addTranscript(a);m.addTranscript(heading);f.view.render(m.reconcile([],[],[a,heading]));
 assert.equal(f.container.children.filter(n=>n.dataset.entryType==='transcript'&&!n.hidden).length,1,'heading is pending until it has a statement');
 m.addTranscript(statement);f.view.render(m.reconcile([],[],[a,heading,statement]));
 const rows=f.container.children.filter(n=>n.dataset.entryType==='transcript'&&!n.hidden),prose=rows.map(row=>row.children[1].children[0].textContent);
 assert.deepEqual(prose,['[ Silence ] Correction to the earlier description. It was a pass, not a shot.','A player takes a shot.']);
 const members=m.reconcile([],[],[a,heading,statement]).filter(r=>r.type==='transcript').flatMap(r=>r.value.members);assert.deepEqual(members,[a,heading,statement]);
});

test('revising a later excerpt to a pending heading keeps the earlier focused control and key',()=>{
 const f=viewFixture(),m=createRoomTimeline(),first=transcript('first',0,1000,{text:'Earlier action.'}),second=transcript('second',1000,2000,{text:'Another sentence.'}),chat=text('member');
 m.addTranscript(first);m.addTranscript(second);let items=m.reconcile([],[],[first,second]);const originalKey=items[0].key;f.view.render(items);
 const row=rowOf(f.container,'transcript'),member=find(row,n=>n.dataset.transcriptId==='first'),control=action(member,'correct-transcript');control.focus();
 const heading={...second,revision:1,signature:'revision-one',text:'Correction.'};items=m.reconcile([],[],[first,heading]);f.view.render(items);
 assert.equal(items[0].key,originalKey);assert.equal(find(row,n=>n.dataset.transcriptId==='first'),member);assert.equal(document.activeElement,control);
 m.addText(chat);const statement=transcript('after',2000,3000,{text:'It was a pass, not a shot.'});m.addTranscript(statement);items=m.reconcile([chat],[],[first,heading,statement]);f.view.render(items);
 assert.equal(document.activeElement,control);assert.equal(find(row,n=>n.dataset.transcriptId==='first'),member);
 const corrected=items.find(i=>i.type==='transcript'&&i.value.members.some(e=>e.id==='second'));assert.deepEqual(corrected.value.members.map(e=>[e.id,e.signature]),[['second','revision-one'],['after','signed']]);
 const visible=f.container.children.filter(n=>n.dataset.entryType==='transcript'&&!n.hidden).map(n=>n.children[1].children[0].textContent);assert(visible.includes('Correction. It was a pass, not a shot.'));
});


test('a Worth knowing card shows Wikipedia\'s words, says whose they are and links to the page (ADR-081)',()=>{
 const f=viewFixture(),m=createRoomTimeline(),base={model:'deepseek-flash',revision:0,edited:false,withdrawn:false,version:'semk2-commentary/2',kind:'explainer',significance:1,evidence:[{transcript:{startMs:1000,endMs:2000},quote:'Ada Marlow again'}]};
 const card={...base,id:'bg-1',headline:'Ada Marlow',text:'Ada Marlow is an English footballer who plays as a winger.\n\nSource: Wikipedia, “Ada Marlow”.'},glossary={...base,id:'bg-2',headline:'What a penalty is',text:'A penalty is a free shot from twelve yards.'};
 for(const e of [card,glossary])m.addCommentary(e);f.view.render(m.reconcile([],[],[],[card,glossary]));f.view.render(m.reconcile([],[],[],[card,glossary]));
 const rows=f.container.children.filter(row=>row.dataset.entryType==='commentary'),text=(row,value)=>find(row,n=>n.textContent===value);
 const shown=rows.find(row=>row.dataset.background==='wikipedia');assert(shown);assert(text(shown,'Worth knowing'));assert(text(shown,'Ada Marlow is an English footballer who plays as a winger.'),'the source line is shown as a link, not as body text');
 const links=[];(function walk(n){if(n.tag==='a')links.push(n);n.children.forEach(walk)})(shown);assert.equal(links.filter(link=>!link.hidden).length,1,'one visible link, however often the card is drawn');
 assert.equal(links[0].href,'https://en.wikipedia.org/wiki/Ada_Marlow');assert.equal(links[0].textContent,'Read “Ada Marlow” on Wikipedia');assert.equal(links[0].rel,'noopener noreferrer');
 assert(text(shown,'Text from Wikipedia. Related to a name heard in the programme.'));assert(text(shown,'Text from Wikipedia, CC BY-SA 4.0. The page was selected automatically.'));
 const details=find(shown,n=>n.tag==='details');assert(!find(details,n=>n===links[0]),'the link is in view, not folded away with the source quotes');
 const noPicture=find(shown,n=>n.tag==='img'&&n.className==='background-picture');assert(noPicture&&noPicture.hidden,'no picture is fetched for a card without one');
 const pictured={...card,id:'bg-3',headline:'Northfield Ground',text:'Northfield Ground is a football stadium.\n\nSource: Wikipedia, “Northfield Ground”.\n\nPicture: commons/a/ab/Northfield_Ground.jpg'},take={...base,id:'ht-1',kind:'atmosphere',headline:'Hot take',text:'That looks soft to me.'},mood={...base,id:'at-1',kind:'atmosphere',headline:'The crowd rises',text:'The noise builds around the ground.'};
 for(const e of [pictured,take,mood])m.addCommentary(e);f.view.render(m.reconcile([],[],[],[card,glossary,pictured,take,mood]));
 const all=f.container.children.filter(row=>row.dataset.entryType==='commentary'),withPicture=all.find(row=>find(row,n=>n.textContent==='Northfield Ground is a football stadium.')),image=find(withPicture,n=>n.tag==='img'&&n.className==='background-picture');
 assert.equal(image.src,'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Northfield_Ground.jpg/330px-Northfield_Ground.jpg');assert.equal(image.hidden,false);assert.equal(image.referrerPolicy,'no-referrer');assert.equal(image.alt,'','a decorative thumbnail does not repeat the headline');
 const opinion=all.find(row=>row.dataset.hotTake==='true');assert(opinion);assert(text(opinion,'Hot take · Editor’s opinion'));assert(text(opinion,'That looks soft to me.'));assert(find(opinion,n=>n.className==='card-headline').hidden,'the fixed headline is the badge, not shown twice');
 const ordinary=all.find(row=>find(row,n=>n.textContent==='The noise builds around the ground.'));assert.equal(ordinary.dataset.hotTake,undefined);assert(text(ordinary,'Atmosphere'));
 const plain=rows.find(row=>row.dataset.editorKind==='explainer'&&row!==shown);assert(text(plain,'Explainer'));assert(text(plain,'General background, not taken from the broadcast.'));assert.equal(plain.dataset.background,undefined);
});

test('delayed AI commentary shows the signed source offsets separately from arrival',()=>{
 const f=viewFixture(),m=createRoomTimeline(),entry={id:'comment-1',text:'A pass was described.',model:'deepseek-flash',revision:0,edited:false,withdrawn:false,evidence:[{transcript:{startMs:12000,endMs:18500},quote:'a pass'}]};
 m.addCommentary(entry);f.view.render(m.reconcile([],[],[],[entry]));const row=rowOf(f.container,'commentary');assert(row);assert(find(row,n=>typeof n.textContent==='string'&&n.textContent.includes('Source offsets 12.0–18.5s (may restart)')));assert(find(row,n=>typeof n.textContent==='string'&&n.textContent.includes('Arrived')));
});

test('a live-desk Editor post shows its kind, a headline and its significance; plain commentary is unchanged',()=>{
 const f=viewFixture(),m=createRoomTimeline(),base={model:'deepseek-flash',revision:0,edited:false,withdrawn:false,evidence:[{transcript:{startMs:1000,endMs:2000},quote:'points to the spot'}]};
 const desk={...base,id:'desk-1',version:'semk2-commentary/2',kind:'key-moment',headline:'Penalty given',significance:3,text:'The referee points to the spot.'},plain={...base,id:'plain-1',version:'semk2-commentary/1',text:'A pass was described.'},explainer={...base,id:'desk-2',version:'semk2-commentary/2',kind:'explainer',headline:'What a penalty is',significance:1,text:'A penalty is a free shot from twelve yards.'};
 for(const e of [desk,plain,explainer])m.addCommentary(e);f.view.render(m.reconcile([],[],[],[desk,plain,explainer]));
 const rows=f.container.children.filter(row=>row.dataset.entryType==='commentary'),text=(row,value)=>find(row,n=>n.textContent===value);
 const key=rows.find(row=>row.dataset.editorKind==='key-moment');assert(key);assert.equal(key.dataset.significance,'3');assert(text(key,'Key moment'));const headline=text(key,'Penalty given');assert(headline&&!headline.hidden);assert(!text(key,'AI can be wrong, even with exact quotes.'));
 const old=rows.find(row=>!row.dataset.editorKind);assert(old);assert(text(old,'Live text'));assert(find(old,n=>n.className==='card-headline').hidden);
 const background=rows.find(row=>row.dataset.editorKind==='explainer');assert(text(background,'Explainer'));assert(text(background,'General background, not taken from the broadcast.'));
 const link=find(key,n=>n.dataset?.action==='moment-clip');assert(link&&link.hidden,'no clip link without a signed matching clip position');
 const removed={...desk,revision:1,withdrawn:true,text:'',headline:''};f.view.render(m.reconcile([],[],[],[removed,plain,explainer]));
 const gone=f.container.children.find(row=>row.dataset.entryType==='commentary'&&find(row,n=>n.textContent==='Commentary removed'));if(gone){assert.equal(gone.dataset.editorKind,undefined);assert(find(gone,n=>n.className==='card-headline').hidden)}
});

test('restored member text does not split a pending correction passage or lose its source wording',()=>{
 const f=viewFixture(),m=createRoomTimeline(),message={...text('restored','Earlier room message'),author:'peer',arrivedAtMs:1000};
 const heading=transcript('heading',110000,117000,{text:'[ Silence ] Correction to the earlier description.'}),statement=transcript('statement',120000,124000,{text:'It was a pass, not a shot.'});
 m.addTranscript(heading);m.restoreText(message);m.addTranscript(statement);
 const items=m.reconcile([message],[],[heading,statement]);f.view.render(items);
 assert.equal(items.filter(x=>x.type==='text').length,1);const passages=items.filter(x=>x.type==='transcript');assert.equal(passages.length,1);assert.deepEqual(passages[0].value.members.map(x=>x.text),[heading.text,statement.text]);
 const visible=f.container.children.find(x=>x.dataset.entryType==='transcript'&&!x.hidden);assert(visible);assert.match(visible.children[1].children[0].textContent,/Correction to the earlier description\. It was a pass, not a shot\./);
});

test('missing shared selection falls back to other posts without deleting text or blocking a later match',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=viewFixture(),status=new Node('p'),m=createRoomTimeline(),words=text('context','Existing room context'),other={...clip('B'.repeat(43)),caption:'Another retained post'},message='This post isn’t shown in the room right now. You can browse the rest of the room.';m.addText(words);m.addClip(other);f.view.setSharedPostFallback(status);f.view.setSharedPost('clip:'+'A'.repeat(43),()=>true);f.view.render(m.reconcile([words],[other]));assert.equal(status.hidden,true);t.mock.timers.tick(2999);assert.equal(status.hidden,true);t.mock.timers.tick(1);assert.equal(status.hidden,false);assert.equal(status.textContent,message);assert.equal(f.container.children.length,2);const containsText=node=>node.textContent==='Existing room context'||node.children.some(containsText);assert(containsText(f.container));
 const selected={...clip('A'.repeat(43)),caption:'Shared post arrived'};m.addClip(selected);f.view.render(m.reconcile([words],[other,selected]));assert.equal(status.hidden,true);assert.equal(f.view.hasMatchedSharedPost(),true);f.view.render(m.reconcile([words],[other]));assert.equal(status.hidden,false);assert.equal(status.textContent,message);assert.equal(f.container.children.length,2);f.view.clear();assert.equal(status.hidden,true);t.mock.timers.tick(3000);assert.equal(status.hidden,true);
});

test('recognition passage displays concise uncertainty and sampled-audio detail',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};const card={...clip('recognition'),roomId:'room',sourceKey:'source',caption:'Recorded moment',manifest:{sha256:'hash'}};
 const description={...bound(card,'Green United are attacking, a pass into the box.'),type:'clip-audio-transcript',kind:'speech-recognition'};const container=new Node('ol'),view=createTimelineView(container,new Node(),new Node('button'),()=>({available:0,local:false,busy:false,description}),()=>{});view.setSocialFeed(true);view.render([{key:'clip:recognition',type:'clip',value:card}]);const row=container.children[0],body=row.children[1].children[0];assert.equal(body.textContent,'Recorded moment\n\nGreen United are attacking, a pass into the box.');assert(!body.textContent.includes('AI ·'));const detail=find(row,n=>n.textContent.includes("Transcript from the clip's sound."));assert(detail);assert.match(detail.textContent,/This does not describe the whole clip/);assert(!body.textContent.toLowerCase().includes('goal'));
});


test('qualified shared clip target never selects a different source or manifest',()=>{const f=viewFixture(),id='A'.repeat(43),source='S'.repeat(43),hash='a'.repeat(64),ref=`clip2:${id}:${source}:${hash}`,card={...clip(id),sourceKey:'T'.repeat(43),manifest:{sha256:hash}};f.view.setSharedPost(ref,()=>true);f.view.render([{key:'clip:'+id,type:'clip',value:card}]);assert.equal(f.view.hasMatchedSharedPost(),false);f.view.render([{key:'clip:'+id,type:'clip',value:{...card,sourceKey:source,manifest:{sha256:'b'.repeat(64)}}}]);assert.equal(f.view.hasMatchedSharedPost(),false);f.view.render([{key:'clip:'+id,type:'clip',value:{...card,sourceKey:source,manifest:{sha256:hash}}}]);assert.equal(f.view.hasMatchedSharedPost(),true)});

test('AI card retains bounded exact signed samples in existing details without duplicating recognition fallback',()=>{
 const f=viewFixture(),m=createRoomTimeline(),card={...clip('sampled'),roomId:'room',sourceKey:'source',caption:'My own concise view.',manifest:{sha256:'hash'}},raw='<b>Green passes.</b>',proof={text:raw,sampleStartMs:0,sampleEndMs:1000},description={...bound(card,'A chance is described.'),type:'ai-clip-caption',evidence:[{transcript:proof},{transcript:{...proof}}]};f.status.description=description;f.status.local=true;f.view.setSocialFeed(true);m.addClip(card);const items=()=>m.reconcile([],[card]);f.view.render(items());const row=rowOf(f.container,'clip'),details=find(row,n=>n.tag==='details'),play=action(row,'play');assert(details&&!details.open);details.open=true;play.focus();const body=row.children[1].children[0];assert.equal(body.textContent,'My own concise view.\n\nA chance is described.');let sample=find(details,n=>n.textContent.includes('Transcript ·'));assert(sample);assert.equal(sample.textContent.split(raw).length,2);assert.match(sample.textContent,/Transcript · 0\.0–1\.0s: /);assert.equal(sample.children.length,0,'sample is literal text, not markup');f.view.render(items());assert.equal(rowOf(f.container,'clip'),row);assert.equal(details.open,true);assert.equal(document.activeElement,play);
 f.status.description={...description,manifestSha256:'different'};f.view.render(items());assert.equal(find(details,n=>n.textContent.includes('Transcript ·')),undefined);f.status.description={...description,sourceKey:'other'};f.view.render(items());assert.equal(find(details,n=>n.textContent.includes('Transcript ·')),undefined);
 f.status.description={...bound(card,'A clear source sentence.'),type:'clip-audio-transcript',kind:'speech-recognition',evidence:[{transcript:{...proof,text:'A clear source sentence.'}}]};f.view.render(items());assert.equal(body.textContent,'My own concise view.\n\nA clear source sentence.');assert.equal(document.activeElement,play);
});

test('social feed keeps readable posts and local playback when all remote video holders leave', () => {
 globalThis.document = {activeElement:null, createElement:tag => new Node(tag)};
 const container = new Node('ol');
 const calls = [];
 const states = {missing:{available:1, local:false, busy:false}, saved:{available:1, local:true, busy:false}};
 const view = createTimelineView(container, new Node(), new Node('button'), id => states[id],
  (id, kind) => calls.push([id, kind]));
 view.setSocialFeed(true);
 const model = createRoomTimeline();
 const missing = {...clip('missing'), caption:'A sharer caption remains readable.'};
 const saved = {...clip('saved'), caption:'A previously saved post.'};
 const message = text('chat', 'A readable message.');
 model.addClip(missing);
 model.addClip(saved);
 model.addText(message);
 const items = () => model.reconcile([message], [missing, saved]);
 view.render(items());
 const missingRow = rowOf(container, 'clip', 'missing');
 const savedRow = rowOf(container, 'clip', 'saved');
 const chatRow = rowOf(container, 'text');
 const get = action(missingRow, 'get');
 const play = action(savedRow, 'play');
 const time = find(missingRow, node => node.className === 'card-time');
 assert.equal(get.hidden, false);
 assert.equal(play.hidden, false);
 assert.equal(missingRow.children[1].children[0].textContent, missing.caption);
 assert(find(chatRow, node => node.textContent === message.text));

 states.missing.available = 0;
 states.saved.available = 0;
 view.render(items());
 assert.equal(time.textContent, 'No video copy is available here yet.');
 assert.equal(get.hidden, true);
 assert.equal(get.getAttribute('aria-disabled'), 'true');
 get.click();
 assert.deepEqual(calls, []);
 assert.equal(missingRow.children[1].children[0].textContent, missing.caption);
 assert(find(chatRow, node => node.textContent === message.text));
 assert.equal(play.hidden, false);
 assert.equal(play.getAttribute('aria-disabled'), 'false');
 play.click();
 assert.deepEqual(calls, [['saved', 'play']]);

 states.missing.available = 1;
 view.render(items());
 assert.equal(rowOf(container, 'clip', 'missing'), missingRow);
 assert.equal(time.textContent, '');
 assert.equal(get.hidden, false);
 assert.equal(get.getAttribute('aria-disabled'), 'false');
 get.click();
 assert.deepEqual(calls, [['saved', 'play'], ['missing', 'get']]);
});

test('manual Get feedback follows the selected video and restores retry without blocking other choices',()=>{
 globalThis.document={activeElement:null,createElement:tag=>new Node(tag)};
 const a={...clip('a'),manifest:{sha256:'a'}},b={...clip('b'),manifest:{sha256:'b'}},states={a:{card:a,available:1,local:false,busy:false},b:{card:b,available:1,local:false,busy:false}},calls=[];
 const container=new Node('ol'),view=createTimelineView(container,new Node(),new Node('button'),id=>states[id],(id,kind)=>calls.push([id,kind]),undefined,undefined,undefined,undefined,undefined,undefined,undefined,{audioState:id=>({parent:states[id].card,available:1,local:true,busy:false}),playAudio:id=>calls.push([id,'audio'])});
 const items=[{key:'clip:a',type:'clip',value:a},{key:'clip:b',type:'clip',value:b}];view.setSocialFeed(true);view.render(items);const rowA=container.children.find(r=>r.dataset.clipId==='a')||container.children[0],rowB=container.children.find(r=>r.dataset.clipId==='b')||container.children[1],getA=action(rowA,'get'),getB=action(rowB,'get');
 getA.click();assert.deepEqual(calls,[['a','get']]);states.a.manualGet='queued';view.render(items);assert.equal(getA.textContent,'Video queued…');assert.equal(getA.getAttribute('aria-disabled'),'true');assert.match(getA.getAttribute('aria-label'),/^Video queued…:/);getA.click();getB.click();action(rowA,'listen').click();assert.deepEqual(calls,[['a','get'],['b','get'],['a','audio']]);
 states.a.manualGet='preparing';states.a.available=0;view.render(items);assert.equal(getA.hidden,false);assert.equal(getA.textContent,'Preparing video…');assert.match(getA.getAttribute('aria-label'),/^Preparing video…:/);
 states.a.manualGet=undefined;states.a.available=1;view.render(items);assert.equal(getA.textContent,'Get video');assert.equal(getA.getAttribute('aria-disabled'),'false');getA.click();assert.deepEqual(calls.at(-1),['a','get']);
 states.a.local=true;states.a.manualGet='preparing';view.render(items);assert.equal(getA.hidden,true);assert.equal(action(rowA,'play').getAttribute('aria-disabled'),'false');action(rowA,'play').click();assert.deepEqual(calls.at(-1),['a','play']);
});

test('durable reply restores quietly, failed send keeps text, and cancel clears it',()=>{
 const f=viewFixture(),sent=[],saved=[],parent={kind:'clip',id:'durable'},expires=Date.now()+60000;
 const item={key:'clip:durable',type:'clip',value:{...clip('durable'),signature:'signed-a',expiresAtMs:expires}};
 f.view.setReplies({entries:()=>[],send:(p,t)=>{sent.push([p,t]);return false},saveDraft:(...args)=>{saved.push(args);return true}});
 f.view.render([item]);f.view.restoreReplyDrafts([{parent,binding:'signed-a',expires,text:'Private thought'}]);
 const row=rowOf(f.container,'clip','durable'),input=find(row,n=>n.tag==='textarea'),form=find(row,n=>n.tag==='form');
 assert.equal(input.value,'Private thought');assert.notEqual(document.activeElement,input);assert.deepEqual(sent,[]);
 form.onsubmit({preventDefault(){}});assert.equal(input.value,'Private thought');assert.equal(sent.length,1);
 assert(!saved.some(x=>x[3]===''),'failed send must not clear the saved draft');
 action(row,'cancel-reply').onclick();assert.equal(input.value,'');assert(saved.some(x=>x[3]===''));
});

test('replacement media with the same id cannot receive a draft for a different signature',()=>{
 const f=viewFixture(),expires=Date.now()+60000,parent={kind:'clip',id:'same'},sent=[];
 const item=signature=>({key:'clip:same',type:'clip',value:{...clip('same'),signature,expiresAtMs:expires}});
 f.view.setReplies({entries:()=>[],send:(p,t)=>{sent.push([p,t]);return true},saveDraft:()=>true});
 f.view.render([item('old-signature')]);f.view.restoreReplyDrafts([{parent,binding:'old-signature',expires,text:'For the old clip'}]);
 f.view.render([item('new-signature')]);const row=rowOf(f.container,'clip','same'),input=find(row,n=>n.tag==='textarea');
 assert(!input||input.value!=='For the old clip');assert.deepEqual(sent,[]);
 const orphan=f.container.afterNode;assert(orphan&&!orphan.hidden);assert(find(orphan,n=>n.tag==='textarea'&&n.value==='For the old clip'));
});

test('missing parent restores as disabled draft and recovers only when matching content returns',()=>{
 const f=viewFixture(),expires=Date.now()+60000,parent={kind:'clip',id:'lost'},sent=[];
 const item={key:'clip:lost',type:'clip',value:{...clip('lost'),signature:'signed-lost',expiresAtMs:expires}};
 f.view.setReplies({entries:()=>[],send:(p,t)=>{sent.push([p,t]);return true},saveDraft:()=>true});
 f.view.render([]);f.view.restoreReplyDrafts([{parent,binding:'signed-lost',expires,text:'Still here'}]);
 const orphan=f.container.afterNode,input=find(orphan,n=>n.tag==='textarea'),form=find(orphan,n=>n.tag==='form');assert(orphan&&!orphan.hidden);assert.equal(input.value,'Still here');
 form.onsubmit({preventDefault(){}});assert.deepEqual(sent,[]);assert.equal(input.value,'Still here');
 f.view.render([item]);const row=rowOf(f.container,'clip','lost');assert(row.contains(input));assert.equal(input.value,'Still here');form.onsubmit({preventDefault(){}});assert.deepEqual(sent,[[parent,'Still here']]);
});

test('restored transcript draft remains bound to its exact grouped member',()=>{
 const f=viewFixture(),expires=Date.now()+60000,a=transcript('a',0,1000,{signature:'signed-a',expiresAtMs:expires}),b=transcript('b',1000,2000,{signature:'signed-b',expiresAtMs:expires}),parent={kind:'transcript',id:'b'},sent=[];
 f.view.setReplies({entries:()=>[],send:(p,t)=>{sent.push([p,t]);return true},saveDraft:()=>true});
 f.view.render([{key:'transcript:group',type:'transcript',value:{members:[a,b]}}]);
 f.view.restoreReplyDrafts([{parent,binding:'signed-b',expires,text:'About B'}]);
 const input=find(f.container,n=>n.tag==='textarea'&&n.value==='About B');assert(input);find(input.parent,n=>n.tag==='form')?.onsubmit({preventDefault(){}});
 assert.deepEqual(sent,[[parent,'About B']]);
});

test('a draft storage limit leaves the typed reply visible and reports failure',()=>{
 const f=viewFixture(),expires=Date.now()+60000,item={key:'clip:full',type:'clip',value:{...clip('full'),signature:'signed-full',expiresAtMs:expires}};
 f.view.setReplies({entries:()=>[],send:()=>false,saveDraft:()=>false});f.view.render([item]);
 const row=rowOf(f.container,'clip','full');action(row,'reply').onclick();const input=find(row,n=>n.tag==='textarea');input.value='Keep my words';input.oninput();
 assert.equal(input.value,'Keep my words');const status=find(row,n=>n.dataset.replyStatus!==undefined);assert.match(status.textContent,/not saved|only.*(?:page|tab)|storage|limit/i);
});

test('late decoded poster leaves existing same-card actions before the image and preserves their state', () => {
  globalThis.document = { activeElement: null, createElement: tag => new Node(tag) };
  const card = {
    ...clip('stable-poster'), roomId: 'room', sourceKey: 'source',
    manifest: { sha256: 'hash' }, issuedAtMs: 1000, expiresAtMs: Date.now() + 60000,
  };
  const state = { card, available: 1, local: true, busy: false };
  const sound = { parent: card, available: 1, local: true, selected: false };
  const container = new Node('ol');
  const calls = [];
  const view = createTimelineView(
    container, new Node(), new Node('button'), () => state,
    (id, kind) => calls.push([id, kind]),
    undefined, undefined, undefined, undefined, undefined, undefined, undefined,
    { audioState: () => sound, playAudio: id => calls.push([id, 'audio']) },
  );
  view.setSocialFeed(true);
  const items = [{ key: 'clip:stable-poster', type: 'clip', value: card }];
  view.render(items);

  const row = container.children[0];
  const media = view.mediaTarget({ clipId: card.clipId });
  const image = find(media, node => node.tag === 'img');
  const figure = find(media, node => node.tag === 'figure');
  const play = action(row, 'play');
  const audio = action(row, 'listen');
  const body = media.parentElement;
  const player = new Node('audio');
  media.append(player);
  audio.focus();
  const beforeChildren = [...body.children];
  assert(figure.hidden);

  state.poster = { url: 'blob:verified', width: 640, height: 360 };
  image.complete = true;
  image.naturalWidth = 640;
  view.render(items);

  assert.equal(action(row, 'play'), play);
  assert.equal(action(row, 'listen'), audio);
  assert.equal(document.activeElement, audio);
  assert.equal(player.parentElement, media);
  assert.equal(view.mediaTarget({ clipId: card.clipId }), media);
  assert.equal(image.getAttribute('src'), 'blob:verified');
  assert.equal(figure.hidden, false);
  assert.deepEqual(body.children, beforeChildren);
  assert(body.children.indexOf(play) < body.children.indexOf(media));
  assert(body.children.indexOf(audio) < body.children.indexOf(media));
  audio.click();
  assert.deepEqual(calls, [[card.clipId, 'audio']]);
});

test('source words for a verbatim Editor correction include the full signed ruling and restart',()=>{
 const f=viewFixture(),m=createRoomTimeline();
 const copy='Correction. The penalty has been cancelled. The forward was offside before the foul. Play restarts with a free kick for the defending side.';
 const evidence=[{transcript:{startMs:1000,endMs:9000,text:copy},quote:'The penalty has been cancelled.'}];
 const entry={version:'semk2-commentary/2',id:'full-ruling',text:copy,kind:'correction',headline:'Correction',significance:2,model:'deepseek-flash',revision:0,edited:false,withdrawn:false,evidence};
 m.addCommentary(entry);f.view.render(m.reconcile([],[],[],[entry]));
 const row=rowOf(f.container,'commentary');
 assert(find(row,n=>n.textContent===`“${copy}” — signed transcript`));
 const edited={...entry,edited:true,text:'Revised by the sharer.',revision:1};
 m.addCommentary(edited);f.view.render(m.reconcile([],[],[],[edited]));
 assert(!find(row,n=>n.textContent===`“${copy}” — signed transcript`));
});

test('the video button says how far a chosen video has got, and that it did not arrive',async()=>{
 const {build}=await import('esbuild');const b=await build({entryPoints:['src/timeline-view.ts'],bundle:true,format:'esm',platform:'node',write:false});const {getVideoLabel}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
 assert.equal(getVideoLabel(undefined),'Get video');assert.equal(getVideoLabel('queued',0.5),'Video queued…');assert.equal(getVideoLabel('preparing'),'Preparing video…');assert.equal(getVideoLabel('preparing',0),'Preparing video…');
 assert.equal(getVideoLabel('preparing',0.004),'Preparing video… 1%');assert.equal(getVideoLabel('preparing',0.416),'Preparing video… 42%');assert.equal(getVideoLabel('preparing',0.999),'Preparing video… 99%');assert.equal(getVideoLabel('preparing',1),'Preparing video…');
 assert.equal(getVideoLabel(undefined,undefined,true),'Video did not arrive · Try again');assert.equal(getVideoLabel('preparing',0.5,true),'Preparing video… 50%','a new attempt in progress replaces the mark');
});

test('a held passage completed after chat takes its actual later arrival position',()=>{
 const m=createRoomTimeline(),a=transcript('held',0,1000,{text:'The home side attacks. The ball is'}),b=transcript('continuation',1000,2000,{text:'cleared by the defender.'}),chat=text('intervening','Watching here');
 m.addTranscript(a);m.addText(chat);m.addTranscript(b);const items=m.reconcile([chat],[],[a,b]);
 assert.deepEqual(items.map(item=>item.type),['text','transcript']);assert.deepEqual(items[1].value.members.map(member=>member.text),[a.text,b.text]);
});

test('a complete held single sentence is not linked across unrelated chat',()=>{
 const m=createRoomTimeline(),a=transcript('one',0,1000,{text:'The home side attacks.'}),b=transcript('two',1000,2000,{text:'The defender clears the ball.'}),chat=text('intervening','Watching here');
 m.addTranscript(a);m.addText(chat);m.addTranscript(b);const items=m.reconcile([chat],[],[a,b]);assert.deepEqual(items.map(item=>item.type),['transcript','text','transcript']);
});

test('a new highlight in a busy room retains its conversation and Reply action', () => {
  const f = viewFixture(), timeline = createRoomTimeline(), sent = [];
  const member = 'AAAAAAAAAAAAAAAA';
  const messages = Array.from({length: 200}, (_, i) => ({...text('message-' + i), author: member}));
  const clips = Array.from({length: 25}, (_, i) => clip('highlight-' + i));
  for (const message of messages) timeline.addText(message);
  for (const card of clips.slice(0, -1)) timeline.addClip(card);
  const latest = clips.at(-1), parent = {kind: 'clip', id: latest.clipId};
  const reply = {...text('reply', 'That changed the match.'), author: member, parent};
  f.view.setReplies({entries: () => [reply], send: (target, message) => { sent.push([target, message]); return true; }});
  f.view.render(timeline.reconcile(messages, clips.slice(0, -1)));
  timeline.addClip(latest);
  f.view.render(timeline.reconcile(messages, clips));
  const row = rowOf(f.container, 'clip', latest.clipId);
  assert.ok(find(row, n => n.textContent === 'That changed the match.'), 'received reply stays with its highlight');
  assert.equal(f.container.children.filter(r => find(r, n => n.tag === 'textarea')).length, 0, 'idle posts allocate no editors');
  const button = action(row, 'reply');
  assert.ok(button, 'new highlight has Reply');
  button.onclick();
  const input = find(row, n => n.tag === 'textarea');
  input.value = 'Saw it too.';
  find(row, n => n.tag === 'form').onsubmit({preventDefault() {}});
  assert.deepEqual(sent, [[parent, 'Saw it too.']]);
});

test('the reply editor limit preserves every typed draft and releases a slot on cancellation', () => {
  const f = viewFixture();
  f.view.setReplies({entries: () => [], send: () => false});
  const items = Array.from({length:225}, (_, i) => i < 200
    ? {key:'text:'+i, type:'text', value:{...text(String(i)), author:'AAAAAAAAAAAAAAAA'}}
    : {key:'clip:'+i, type:'clip', value:clip(String(i))});
  f.view.render(items);
  const rows = [...f.container.children], last = rows.pop();
  for (const [i, row] of rows.entries()) {
    action(row, 'reply').onclick();
    find(row, n => n.tag === 'textarea').value = 'Draft ' + i;
  }
  action(last, 'reply').onclick();
  assert.equal(find(last, n => n.tag === 'textarea'), undefined);
  assert.match(find(last, n => n.dataset.replyStatus !== undefined).textContent, /finish or cancel/i);
  for (const [i, row] of rows.entries()) assert.equal(find(row, n => n.tag === 'textarea').value, 'Draft ' + i);
  action(rows[0], 'cancel-reply').onclick();
  action(last, 'reply').onclick();
  assert.equal(find(last, n => n.tag === 'textarea'), document.activeElement);
  assert.equal(find(last, n => n.dataset.replyStatus !== undefined).textContent, '');
});

test('screen-score is a text-only, clearly sourced observation separate from manual notes',()=>{
 const f=viewFixture(),m=createRoomTimeline(),now=Date.now(),board={id:'screen1',kind:'screen-score',sequence:1,revision:0,issuedAtMs:now,expiresAtMs:now+60000,score:{home:'ESP',away:'ENG',homeGoals:0,awayGoals:1,minute:44,second:12},editorial:null},note={...board,id:'note',kind:'editorial',sequence:0,score:null,editorial:{title:'Note',text:'Independent note',removed:false}};
 m.addMatch(note);m.addMatch(board);f.view.render(m.reconcile([],[],[],[],[note,board]));
 const row=f.container.children.find(r=>r.dataset.matchKind==='screen-score');
 assert(row);assert(find(row,n=>n.textContent==='Screen reading'));
 assert(find(row,n=>n.textContent==='The shared scoreboard showed ESP 0–1 ENG at 44:12 on the match clock.'));
 assert.equal(find(row,n=>n.tag==='video'),undefined);assert.equal(find(row,n=>n.tag==='audio'),undefined);assert.deepEqual(f.calls,[]);
 const newer={...board,id:'screen2',sequence:2,score:{...board.score,minute:45}};m.addMatch(newer);
 const items=m.reconcile([],[],[],[],[note,board,newer]);assert.equal(items.length,3);assert(items.some(x=>x.key==='screen-score:screen1'));assert(items.some(x=>x.value.id==='note'));assert(items.some(x=>x.key==='screen-score:screen2'));assert.equal(m.discoveryOrder('match','screen2')>0,true);
});

test('a recognition blank cannot swallow the next complete programme passage',()=>{
 const model=createRoomTimeline();
 const silent=transcript('before',7068,17068,{text:'[BLANK_AUDIO]'});
 const speech=transcript('speech',37068,45548,{text:'The blue ball rolls across the screen. It reaches the yellow square.'});
 const tail=transcript('after',47068,57068,{text:'[BLANK_AUDIO]'});
 for(const item of [silent,speech,tail])model.addTranscript(item);
 const read=(previous=silent)=>model.reconcile([],[],[previous,speech,tail]).filter(row=>row.type==='transcript');
 const inspect=(rows)=>rows.find(row=>row.value.members.some(item=>item.id===speech.id)).value;
 let rows=read();
 assert.deepEqual(rows.flatMap(row=>row.value.members.map(m=>m.id)),['before','speech','after']);
 assert.deepEqual(inspect(rows).members.map(m=>m.text),[speech.text]);
 assert(!inspect(rows).uncertainStart);
 const revised={...silent,text:'Correction: the original decision was',revision:1,signature:'new'};
 assert(inspect(read(revised)).uncertainStart,'revision of the blank restores the unfinished lead');
 assert(!inspect(read()).uncertainStart,'the current marker is again the only preceding evidence');
});

test('a recognition blank neither completes an unfinished thought nor erases mixed speech',()=>{
 for(const words of ['The decision will be','Correction:','[BLANK_AUDIO] Correction: the decision was']){
  const model=createRoomTimeline();
  const earlier=transcript('earlier',0,10000,{text:words});
  const blank=transcript('marker',10000,20000,{text:'[BLANK_AUDIO]'});
  const next=transcript('next',40000,45000,{text:'The referee allows play to continue.'});
  for(const item of [earlier,blank,next])model.addTranscript(item);
  const groups=model.reconcile([],[],[earlier,blank,next]).filter(row=>row.type==='transcript');
  assert(groups.find(row=>row.value.members[0].id==='next').value.uncertainStart);
  assert(groups.some(row=>row.value.members.some(entry=>entry.text===words)));
 }
});

test('late or revised words near a blank are evaluated in source order and within their own source',()=>{
 const model=createRoomTimeline();
 const marker=transcript('silence',10000,20000,{text:'[BLANK_AUDIO]'});
 const speech=transcript('spoken',27000,33000,{text:'An opening appears for the winger. The defender closes the gap.'});
 const unfinished=transcript('late',0,8000,{text:'The referee will decide if'});
 model.addTranscript(marker);model.addTranscript(speech);
 const inspect=items=>model.reconcile([],[],items).find(item=>item.value.members?.some(m=>m.id==='spoken')).value;
 assert(!inspect([marker,speech]).uncertainStart);
 model.addTranscript(unfinished);
 assert(inspect([marker,speech,unfinished]).uncertainStart,'older genuine unfinished speech arrived late');
 assert(inspect([speech,unfinished]).uncertainStart,'deleting a marker cannot finish the earlier words');
 const completed={...unfinished,signature:'replacement',revision:1,text:'The referee waves the players on.'};
 assert(!inspect([speech,completed]).uncertainStart,'a current complete predecessor resolves the unfinished start');
 const other={...unfinished,id:'elsewhere',sourceKey:'separate'};
 model.addTranscript(other);
 assert(!inspect([speech,completed,other]).uncertainStart,'a separate sharer cannot hold this sentence');
});

test('overlapping blank intervals or missing boundary evidence cannot clear an uncertain start',()=>{
 const long=transcript('long',0,10000,{text:'[BLANK_AUDIO]'});
 const short=transcript('short',1000,2000,{text:'[BLANK_AUDIO]'});
 const speech=transcript('speech',3000,4000,{text:'The ball breaks through the defence.'});
 for(const order of [[long,short,speech],[speech,short,long]]){
  const model=createRoomTimeline();for(const member of order)model.addTranscript(member);
  const passage=model.reconcile([],[],order).find(row=>row.value.members?.some(e=>e.id==='speech')).value;
  assert(passage.uncertainStart);
 }
 const model=createRoomTimeline();model.addTranscript(short);model.addTranscript(speech);
 assert(model.reconcile([],[],[speech])[0].value.uncertainStart,'the removed marker cannot release the passage');
 const overlapsLater=transcript('late',3500,5000,{text:'[BLANK_AUDIO]'});
 model.addTranscript(overlapsLater);
 assert(model.reconcile([],[],[speech,overlapsLater]).find(row=>row.value.members[0].id==='speech').value.uncertainStart);
});

test('automatic clip cards show usable words without placeholder or diagnostic captions', () => {
  const f = viewFixture(), model = createRoomTimeline();
  const sha = 'a'.repeat(64), now = Date.now();
  const clipWith = (id, caption) => ({...clip(id), caption, durationMs: 24000, roomId: 'r', sourceKey: 'k', issuedAtMs: now, expiresAtMs: now + 60000, manifest: {sha256: sha}});
  const clips = [
    clipWith('plain', 'Recorded moment · 2026-11-20T19:00:00Z'),
    clipWith('cue', 'Recorded moment · 2026-11-20T19:02:00Z · Audio suggests a possible moment'),
    clipWith('cut-short', 'Recorded moment · 2026-11-20T19:07:00Z · partial clip'),
    clipWith('score', 'Score: ESP ENG 0-0>0-1'),
    clipWith('cut', 'Screen: picture change'),
    clipWith('title', 'Screen: title "The Long Field"'),
    clipWith('note', '2026-11-20T19:05Z · Source: Spain v England'),
    clipWith('typed', 'What a goal that was'),
    clipWith('words', 'Recorded moment · 2026-11-20T19:09:00Z'),
    clipWith('fragment', 'Recorded moment · 2026-11-20T19:11:00Z'),
  ];
  const heard = (card, text) => ({...bound(card, text), evidence: [{transcript: {sampleStartMs: 0, sampleEndMs: 4000, text}}]});
  const descriptions = {words: heard(clips[8], 'Kane turns and shoots from the edge of the area.'), fragment: heard(clips[9], 'and then the')};
  const post = {id: 'p', version: 'semk2-commentary/2', kind: 'quote', headline: 'From the commentary', significance: 1, model: 'deepseek-flash', revision: 0,
    edited: false, withdrawn: false, text: 'A fragment and', evidence: [{transcript: {startMs: 1000, endMs: 2000, text: 'A fragment and'}, quote: 'A fragment and'}]};
  const view = createTimelineView(f.container, f.announcement, f.latest,
    id => ({available: 1, local: false, busy: false, card: clips.find(c => c.clipId === id), description: descriptions[id]}), () => {});
  view.setSocialFeed(true);
  for (const card of clips) model.addClip(card);
  model.addCommentary(post);
  view.render(model.reconcile([], clips, [], [post]));

  const visible = [];
  (function read(node, shown) {
    const here = shown && !node.hidden && node.tag !== 'details';
    if (here && typeof node.textContent === 'string' && node.textContent && !node.children.length) visible.push(node.textContent);
    for (const child of node.children) read(child, here || (shown && node.tag === 'details' && child.tag === 'summary'));
  })(f.container, true);
  const said = visible.join('\n');

  assert.doesNotMatch(said, /shared screen|available in details|possible moment|audio suggests|awaiting context|held words|source quotes/i);
  assert.doesNotMatch(said, /supplied by|clip's sound|caption:|sharer.s note|partial context|shared moment|details and options/i);
  assert.doesNotMatch(said, /Recorded moment|Screen:|Score:|Source:|A fragment and|and then the/);
  for (const natural of ['The scoreboard showed ESP 0–1 ENG.', 'The title comes up: “The Long Field”.', 'Spain v England', 'What a goal that was',
    'Kane turns and shoots from the edge of the area.']) assert(visible.includes(natural), natural);
});

test('a clip announcement with no words, copy or supplier stays out of the feed until it is useful', () => {
  const f = viewFixture(), model = createRoomTimeline();
  const card = {...clip('waiting'), caption:'Recorded moment · 2026-11-20T19:00:00Z · partial clip'};
  const state = {available:0, local:false, busy:false, card};
  const view = createTimelineView(f.container, f.announcement, f.latest, () => state, () => {});
  view.setSocialFeed(true);
  model.addClip(card);
  const items = model.reconcile([], [card], []);
  view.render(items);
  const row = rowOf(f.container,'clip');
  assert.equal(row.hidden, true);
  state.local = true;
  view.render(items);
  assert.equal(rowOf(f.container,'clip'), row);
  assert.equal(row.hidden, false);
  const details = find(row, node => node.tag === 'details');
  assert(find(details, node => /Partial context/.test(node.textContent)), 'More explains the limited capture');
});

test('restoring saved passage boundaries after transcript data keeps separately published passages separate',()=>{
 const boundaries=new Set();
 const model=createRoomTimeline(id=>boundaries.has(id));
 const entries=['first','second','third'].map((id,i)=>transcript(id,i*1000,(i+1)*1000));
 entries.forEach(entry=>model.addTranscript(entry));
 assert.deepEqual(model.reconcile([],[],entries).map(row=>row.value.members.length),[3]);
 boundaries.add('second');
 const restored=model.reconcile([],[],entries);
 assert.deepEqual(restored.map(row=>row.value.members.map(entry=>entry.id)),[['first'],['second','third']]);
});

test('saved order corrects mounted rows in place when the order arrives after the cards',()=>{
 const f=viewFixture(),model=createRoomTimeline();
 const chat=text('home'),card=clip('saved'),word=transcript('saved-word',0,1000);
 model.addText(chat);model.addClip(card);model.addTranscript(word);
 const [c,v,t]=model.reconcile([chat],[card],[word]);
 f.view.render([v,t,c]);
 const initial=[...f.container.children];
 assert.deepEqual(initial.map(el=>el.dataset.entryType),['text','transcript','clip']);
 f.view.render([c,v,t],true);
 assert.deepEqual(f.container.children,[initial[1],initial[2],initial[0]]);
});

test('saved reading anchor resolves the same signed excerpt after a historical lead joins its passage',()=>{
 const viewport={scrollY:0,innerHeight:80,innerWidth:400,getComputedStyle:()=>({overflowY:'auto'}),addEventListener(){},scrollBy(){}};
 const doc={activeElement:null,body:new Node('body'),documentElement:new Node('html'),defaultView:viewport,
   createElement:tag=>new Node(tag),getElementById:()=>null};
 globalThis.document=doc;
 const container=new Node('ol');
 container.ownerDocument=doc;
 container.closest=()=>null;
 const view=createTimelineView(container,new Node(),new Node('button'),()=>({available:1,local:false,busy:false}),()=>{});
 const lead=transcript('lead',0,1000,{text:'The referee points to',signature:'exact-lead'});
 const ending=transcript('ending',1000,4000,{text:'the centre circle. Both teams prepare for the restart.',signature:'exact-ending'});
 view.render([{type:'transcript',key:'transcript:history',value:{members:[lead,ending]}}],true);
 assert.equal(view.restoreDurableAnchor('transcript:ending','different-revision',0),undefined);
 assert.equal(view.restoreDurableAnchor('transcript:ending','exact-ending',0,true),true);
 const row=rowOf(container,'transcript');
 assert.equal(find(row,node=>node.tag==='details').open,true);
});
