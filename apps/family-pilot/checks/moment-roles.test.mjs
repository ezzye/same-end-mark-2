// ADR-035 moments: grouping is presentational only; entries, order and controls stay.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out=await build({stdin:{contents:"export {momentRoles,chatContinuations,streamTime,createTimelineView} from './src/timeline-view';export {stillId} from './src/clip-still-contract';",resolveDir:process.cwd(),sourcefile:'moment-test.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {momentRoles,chatContinuations,streamTime,createTimelineView,stillId}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));

const clip=id=>({key:'clip:'+id,type:'clip',value:{clipId:id,roomId:'room',sourceKey:'source',manifest:{sha256:'test-hash'},caption:'Recorded moment',issuedAtMs:1000,durationMs:2000,totalBytes:1024}});
const image=id=>({key:'image:'+id,type:'image',value:{clipId:id,version:'semk2-clip-still/1',atMs:1,issuedAtMs:1000,width:16,height:9}});
const audio=id=>({key:'audio:'+id,type:'audio',value:{clipId:id,issuedAtMs:1000,durationMs:2000,audioDescriptor:{lengthBytes:100}}});
const text=n=>({key:'text:'+n,type:'text',value:{id:'t'+n,name:'',text:'hi',role:'viewer',own:false,recipients:[],queued:[],accepted:[]}});

test('a clip with its picture and sound directly after it becomes one moment',()=>{
 const roles=momentRoles([clip('a'),image('a'),audio('a')]);
 assert.deepEqual([...roles],[['image:a','part'],['clip:a','head'],['audio:a','part']]);
});

test('parts must belong to the clip directly above them; anything else ends the moment',()=>{
 assert.equal(momentRoles([clip('a'),image('b')]).size,0,'another clip’s picture is not a part');
 assert.equal(momentRoles([clip('a'),text(1),image('a')]).size,0,'a chat line in between keeps the picture separate');
 assert.equal(momentRoles([image('a'),clip('a')]).size,0,'a picture before its clip stays separate');
 assert.equal(momentRoles([clip('a')]).size,0,'a clip alone is not a moment head');
 const roles=momentRoles([clip('a'),audio('a'),clip('b'),image('b')]);
 assert.deepEqual([...roles.entries()].sort(),[['audio:a','part'],['clip:a','head'],['clip:b','head'],['image:b','part']]);
});

test('stream times use the signed sharing time, or say they are arrival times',()=>{
 const shared=streamTime(new Date(2026,10,5,21,53,10).getTime());
 assert.deepEqual(shared,{label:'21:53',source:'shared'});
 const arrived=streamTime(undefined,new Date(2026,10,5,9,4).getTime());
 assert.deepEqual(arrived,{label:'09:04',source:'arrived'});
 assert.equal(streamTime(Number.NaN,0).source,'arrived');
});

class Node{constructor(tag='div'){this.tag=tag;this.children=[];this.parent=null;this.dataset={};this.attrs={};this.textContent='';this.style={};this.scrollTop=0;this.clientHeight=80;this.hidden=false;this.classList={add(){},remove(){},toggle(){},contains(){return false}}}append(...n){for(const x of n){x.parent=this;this.children.push(x)}}insertBefore(n,r){const i=this.children.indexOf(r);if(i<0)return this.append(n);n.parent=this;this.children.splice(i,0,n)}remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}setAttribute(k,v){this.attrs[k]=v}getAttribute(k){return this.attrs[k]??null}removeAttribute(k){delete this.attrs[k]}addEventListener(){}focus(){}contains(n){return n===this||this.children.some(x=>x.contains(n))}get isConnected(){return !!this.parent}get scrollHeight(){return 100}getBoundingClientRect(){return {top:0,bottom:10}}closest(){return null}}

test('programme labels follow each media parent without inventing a chat time or replacing cards',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),status={available:1,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),()=>status,()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({available:0,local:false,busy:false}),playAudio(){}});
 const c=clip('a'),i=image('a'),a=audio('a'),t=text(1);i.key='image:'+stillId(i.value);
 const items=[c,i,a,t];view.render(items);const original=[...container.children],media=[c,i,a].map(item=>view.directorTarget(item.key)),chat=view.directorTarget(t.key);
 const label=row=>row.children[0].children.find(n=>n.className==='programme-time');
 assert.deepEqual(original,[chat,...media],'the newest chat precedes the intact media moment');
 for(const row of media)assert.equal(label(row),undefined,'sharing time alone does not supply programme position');
 view.setProgrammeTime((kind,id)=>kind==='clip'&&id==='a'?'Clip ends ≈ 2m behind latest received sound':undefined);view.render(items);
 for(const row of media)assert.equal(label(row).textContent,'Clip ends ≈ 2m behind latest received sound');
 assert.equal(label(chat),undefined,'room chat keeps its posting context');
 view.setProgrammeTime(()=>'Programme position unknown');view.render(items);
 assert.equal(label(media[0]).textContent,'Programme position unknown');
 assert.deepEqual(container.children,original,'a source/timing update reuses reader and media targets');
 view.setProgrammeTime();view.render(items);assert.equal(label(media[0]).hidden,true,'removed provenance cannot leave a stale visible age');
});

