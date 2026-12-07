import type {MediaInput} from './contracts';

type Outlet={publish(object:MediaInput):Promise<void>;stop():void};
/** Observe the continuous clip encoder without letting hashing, signing or a reconnect block clip publication. */
export function createEdgeStreamCapture(){
  let outlet:Outlet|undefined, init:MediaInput|undefined, signal:AbortSignal|undefined;
  let queue:MediaInput[]=[], queuedBytes=0, running=false, revision=0, remove=()=>{};
  const limit=4*1024*1024;
  function clear(){revision++;queue=[];queuedBytes=0;}
  function enqueue(part:MediaInput){queue.push(part);queuedBytes+=part.bytes.byteLength;void pump();}
  async function pump(){
    if(running)return;running=true;
    try{while(queue.length&&outlet&&signal&&!signal.aborted){
      const part=queue.shift()!, target=outlet, version=revision;queuedBytes-=part.bytes.byteLength;
      try{await target.publish(part);}catch{if(revision!==version)continue;
        clear();target.stop();if(init&&part.kind!=='init')enqueue(init);}
    }}finally{running=false;}
  }
  function finish(expected?:AbortSignal){if(expected&&signal!==expected)return false;clear();outlet?.stop();remove();remove=()=>{};signal=undefined;init=undefined;return true;}
  return {
    attach(next:Outlet|undefined){if(outlet===next)return;clear();outlet=next;if(next&&init&&signal&&!signal.aborted)enqueue(init);},
    observe(part:MediaInput,lifetime:AbortSignal){
      if(lifetime.aborted)return;
      if(part.kind==='init'){finish();signal=lifetime;init=part;const ended=()=>finish(lifetime);lifetime.addEventListener('abort',ended,{once:true});remove=()=>lifetime.removeEventListener('abort',ended);}
      if(!outlet||lifetime!==signal||!init||part.codecConfigId!==init.codecConfigId)return;
      if(part.bytes.byteLength>limit){finish();return;}
      if(queue.length>=8||queuedBytes+part.bytes.byteLength>limit){clear();outlet.stop();if(part.kind!=='init')enqueue(init);}
      enqueue(part);
    },finish
  };
}
