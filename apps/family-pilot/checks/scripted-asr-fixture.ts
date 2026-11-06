import {createSharedSpeechWorker} from '../src/shared-speech-worker';
import {ASR_RUNTIME} from '../asr-assets.mjs';

// Isolated diagnostic entry: this is not the app bundle or a production interface.
const state:any={stage:'idle',decoded:null,windows:[],worker:{created:0,terminated:0,events:[]},cleanup:false,error:null};
const NativeWorker=window.Worker;
(window as any).Worker=class extends NativeWorker {
  constructor(url:string|URL,options?:WorkerOptions){
    if(new URL(url,location.href).pathname!==ASR_RUNTIME.worker || state.worker.created)throw Error('Unexpected worker');
    super(url,options);state.worker.created++;
    this.addEventListener('message',event=>{const v=event.data;if(['ready','result','error'].includes(v?.type))state.worker.events.push({type:v.type,id:Number.isSafeInteger(v.id)?v.id:null,memoryBytes:Number.isSafeInteger(v.memoryBytes)?v.memoryBytes:null,elapsedMs:Number.isFinite(v.elapsedMs)?v.elapsedMs:null,atMs:performance.now()})});
  }
  terminate(){state.worker.terminated++;super.terminate()}
} as any;
let lease:ReturnType<ReturnType<typeof createSharedSpeechWorker>['acquire']>|undefined;
let audio:AudioContext|undefined;
let cancelled=false;
async function run(){
  if(state.stage!=='idle')throw Error('Already started');
  try{
    state.stage='decode';audio=new AudioContext({sampleRate:16000});
    const response=await fetch('/narration');if(!response.ok)throw Error('Narration unavailable');
    const decoded=await audio.decodeAudioData(await response.arrayBuffer());
    if(decoded.sampleRate!==16000||decoded.numberOfChannels!==1)throw Error('Unexpected decoded format');
    const pcm=decoded.getChannelData(0),target=1440000,delta=pcm.length-target;
    state.decoded={sampleRate:decoded.sampleRate,channels:decoded.numberOfChannels,totalSamples:pcm.length,targetSamples:target,trimSamples:Math.max(0,delta),paddingSamples:Math.max(0,-delta)};
    if(Math.abs(delta)>16000)throw Error('Unexpected narration duration');
    await audio.close();audio=undefined;if(cancelled)throw Error('Cancelled');
    state.stage='model';const modelResponse=await fetch('/model');if(!modelResponse.ok)throw Error('Model unavailable');const model=new Uint8Array(await modelResponse.arrayBuffer());
    const service=createSharedSpeechWorker(model);const readyStart=performance.now();lease=service.acquire('live');await lease.ready;state.readyMs=performance.now()-readyStart;
    for(let index=0;index<9;index++){
      if(cancelled)throw Error('Cancelled');state.stage='window';const start=index*160000,frame=new Float32Array(160000);frame.set(pcm.subarray(start,Math.min(start+160000,pcm.length)));
      const windowResult:any={index,startSample:start,endSample:start+160000,status:'running',segments:null,omittedSegments:null,adjustedSegments:null,elapsedMs:null};state.windows.push(windowResult);const started=performance.now();
      const result=await new Promise<any>((resolve,reject)=>lease!.submit(frame,{result:resolve,error:reject}));
      Object.assign(windowResult,result,{status:'complete',elapsedMs:performance.now()-started});
    }
    state.stage='complete';
  }catch(e){state.error=e instanceof Error?e.message:'Unknown fixture failure';state.stage='failed';throw e}
  finally{lease?.release();lease=undefined;if(audio){await audio.close().catch(()=>{});audio=undefined}state.cleanup=true}
  return state;
}
function stop(){cancelled=true;lease?.release();lease=undefined;if(audio)void audio.close().catch(()=>{});}
(window as any).scriptedAsr={run,stop,status:()=>structuredClone(state)};
