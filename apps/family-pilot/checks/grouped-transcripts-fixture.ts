// Deterministic DOM/component fixture, not signed or P2P evidence.
import {createRoomTimeline} from '../src/room-timeline';
import {createTimelineView} from '../src/timeline-view';
const list=document.querySelector('#room-timeline') as HTMLOListElement,latest=document.querySelector('#latest') as HTMLButtonElement,announce=document.querySelector('#announce') as HTMLElement;
const timeline=createRoomTimeline(), corrected:string[]=[];
const view=createTimelineView(list,announce,latest,()=>({available:0,local:false,busy:false}),()=>{},(id,text)=>corrected.push(id+':'+text),()=>true);
const segment=(id:string,startMs:number,endMs:number,revision=0)=>({type:'automatic-transcript',version:'semk2-transcript/1',roomId:'room',sourceKey:'source',id,revision,text:`Excerpt ${id}`,startMs,endMs,signature:'fixture'} as any);
const a=segment('a',0,9000),b=segment('b',9500,18000),c=segment('c',27000,30000),gap=segment('gap',40001,43000),overlap=segment('overlap',42000,46000);
const chat:any={id:'fixture-chat',text:'interleaved',own:false,role:'host',accepted:[],recipients:[],queued:[]};
const clip:any={clipId:'clip',manifest:{sha256:'fixture'},expiresAtMs:Date.now()+60000,caption:'fixture',durationMs:30000,totalBytes:1,issuedAtMs:Date.now()};
const image:any={type:'clip-still-card',version:'semk2-clip-still/1',clipId:'clip',manifestSha256:'fixture',expiresAtMs:clip.expiresAtMs,atMs:1000,issuedAtMs:Date.now(),width:1,height:1,imageDescriptor:{},signature:'fixture'};
const transcripts=[a,b,c,gap,overlap];timeline.addTranscript(a);timeline.addText(chat);timeline.addClip(clip);timeline.addImage(image);timeline.addTranscript(b);timeline.addTranscript(c);timeline.addTranscript(gap);timeline.addTranscript(overlap);
const render=()=>view.render(timeline.reconcile([chat],[clip],transcripts,[],[],[],[image]));render();
const rows=[...list.querySelectorAll('li[data-entry-type=transcript]')],first=rows[0],original=first?.querySelector('[data-transcript-id="a"]');
const labels=rows.map(r=>({ids:[...r.querySelectorAll<HTMLElement>('[data-transcript-id]')].map(e=>e.dataset.transcriptId),text:r.textContent}));
const control=original?.querySelector('button') as HTMLButtonElement;control?.focus();const revised=segment('a',0,9000,1);revised.text='Corrected fixture';transcripts[0]=revised;render();
const revisedNode=list.querySelector('[data-transcript-id="a"]');
Object.assign(window,{groupedFixture:{labels,stable:revisedNode===original&&revisedNode?.closest('li')===first,focus:document.activeElement===control,correctedText:revisedNode?.textContent,hasImage:!!list.querySelector('li[data-entry-type=image]'),hasChat:!!list.querySelector('li[data-entry-type=text]'),gaps:[...first!.querySelectorAll<HTMLElement>('.transcript-gap')].filter(e=>!e.hidden).map(e=>e.textContent)}});
