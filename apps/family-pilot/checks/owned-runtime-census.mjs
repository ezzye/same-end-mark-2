import {boundedNativeError} from './owned-browser-safety.mjs';
// Serial inventory and combined resource transactions; startup/shutdown checks remain separate.
export function createRuntimeCensus({read,commit,onError}){
 let open=true,active=null,failure=null,closing=null;const queued=[],pending={checkpoint:false,exclusive:false},abort=new AbortController();
 const closedError=()=>Error('runtime census closed');
 function pump(){
  if(active||!queued.length)return;
  const item=queued.shift();
  const run=(async()=>{
   if(!open)throw closedError();
   if(failure)throw new Error('runtime census previously failed',{cause:failure});
   if(item.kind==='exclusive')return await item.job({signal:abort.signal});
   let phase=item.kind==='periodic'?'periodic-read':'checkpoint-read';
   try{const result=await read(item.label);if(!open)throw closedError();phase=item.kind==='periodic'?'periodic-commit':'checkpoint-commit';return await commit(item.label,result,{signal:abort.signal})}
   catch(e){if(open&&!failure){failure=boundedNativeError(e,phase);onError(item.label,e)}throw e}
  })();
  active=run;
  const finish=()=>{if(item.kind!=='periodic')pending[item.kind]=false;active=null;pump()};
  run.then(value=>{finish();item.resolve(value)},error=>{finish();item.reject(error)});
 }
 function enqueue(kind,label,job){
  if(!open)return Promise.reject(closedError());
  if(failure)return Promise.reject(new Error('runtime census previously failed',{cause:failure}));
  if(kind!=='periodic'&&pending[kind])return Promise.reject(Error('runtime '+kind+' already pending'));
  if(kind!=='periodic')pending[kind]=true;
  const result=new Promise((resolve,reject)=>queued.push({kind,label,job,resolve,reject}));pump();return result;
 }
 return {
  checkpoint(label){return enqueue('checkpoint',label)},
  exclusive(job){if(typeof job!=='function')return Promise.reject(Error('invalid runtime job'));return enqueue('exclusive',null,job)},
  periodic(){if(!open||active||queued.length||failure)return false;enqueue('periodic','periodic').catch(()=>{});return true},
  close(){
   if(closing)return closing;open=false;abort.abort();
   for(const item of queued.splice(0)){if(item.kind!=='periodic')pending[item.kind]=false;item.reject(closedError())}
   const outstanding=active;
   closing=(async()=>{if(outstanding)try{await outstanding}catch(e){if(e?.message!=='runtime census closed')return {error:e}}return {error:null}})();return closing;
  }
 };
}
