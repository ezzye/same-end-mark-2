// Execute the actual app snapshot adapter against controlled live room boundaries.
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const src=await readFile('src/app.ts','utf8'),start=src.indexOf('function readTransferSnapshot()'),end=src.indexOf('\nconst transferPanel=',start);assert(start>=0&&end>start);
const scaffold=`import type {TransferSnapshot} from './src/transfer-dashboard';
const f=globalThis.__dashboardApp,activeEngine=()=>f.media,liveAudioRoom=f.audio,peers=f.peers,peerStates=f.peerStates,chatReady=f.chatReady,clips=f.clips,sourceHub=f.sourceHub,moments=f.moments,retainedAudio=f.retained,liveAudioViewer=undefined,activeAudio=()=>f.live,programme=f.programme,clipVideo=f.video,clipAudio=f.clipAudio,roomMessages=f.queue,audioAssets=f.assets,archiveStatus=f.archive;let role='viewer',ws={readyState:1},recoveryAttempts=2,recoveryRunning=false,recoveryTimer=undefined,activeRecordingId='recording',transcriptSource=undefined,captureAudioFailure=undefined,transferQueueFailure=null,skippedConnectionOptions=3;
${src.slice(start,end)}
export {readTransferSnapshot};`;
const out=await build({stdin:{contents:scaffold,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
test('actual app maps peer counters, saved-copy index, queues and source/playback separately without touching engine stats',async()=>{globalThis.WebSocket={OPEN:1,CONNECTING:0};const identity={},player={paused:false,ended:false,muted:false,volume:1,readyState:4,currentTime:7,currentSrc:'blob:fixture'},calls=[];globalThis.__dashboardApp={media:{peekStats:()=>({bytesSent:10,bytesReceived:20}),peekPeers:()=>[{id:'p',identity,channel:'muxed',bytesSent:10,bytesReceived:20}],stats:()=>{throw Error('mutating stats used')}},audio:undefined,peers:new Map([['p',{}]]),peerStates:new Map([['p','connected']]),chatReady:new Set(['p']),clips:{storageSummary:()=>({known:1,memoryComplete:1,diskIndexed:1,indexedBytes:50}),storageEnabled:()=>true},sourceHub:{storageSummaries:()=>[{known:2,memoryComplete:1,diskIndexed:1,indexedBytes:60}]},moments:{inspect:()=>{throw Error('viewer is not host')}},retained:{status:()=>({receiver:{ledger:{receivedEdge:9}},playback:{phase:'playing',sourceCurrentTime:7}})},live:player,video:player,clipAudio:player,programme:{state:{owner:'live',intent:'live',blocked:null}},queue:{inspect:()=>({frames:1,bytes:5})},assets:{inspectLocal:()=>null},archive:null};try{const mod=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64')),v=mod.readTransferSnapshot();assert.equal(v.room,'connected');assert.equal(v.skippedConnectionOptions,3);assert.equal(v.peerConnected,1);assert.equal(v.peerActivity[0].channels[0].source.identity,identity);assert.equal(v.clips.known,3);assert.equal(v.clips.diskIndexed,2);assert.equal(v.clips.memoryComplete,2);assert.equal(v.clips.indexedBytes,110);assert.equal(v.queue.frames,1);assert.equal(v.playback.receivedEdge,9);assert.equal(v.playback.position,7);assert.equal(v.playback.currentTime,7);assert.equal(v.soundClips,null);assert.deepEqual(calls,[])}finally{delete globalThis.__dashboardApp;delete globalThis.WebSocket}});

test('pageshow resumes the panel and checks expired clips when restoring a cached page', () => {
 const start = src.indexOf("window.addEventListener('pageshow',");
 const end = src.indexOf("window.addEventListener('pagehide',", start);
 assert(start >= 0 && end > start);
 let onPageShow, resumes = 0, sweeps = 0, startupResumes = 0;
 const window = {addEventListener(name, callback) { assert.equal(name, 'pageshow'); onPageShow = callback; }};
 new Function('window', 'transferDashboard', 'storageOptIn', 'clips', 'storageController', 'cleanUpExpiredClips', 'role', 'controller', 'startupConfig', src.slice(start, end))(
  window, {resume: () => resumes++}, true, {storageEnabled: () => true},
  {external: () => assert.fail('storage is available')}, () => sweeps++, null, {signal: {aborted: true}}, {resume: () => startupResumes++}
 );
 onPageShow({persisted: false});
 onPageShow({persisted: true});
 assert.equal(resumes, 2);
 assert.equal(sweeps, 1);
 assert.equal(startupResumes, 1);
});

test('actual app skips optional panel initialization when either markup element is missing',async()=>{const begin=src.indexOf("const transferPanel=$<HTMLDetailsElement>('transfer-dashboard')"),finish=src.indexOf("\nconst startupConfig=",begin);assert(begin>=0&&finish>begin);const code=src.slice(begin,finish),out=await build({stdin:{contents:`let transferDashboard;const $=id=>globalThis.__dashboardElements[id];const document={visibilityState:'visible'},readTransferSnapshot=()=>({});const createTransferDashboard=opts=>{globalThis.__dashboardCreated=opts;return {}};${code}`,loader:'ts'},write:false,platform:'node',format:'esm'});const data='data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64');try{for(const [i,elements] of [{},{'transfer-dashboard':{}},{'transfer-dashboard-values':{}},{'transfer-dashboard':{},'transfer-dashboard-values':{}}].entries()){globalThis.__dashboardElements=elements;delete globalThis.__dashboardCreated;await import(data+'#'+i);assert.equal(!!globalThis.__dashboardCreated,i===3);if(i===3){assert.equal(globalThis.__dashboardCreated.panel,elements['transfer-dashboard']);assert.equal(globalThis.__dashboardCreated.output,elements['transfer-dashboard-values'])}}}finally{delete globalThis.__dashboardElements;delete globalThis.__dashboardCreated}});