test('moment marks follow the displayed rows while new events preserve existing card order',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),status={available:1,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),()=>status,()=>{},undefined,()=>false,undefined,()=> 'current',undefined,undefined,undefined,{audioState:()=>({available:0,local:false,busy:false}),playAudio(){}});
 const c=clip('a'),i=image('a'),a=audio('a'),t=text(1);
 i.key='image:'+stillId(i.value);
 view.render([c,i,a]);
 const [cRow,iRow,aRow]=container.children;
 assert.deepEqual([cRow.dataset.moment,iRow.dataset.moment,aRow.dataset.moment],['head','part','part']);const chipRow=cRow.children[0].children.find(n=>n.className==='arrival-chips');assert(chipRow);assert.deepEqual(chipRow.children.map(n=>n.dataset.arrival),['words','picture','sound','video']);
 assert.equal(cRow.dataset.timeSource,'shared');assert.match(cRow.dataset.sharedAt,/^\d\d:\d\d$/);const clock=cRow.children.at(-1);assert.equal(clock.textContent,'Shared '+cRow.dataset.sharedAt);
 view.render([c,t,i,a]);
 assert.equal(view.directorTarget(c.key),cRow,'rows are reused, not rebuilt');
 assert.deepEqual(container.children.slice(1),[cRow,iRow,aRow],'already displayed moment rows never move relative to one another');
 assert.equal(cRow.children.at(-1),clock);assert.equal(clock.textContent,'Shared '+cRow.dataset.sharedAt);assert.deepEqual([cRow.dataset.moment,iRow.dataset.moment,aRow.dataset.moment],['head','part','part']);
 const chat=container.children.find(n=>n.dataset.entryType==='text');assert.equal(chat.dataset.timeSource,'arrived');assert.equal(chat.children.at(-1).textContent,'Arrived '+chat.dataset.sharedAt);
 view.render([t,i,a]);assert.deepEqual(container.children,[chat,iRow,aRow]);assert.equal(iRow.dataset.moment,undefined);assert.equal(aRow.dataset.moment,undefined,'removing a moment head restores standalone presentation');
});

test('moment parts retain their own accessible content and audio target as grouping changes',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),status={available:1,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),()=>status,()=>{},undefined,()=>false,undefined,()=> 'current',undefined,undefined,undefined,{audioState:()=>({available:0,local:false,busy:false}),playAudio(){}});
 const c=clip('a'),i=image('a'),a=audio('a');i.key='image:'+stillId(i.value);
 view.render([c,i,a]);
 const [,picture,sound]=container.children, target=view.audioMediaTarget('a');
 assert.equal(picture.children[0].children[0].textContent,'Picture');
 assert.equal(sound.children[0].children[0].textContent,'Audio');
 assert.ok(target);assert.equal(target.parent.parent,sound);
 view.render([text(1),i,a]);
 assert.equal(sound.dataset.moment,undefined);assert.equal(view.audioMediaTarget('a'),target);
 view.render([c,i]);assert.equal(view.audioMediaTarget('a'),undefined);
});

test('grouped sound suppresses only a duplicate caption and restores its own context when separated',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),c=clip('a'),a=audio('a');c.value.signature='signed-parent';const description={clipId:'a',roomId:'room',sourceKey:'source',manifestSha256:'test-hash',durationMs:2000,text:'A sampled description',evidence:[{transcript:{sampleStartMs:0,sampleEndMs:1000}}],signature:'signed-caption'},video={card:c.value,available:1,local:true,busy:false,description};
 let audioDescription=description,audioParent=c.value;
 const view=createTimelineView(container,new Node(),new Node('button'),()=>video,()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({parent:audioParent,description:audioDescription,available:1,local:true,busy:false}),playAudio(){}});
 view.render([c,a]);const sound=container.children[1],caption=sound.children[1].children[1];assert.equal(caption.hidden,true);assert.equal(caption.textContent,description.text);
 audioDescription={...description,evidence:[{quote:'different proof'}]};view.render([c,a]);assert.equal(caption.hidden,false,'different evidence must remain visible');
 audioDescription={...description,signature:'other-signature'};view.render([c,a]);assert.equal(caption.hidden,false,'different signature must remain visible');
 audioDescription=description;audioParent={...c.value,signature:'other-parent'};view.render([c,a]);assert.equal(caption.hidden,false,'different parent must remain visible');audioParent=c.value;
 audioDescription={...description,text:'Different audio context'};view.render([c,a]);assert.equal(caption.hidden,false);assert.equal(caption.textContent,'Different audio context');
 audioDescription=description;view.render([text(2),a]);assert.equal(caption.hidden,false);assert.equal(caption.textContent,description.text);
});

