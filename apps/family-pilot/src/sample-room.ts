import {bar,bounce,drawMatch,kick,overLine,replayLength,replayTime,shotLength} from './sample-match';

export type Verdict='goal'|'out';
const verdictLabel=(answer:Verdict)=>answer==='goal'?'Goal':'No goal';
export const challengeCall=(hash:string):Verdict|undefined=>hash==='#call=goal'?'goal':hash==='#call=out'?'out':undefined;
// Never copy the current URL. It could be a room invitation, a follow receipt or a hosting key.
export const challengeLink=(call:Verdict)=>'https://www.sameend.com/#call='+(call==='goal'?'goal':'out');
type Stage='shot'|'vote'|'replay'|'result';
type SampleOptions={
 start():void;
 // The offline edition passes a copy of the file, never a link to unreleased behaviour.
 shareFile?:(call:Verdict)=>Promise<string>;
 incoming?:Verdict;
};

/** A fictional match and scripted chat. No recorder, device identity, room, network or persistent store. */
export function mountSampleRoom(options:SampleOptions){
 const dialog=document.getElementById('sample-room') as HTMLDialogElement|null;
 if(!dialog?.showModal)return;
 const find=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById('sample-'+id) as T;
 const canvas=find<HTMLCanvasElement>('picture'),c=canvas.getContext('2d');
 const log=find('log'),controls=find('controls'),decision=find('decision'),result=find('result');
 const pause=find<HTMLButtonElement>('pause'),sound=find<HTMLButtonElement>('sound'),live=find('status');
 const progress=find<HTMLProgressElement>('progress'),score=find('score'),share=find<HTMLButtonElement>('share');
 const manual=find<HTMLInputElement>('url'),shareNote=find('share-note'),title=find('title');
 const cheers=find('cheers'),react=find('react'),input=find<HTMLInputElement>('message');
 const incoming=()=>options.incoming??(!location.search?challengeCall(location.hash):undefined);
 let phase:Stage='shot',call:Verdict|undefined,other:Verdict|undefined;
 let frame=0,t=0,last=0,paused=false,audio:AudioContext|undefined,bed:GainNode|undefined;
 let active=0,posted=0,lastDraw=-1;
 const messages=[
  [.12,'Jo','Last kick…'],[1.49,'Leon','Come on Reds! 🔴'],[2.95,'Jo','OFF THE BAR 😱'],[3.82,'Leon','That’s in!'],
 ] as const;
 function add(name:string,words:string){
  const row=document.createElement('li'),avatar=document.createElement('b'),body=document.createElement('span');
  avatar.textContent=name[0];avatar.setAttribute('aria-hidden','true');
  const by=document.createElement('strong');by.textContent=name;
  body.append(by,document.createTextNode(words));row.append(avatar,body);
  row.className=name==='You'?'sample-own':name==='Jo'?'sample-jo':'sample-leon';
  log.append(row);if(log.childElementCount>30)log.firstElementChild?.remove();
  log.scrollTop=log.scrollHeight;
 }
 function reactWith(icon:string){
  if(!dialog?.open)return;
  add('You',icon);
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const emoji=document.createElement('span');emoji.textContent=icon;
  emoji.style.left=(22+Math.random()*54)+'%';cheers.append(emoji);
  setTimeout(()=>emoji.remove(),1300);
 }
 react.addEventListener('click',event=>{
  const button=(event.target as Element).closest('button');
  if(button?.textContent)reactWith(button.textContent);
 });
 find('chat').addEventListener('submit',e=>{
  e.preventDefault();
  const value=input.value.trim();if(value){add('You',value);input.value=''}
 });
 // A soft, synthesised crowd and short impact sounds. Start only on explicit request.
 function hush(){
  const old=audio;audio=undefined;bed=undefined;
  if(old)void old.close().catch(()=>{});
  sound.setAttribute('aria-pressed','false');sound.setAttribute('aria-label','Turn sound on');
 }
 function volume(){
  if(audio&&bed)bed.gain.setTargetAtTime(paused?0:t>bar?.145:.065,audio.currentTime,.06);
 }
 function knock(hz:number){
  if(!audio)return;
  const ctx=audio,osc=ctx.createOscillator(),g=ctx.createGain();
  osc.frequency.setValueAtTime(hz,ctx.currentTime);osc.frequency.exponentialRampToValueAtTime(hz*.63,ctx.currentTime+.09);
  g.gain.setValueAtTime(.12,ctx.currentTime);g.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.23);
  osc.connect(g).connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.24);
 }
 sound.onclick=()=>{
  if(audio){hush();return}
  try{
   const ctx=audio=new AudioContext(),noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate),data=noise.getChannelData(0);
   for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*(.72+.16*Math.sin(i*6.28/ctx.sampleRate));
   const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter();
   filter.type='bandpass';filter.frequency.value=720;filter.Q.value=.55;bed=ctx.createGain();bed.gain.value=0;
   src.buffer=noise;src.loop=true;src.connect(filter).connect(bed).connect(ctx.destination);src.start();volume();
   sound.setAttribute('aria-pressed','true');sound.setAttribute('aria-label','Mute sound');
   void ctx.resume().catch(()=>{if(ctx===audio)hush()});
  }catch{hush();live.textContent='Sound unavailable.'}
 };
 const updatePause=()=>{
  pause.textContent=paused?'▶':'Ⅱ';
  pause.setAttribute('aria-label',paused?'Resume':'Pause');
  volume();
 };
 function render(){
  const replay=phase==='replay'||phase==='result';
  const instant=replay?replayTime(t):Math.min(bounce+.22,t);
  if(c&&instant!==lastDraw){drawMatch(c,instant,replay);lastDraw=instant}
  progress.value=Math.min(1,t/(replay?replayLength:shotLength));
  if(!replay){
   while(posted<messages.length&&messages[posted][0]<=t){
    const [,who,words]=messages[posted++];add(who,words);
   }
  }
 }
 function show(next:Stage){
  const keepFocus=controls.contains(document.activeElement)||decision.contains(document.activeElement)||result.contains(document.activeElement);
  phase=next;dialog!.dataset.phase=next;
  controls.hidden=next!=='shot'&&next!=='replay';
  decision.hidden=next!=='vote';result.hidden=next!=='result';
  score.textContent=next==='shot'||next==='vote'?'RED  1 – 1  SKY   90+3′':next==='result'?'RED  2 – 1  SKY   FT':'GOAL LINE  ·  SLOW MOTION';
  if(next==='vote'){
   live.textContent='The shot hits the crossbar, bounces down and comes back out. Was it in?';
   paused=true;volume();
   if(keepFocus) find('goal').focus({preventScroll:true});
  }else if(next==='result'){
   const verdict=overLine(bounce)?'Goal':'No goal';
   find('answer').textContent=verdict+'!';
   const comparison=[call?'You · '+verdictLabel(call):'',other?'Friend · '+verdictLabel(other):''].filter(Boolean).join('     /     ');
   find('compare').textContent=comparison;share.hidden=!call;
   live.textContent=verdict+'. The whole ball crossed the line. '+comparison;
   if(!log.lastElementChild?.textContent?.endsWith('Every inch of it! ⚽'))add('Jo','Every inch of it! ⚽');
   hush();
   if(keepFocus)find('again').focus({preventScroll:true});
  }else{
   live.textContent=next==='shot'?'Penalty in stoppage time. Reds one, Sky one.':'Slow motion from the goal line.';
   if(keepFocus)pause.focus({preventScroll:true});
  }
 }
 function tick(now:number){
  if(!dialog?.open||paused)return;
  const previous=t;
  t+=Math.max(0,Math.min(100,now-last))/1000;last=now;
  if(phase==='shot'){
   if(previous<kick&&t>=kick)knock(135);
   if(previous<bar&&t>=bar){knock(710);volume()}
  }
  render();
  if(phase==='shot'&&t>=shotLength)show('vote');
  else if(phase==='replay'&&t>=replayLength)show('result');
  else frame=requestAnimationFrame(tick);
 }
 function play(replay:boolean){
  cancelAnimationFrame(frame);t=0;last=performance.now();paused=false;
  if(!replay){call=undefined;posted=0;log.replaceChildren();input.value=''}
  shareNote.textContent='';manual.hidden=true;
  show(replay?'replay':'shot');updatePause();render();frame=requestAnimationFrame(tick);
 }
 function toggle(){
  cancelAnimationFrame(frame);paused=!paused;updatePause();
  if(!paused){last=performance.now();frame=requestAnimationFrame(tick)}
 }
 pause.onclick=toggle;
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&dialog.open&&!paused)toggle()});
 find('goal').onclick=()=>{call='goal';play(true)};
 find('out').onclick=()=>{call='out';play(true)};
 find('angle').onclick=()=>play(true);
 find('again').onclick=()=>play(true);
 find('restart').onclick=()=>play(false);
 share.onclick=async()=>{
  if(!call)return;
  const id=active,url=challengeLink(call);
  manual.hidden=true;shareNote.textContent='';
  if(options.shareFile){
   const note=await options.shareFile(call);
   if(id===active)shareNote.textContent=note;
   return;
  }
  if(navigator.share)try{
   await navigator.share({title:'Was it in?',text:'I’ve made my call. What’s yours?',url});
   return;
  }catch(error){if((error as Error)?.name==='AbortError')return}
  if(id!==active)return;
  try{await navigator.clipboard.writeText(url);if(id===active)shareNote.textContent='Challenge link copied.'}
  catch{if(id===active){manual.value=url;manual.hidden=false;manual.select();shareNote.textContent='Copy the challenge link.'}}
 };
 function close(){
  active++;cancelAnimationFrame(frame);hush();
  input.value='';manual.value='';log.replaceChildren();cheers.replaceChildren();
 }
 dialog.addEventListener('close',close);
 find('exit').onclick=()=>dialog.close();
 find('start').onclick=()=>{dialog.close();options.start()};
 const opener=find<HTMLButtonElement>('open');
 function updateCard(){
  const challenge=incoming();
  find('kicker').textContent=challenge?'A friend’s call · Sample room':'Sample room';
  const hasRoute=!!location.search||!!location.hash&&!challenge;
  find('card').hidden=hasRoute;
  if(hasRoute&&dialog?.open)dialog.close();
 }
 updateCard();
 window.addEventListener('hashchange',updateCard);
 window.addEventListener('popstate',updateCard);
 window.addEventListener('pagehide',()=>{if(dialog.open)dialog.close();close()});
 opener.onclick=()=>{
  if(dialog.open)return;
  other=incoming();active++;dialog.showModal();dialog.scrollTop=0;
  title.focus({preventScroll:true});play(false);
 };
 return {
  leave(){if(dialog.open)dialog.close()},
  refresh:updateCard,
  hosting(allowed:boolean){find('start').hidden=!allowed}
 };
}
