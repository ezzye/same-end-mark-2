import {createGridView} from '../src/grid-view';
import {TEMPLATES} from '../src/grid-page';
import {createTimelineView} from '../src/timeline-view';
import {createClipCardStage} from '../src/clip-card-stage';
import {createMediaAnchoring} from '../src/media-anchoring';
import {captureTimelineScroll} from '../src/timeline-scroll-anchor';
import {createDirectorScroll} from '../src/director-scroll';
const $ = (s:string)=>document.querySelector(s) as HTMLElement;
const inputEvents:any[]=[]; for(const type of ['wheel','keydown','touchmove','click']) window.addEventListener(type,e=>inputEvents.push({type,trusted:e.isTrusted}),{capture:true});
const panel=$('#session-panel'), list=$('#room-timeline') as HTMLOListElement, video=$('#clip-player') as HTMLVideoElement;
const mediaEvents:any[]=[];for(const type of ['play','playing','pause','ended']) video.addEventListener(type,e=>mediaEvents.push({type,trusted:e.isTrusted,at:performance.now(),time:video.currentTime}));
const cards:any={old:{clipId:'old',caption:'Old original',durationMs:3000,totalBytes:1000,issuedAtMs:Date.now()},next:{clipId:'next',caption:'New original',durationMs:3000,totalBytes:1000,issuedAtMs:Date.now()}};
const items:any[]=[{key:'clip:old',type:'clip',value:cards.old},{key:'replay:r1',type:'replay',value:{id:'r1',clipId:'old',issuedAtMs:Date.now()}}];
const director=createDirectorScroll(list);
const grid=createGridView({list,template:TEMPLATES.standard,move:target=>director.move(target,'start')});
const view=createTimelineView(list,$('#announce'),grid.focusTarget,id=>({available:1,local:true,busy:false,card:cards[id]}),()=>{},
 undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,director);
view.setPlaceRows(grid);
view.render(items);
// Exercise both a reader within a keyed card and the original external reader.
const reader=document.createElement('div');reader.id='reader';reader.tabIndex=0;
reader.innerHTML='Reader position <button id="reader-control">Reader control</button>';
if(new URLSearchParams(location.search).get('reader')==='card'){
 const spacer=document.createElement('div');spacer.style.height='500px';
 view.directorTarget('replay:r1')!.append(spacer,reader);
}else list.insertAdjacentElement('afterend',reader);
const anchors=createMediaAnchoring(panel), first=anchors.owner('video'), second=anchors.owner('idle');
const stage=createClipCardStage({playback:$('#clip-playback'),media:video,parking:$('#clip-player-parking'),timeline:list,jump:$('#jump') as HTMLButtonElement,target:s=>view.mediaTarget(s),ready:()=>video.readyState>=2,ownsDirectorScroll:()=>director.ownsWindow(),moveOwned:target=>director.move(target,'nearest'),onFollowingMediaChange:first});
$('#jump').addEventListener('click',()=>stage.reveal());
let selected:any={clipId:'old',replayId:'r1'};
const update=()=>stage.update(selected);
const frame=()=>new Promise<void>(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())));
async function makeVideo(){
 const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const ctx=canvas.getContext('2d')!;const stream=canvas.captureStream(15), chunks:Blob[]=[];
 const rec=new MediaRecorder(stream,{mimeType:'video/webm'});rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
 const stopped=new Promise<void>((resolve,reject)=>{rec.onstop=()=>resolve();rec.onerror=()=>reject(Error('recording failed'))});rec.start();
 for(let i=0;i<35;i++){ctx.fillStyle=i%2?'#1a8548':'#294d83';ctx.fillRect(0,0,320,180);await new Promise(r=>setTimeout(r,80));}
 rec.stop();await stopped;stream.getTracks().forEach(t=>t.stop());video.src=URL.createObjectURL(new Blob(chunks,{type:'video/webm'}));video.muted=true;await new Promise<void>((resolve,reject)=>{video.onloadeddata=()=>resolve();video.onerror=()=>reject(Error('local video unavailable'));video.load()});
}
const snapshot=()=>{
 const describe=(e:Element|null|undefined)=>e?{tag:e.tagName,id:(e as HTMLElement).id||null,entryType:(e as HTMLElement).dataset.entryType||null,clipId:(e as HTMLElement).dataset.clipId||null,replayId:(e as HTMLElement).dataset.replayId||null,excluded:e.classList.contains('reader-anchor-excluded'),rect:e.getBoundingClientRect().toJSON()}:null;
 const rows=[...list.querySelectorAll(':scope > li')],chosen=captureTimelineScroll(list,rows,true),path=[];let node=chosen?.anchor||null;
 while(node){path.push(describe(node));if(node===panel)break;node=node.parentElement}
 const doc=document.scrollingElement!;
 return {scrollY,documentHeight:doc.scrollHeight,clientHeight:doc.clientHeight,maxScrollY:Math.max(0,doc.scrollHeight-doc.clientHeight),anchor:getComputedStyle(panel).overflowAnchor,active:panel.classList.contains('media-following'),readerAnchoring:panel.classList.contains('reader-anchoring'),paused:video.paused,ended:video.ended,readyState:video.readyState,card:video.closest('li')?.dataset.entryType,replayId:video.closest('li')?.dataset.replayId,clipId:video.closest('li')?.dataset.clipId,focus:(document.activeElement as HTMLElement)?.id||document.activeElement?.tagName,rect:video.getBoundingClientRect().toJSON(),display:getComputedStyle(video).display,visibility:getComputedStyle(video).visibility,reader:$('#reader').getBoundingClientRect().toJSON(),focusedRect:(document.activeElement as HTMLElement)?.getBoundingClientRect().toJSON(),height:innerHeight,rows:rows.map(describe),chosenPath:path,excluded:[...panel.querySelectorAll('.reader-anchor-excluded')].map(describe),growth:describe($('#growth'))};
};
Object.assign(window,{fixture:{inputEvents,mediaEvents,dispose:()=>{video.pause();const url=video.src;video.removeAttribute('src');video.load();if(url.startsWith('blob:'))URL.revokeObjectURL(url)},makeVideo,update,frame,snapshot,stage,video,second,selectReplay:()=>{selected={clipId:'old',replayId:'r1'};update()},selectNext:()=>{selected={clipId:'next'};update()},addNext:()=>{if(!items.some(i=>i.key==='clip:next'))items.push({key:'clip:next',type:'clip',value:cards.next});director.layout(()=>{view.render(items);view.layoutMedia(update)})},grow:()=>{$('#growth').style.height='240px';update()},resetGrowth:()=>{$('#growth').style.height='0px'},typingInsert:()=>{const d=document.createElement('div');d.textContent='Inserted above reader';d.style.height='140px';$('#growth').append(d);$('#growth').style.height='140px';update()},clear:()=>{stage.clear();view.clear()}}});