test('removing a separator never regroups or reparents already displayed media',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),c=clip('a'),i=image('a'),a=audio('a'),separator=text(1);i.key='image:'+stillId(i.value);
 const status={available:1,local:false,busy:false};
 const view=createTimelineView(container,new Node(),new Node('button'),()=>status,()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({available:0,local:false,busy:false}),playAudio(){}});
 view.render([c,separator,i,a]);
 const video=view.directorTarget(c.key),picture=view.directorTarget(i.key),sound=view.directorTarget(a.key),chat=view.directorTarget(separator.key);
 assert.deepEqual(container.children,[sound,picture,chat,video]);
 const videoTarget=view.mediaTarget({clipId:'a'}),audioTarget=view.audioMediaTarget('a'),player=new Node('video'),audioPlayer=new Node('audio');
 videoTarget.append(player);audioTarget.append(audioPlayer);
 let insertions=0;const append=container.append.bind(container),insertBefore=container.insertBefore.bind(container);
 container.append=(...nodes)=>{insertions+=nodes.length;append(...nodes)};container.insertBefore=(node,reference)=>{insertions++;insertBefore(node,reference)};
 view.render([c,i,a]);
 assert.deepEqual(container.children,[sound,picture,video],'removal preserves the relative order of surviving rows');
 assert.equal(insertions,0,'no surviving card is removed and reinserted');
 for(const row of [video,picture,sound])assert.equal(row.dataset.moment,undefined,'parts above their clip remain standalone');
 assert.equal(view.mediaTarget({clipId:'a'}),videoTarget);assert.equal(view.audioMediaTarget('a'),audioTarget);
 assert.equal(player.parent,videoTarget);assert.equal(audioPlayer.parent,audioTarget);
 assert.equal(videoTarget.parent.parent,video);assert.equal(audioTarget.parent.parent,sound);
});

test('chat timestamps group only consecutive known arrivals in the same actual local minute',()=>{
 const old=process.env.TZ;process.env.TZ='Europe/London';try{const item=(key,arrival)=>({key,type:'text',value:{...text(key).value,arrivedAtMs:arrival}}),base=Date.parse('2026-10-25T00:30:05Z'),same=base+20000,later=base+60000,repeated=Date.parse('2026-10-25T01:30:05Z');const a=item('a',base),b=item('b',same),c=item('c',later),d=item('d',repeated),unknown=item('u',undefined),unknown2=item('v',undefined);assert.deepEqual([...chatContinuations([a,b,c,d,unknown,unknown2])],['b']);assert.equal(new Date(base).getHours(),new Date(repeated).getHours());assert.notEqual(new Date(base).getTimezoneOffset(),new Date(repeated).getTimezoneOffset());assert.equal(chatContinuations([a,clip('break'),b]).size,0);assert.equal(chatContinuations([a,item('invalid',NaN),b]).size,0);assert.equal(chatContinuations([item('day1',base),item('day2',base+86400000)]).size,0)}finally{if(old===undefined)delete process.env.TZ;else process.env.TZ=old}
});

test('possible moment titles and partial warnings survive AI enrichment across media rows',()=>{
 globalThis.document={activeElement:null,createElement:t=>new Node(t)};
 const container=new Node('ol'),caption='Recorded moment · about 2026-11-04T12:34:56.123Z · Audio suggests a possible moment · partial context';
 const c=clip('possible');c.value.caption=caption;c.value.manifest={sha256:'test-hash'};
 const i=image('possible');i.key='image:'+stillId(i.value);const a=audio('possible');
 const r={type:'replay',key:'replay:one',value:{id:'one',clipId:'possible',issuedAtMs:2000}};
 let description;
 const status=()=>({available:1,local:true,busy:false,card:c.value,description});
 const view=createTimelineView(container,new Node(),new Node('button'),status,()=>{},undefined,()=>false,undefined,undefined,undefined,undefined,undefined,{audioState:()=>({...status(),parent:c.value}),playAudio(){}});
 const items=[c,i,a,r];view.render(items);const original=[...container.children],video=view.directorTarget(c.key),sound=view.directorTarget(a.key),replay=view.directorTarget(r.key);
 const all=n=>[n,...n.children.flatMap(all)];
 const shown=n=>{for(let p=n;p;p=p.parent)if(p.hidden||p.tag==='details')return false;return true};
 const title=row=>all(row).find(n=>n.tag==='strong').textContent;
 for(const row of original)assert.match(title(row),/^Possible moment · first shared /);
 assert(video.children[0].children.some(n=>n.className==='card-time'&&/Partial context/.test(n.textContent)));
 description={clipId:'possible',roomId:'room',sourceKey:'source',manifestSha256:'test-hash',durationMs:2000,signature:'signed-caption',text:'The audio describes a save.',evidence:[{transcript:{sampleStartMs:0,sampleEndMs:1000}}]};
 view.render(items);assert.deepEqual(container.children,original);
 assert(all(video).some(n=>shown(n)&&/AI · from audio: The audio describes a save/.test(n.textContent)));
 assert(all(video).some(n=>shown(n)&&/Partial context/.test(n.textContent)));
 for(const row of [sound,replay])assert(all(row).some(n=>shown(n)&&/Partial context/.test(n.textContent)));
 for(const row of original)assert.match(title(row),/^Possible moment · first shared /);
 assert.equal(c.value.caption,caption);
});
