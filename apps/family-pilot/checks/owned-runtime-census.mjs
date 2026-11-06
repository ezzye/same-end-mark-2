// Serial opt-in runtime inventory. Startup and shutdown identity checks stay separate.
export function createRuntimeCensus({read,commit,onError}){
 let open=true,active=null,checkpointPending=false,failure=null;const abort=new AbortController();
 const run=label=>{
  if(!open)return Promise.reject(Error('runtime census closed'));
  if(failure)return Promise.reject(Error('runtime census previously failed'));
  const p=(async()=>{try{const result=await read(label);if(!open)throw Error('runtime census closed');return await commit(label,result,{signal:abort.signal})}catch(e){if(open&&!failure){failure=e;onError(label,e)}throw e}})();active=p;p.then(()=>{if(active===p)active=null},()=>{if(active===p)active=null});return p;
 };
 return {
  async checkpoint(label){if(checkpointPending)throw Error('runtime checkpoint already pending');checkpointPending=true;try{if(active)await active;if(!open)throw Error('runtime census closed');return await run(label)}finally{checkpointPending=false}},
  periodic(){if(!open||active||checkpointPending||failure)return false;run('periodic').catch(()=>{});return true},
  async close(){open=false;abort.abort();const pending=active;if(pending)try{await pending}catch(e){if(e?.message!=='runtime census closed')return {error:e}}return {error:null}},
 };
}
