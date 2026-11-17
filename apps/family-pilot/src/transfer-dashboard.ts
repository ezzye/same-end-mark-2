/** Read-only, panel-scoped presentation of existing local observations. */
export type TransferCounters={bytesSent?:number|string;bytesReceived?:number|string;objectsVerified?:number|string;integrityRejected?:number|string};
export type TransferSource={identity:object|undefined;counters:TransferCounters|undefined};
export type TransferSnapshot={
 skippedConnectionOptions?:number;videoReports?:[string,string][];
 now:number;room:'connected'|'connecting'|'disconnected'|'not in room';peerTotal:number;peerConnected:number;chatReady:number;
 media:TransferSource;audio:TransferSource;peerActivity:{label:string;state:string;channels:{label:string;source:TransferSource}[]}[];queue:{frames:number;bytes:number;lastFailure:string|null};retry:{attempts:number;running:boolean;pending:boolean}|null;
 recording:{identity:string|null;active:boolean;picker:boolean;track:string|null;latestMs:number|null;publishing:boolean;pending:number;failure:boolean}|null;
 publication:{state:string|null;headAgeMs:number|null;edgeMs:number|null;pending:number;pendingBytes:number}|null;
 playback:{identity:object|null;source:string|null;owner:string|null;intent:string;blocked:string|null;phase:string|null;receivedEdge:number|null;position:number|null;currentTime:number|null;paused:boolean;ended:boolean;muted:boolean;readyState:number}|null;
 clips:{known:number;memoryComplete:number;diskIndexed:number;indexedBytes:number;storageEnabled:boolean;truncated:boolean}|null;
 soundClips:{count:number;bytes:number}|null;archive:{readiness:string;gap:boolean;position:string}|null;
};
type Rate={at:number;sent:number;received:number;identity:object};
const number=(x:unknown):number|null=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:null;
const bytes=(x:number|null)=>x===null?'Unknown':x<1024?`${Math.round(x)} B`:x<1048576?`${(x/1024).toFixed(1)} KiB`:`${(x/1048576).toFixed(1)} MiB`;
const time=(x:number|null)=>x===null?'Unknown':`${x.toFixed(1)} s`;
export function createTransferReport(){
 const previous=new Map<string,Rate>();let previousVideo:{identity:string;at:number;ms:number}|undefined,previousPlayback:{identity:object;source:string;owner:string|null;at:number;position:number}|undefined;
 function wire(name:string,source:TransferSource,at:number){
  const sent=number(source.counters?.bytesSent),received=number(source.counters?.bytesReceived),identity=source.identity,old=previous.get(name);let speed='Measuring';
  if(!identity||sent===null||received===null||!Number.isFinite(at)){previous.delete(name);return 'Unavailable'}
  if(old&&old.identity===identity&&at>old.at&&at-old.at<=5000&&sent>=old.sent&&received>=old.received){const seconds=(at-old.at)/1000;speed=`${((sent-old.sent)*8/seconds/1000).toFixed(1)} kb/s sent to channels · ${((received-old.received)*8/seconds/1000).toFixed(1)} kb/s received`}
  previous.set(name,{at,sent,received,identity});return `${speed} · ${bytes(sent)} sent · ${bytes(received)} received`;
 }
 return {reset(){previous.clear();previousVideo=undefined;previousPlayback=undefined},render(s:TransferSnapshot):Array<[string,string]>{
  const recording=s.recording;let recordingProgress='Unknown';const latest=number(recording?.latestMs);if(recording?.active&&latest!==null&&recording.identity){if(previousVideo&&previousVideo.identity===recording.identity&&s.now>previousVideo.at&&s.now-previousVideo.at<=5000)recordingProgress=latest>previousVideo.ms?'Advancing since last check':latest===previousVideo.ms?'No new fragment since last check':'Recording restarted';previousVideo={identity:recording.identity,at:s.now,ms:latest}}else previousVideo=undefined;
  const rec=recording?`${recording.picker?'Waiting for selection':recording.active?'Sharing selected':'Not recording'} · audio track ${recording.track??'unknown'} · latest video fragment ${time(latest===null?null:latest/1000)} · ${recordingProgress}${recording.publishing?' · preparing a clip':''} · ${recording.pending} selected clip jobs queued${recording.failure?' · audio capture reported an error':''}`:'Not the sharer';
  const publication=s.publication?`${s.publication.state??'Unknown'} · primary sound update ${s.publication.headAgeMs===null?'unknown':`${(s.publication.headAgeMs/1000).toFixed(1)} s ago`} · published sound edge ${time(s.publication.edgeMs===null?null:s.publication.edgeMs/1000)} · ${s.publication.pending} local sound objects pending (${bytes(s.publication.pendingBytes)})`:'No primary sound update observed';
  const p=s.playback;let movement='Not measured';const position=number(p?.currentTime);
  if(p&&p.owner&&!p.paused&&!p.ended&&p.identity&&p.source&&position!==null){if(previousPlayback&&previousPlayback.identity===p.identity&&previousPlayback.source===p.source&&previousPlayback.owner===p.owner&&s.now>previousPlayback.at&&s.now-previousPlayback.at<=5000)movement=position>previousPlayback.position+.01?'Position advancing':position<previousPlayback.position-.01?'Position changed':'No advance since last check';previousPlayback={identity:p.identity,source:p.source,owner:p.owner,at:s.now,position}}else previousPlayback=undefined;
  const owner=p?.owner==='video'?'video clip':p?.owner==='audio'?'sound clip':p?.owner==='live'?'programme sound':'none';
  const playback=p?`${p.intent==='paused'?'Paused':p.ended?'Ended':p.paused?'Not playing':'Playback requested'} · ${owner} · ${p.muted?'muted':'not muted'} · ${movement}${p.blocked?' · waiting for playback':''} · received sound edge ${time(p.receivedEdge)} · sound position ${time(p.position)}`:'No sound player available';
  const clips=s.clips?`${s.clips.known}${s.clips.truncated?'+':''} known clips · ${s.clips.memoryComplete} complete in memory · ${s.clips.diskIndexed} indexed saved copies (${bytes(s.clips.indexedBytes)}) · storage ${s.clips.storageEnabled?'open':'unavailable or off'}`:'Unavailable';
  const failures:Record<string,string>={'queue-full':'queue full','expired':'message expired','peer-limit':'peer limit','clock':'clock unavailable','invalidated':'message no longer current'};const failure=s.queue.lastFailure?(failures[s.queue.lastFailure]??'unknown'):null;
  const rows:Array<[string,string]>=[['Room coordinator',s.room],['Peers',`${s.peerConnected} connected of ${s.peerTotal} known · ${s.chatReady} chat-ready`],['Clip and picture transfer',wire('media',s.media,s.now)],['Programme sound transfer',wire('audio',s.audio,s.now)],['Main object transfers',s.media.counters?`${number(s.media.counters.objectsVerified)??'Unknown'} received objects verified · ${number(s.media.counters.integrityRejected)??'Unknown'} rejected for integrity`:'Unavailable'],['Local message queue',`${s.queue.frames} waiting (${bytes(s.queue.bytes)}) · queued does not mean delivered${failure?` · latest issue: ${failure}`:''}`],['Reconnect',s.retry?`${s.retry.running?'Trying':s.retry.pending?'Waiting to retry':'Idle'} · ${s.retry.attempts} attempts`:'Not applicable'],['Recording',rec],['Sound publication',publication],['Sound playback',playback],['Clips on this device',clips],['Sound clips in memory',s.soundClips?`${s.soundClips.count} locally verified when admitted (${bytes(s.soundClips.bytes)})`:'Unavailable'],['Saved programme sound',s.archive?`${s.archive.readiness} · position ${s.archive.position}${s.archive.gap?' · gaps reported':''}`:'Count and size unavailable']];
  if(s.videoReports)rows.push(...s.videoReports);
  if(s.skippedConnectionOptions)rows.push(['Connection options',`${s.skippedConnectionOptions} connection ${s.skippedConnectionOptions===1?'option':'options'} skipped in this session.`]);
  for(const [i,peer] of s.peerActivity.slice(0,8).entries()){const values=peer.channels.slice(0,3).map((channel,j)=>`${channel.label}: ${wire(`peer-${i}-${j}`,channel.source,s.now)}`);rows.push([peer.label,`${peer.state} · ${values.length?values.join(' | '):'No transfer counters available'}`])}return rows;
 }};
}
/** Schedules only while open and visible; rendering does not change playback. */
export function createTransferDashboard(options:{panel:HTMLDetailsElement;output:HTMLElement;read:()=>TransferSnapshot;visible:()=>boolean;setTimer:(fn:()=>void,ms:number)=>ReturnType<typeof setTimeout>;clearTimer:(id:ReturnType<typeof setTimeout>)=>void;document:Document}){
 const {panel,output}=options,report=createTransferReport();let timer:ReturnType<typeof setTimeout>|undefined,active=false;
 const stop=()=>{active=false;if(timer!==undefined)options.clearTimer(timer);timer=undefined;report.reset()};
 const tick=()=>{timer=undefined;if(!active||!panel.open||!options.visible()){stop();return}try{const rows=report.render(options.read());const fragment=options.document.createDocumentFragment();for(const [label,value] of rows){const dt=options.document.createElement('dt'),dd=options.document.createElement('dd');dt.textContent=label;dd.textContent=value;fragment.append(dt,dd)}output.replaceChildren(fragment)}catch{output.textContent='Transfer information is unavailable.'}timer=options.setTimer(tick,1000)};
 const sync=()=>{if(!panel.open||!options.visible()){stop();return}if(!active){active=true;tick()}};
 panel.addEventListener('toggle',sync);options.document.addEventListener?.('visibilitychange',sync);sync();
 return {reset(){stop();output.replaceChildren();sync()},suspend(){stop();output.replaceChildren()},resume:sync,dispose(){stop();panel.removeEventListener('toggle',sync);options.document.removeEventListener?.('visibilitychange',sync)}};
}
