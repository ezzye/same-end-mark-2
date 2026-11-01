import {validateNativeSnapshot} from './owned-process-native-state.mjs';
// The phase function records errors and returns undefined on failure; continue to native audit.
export async function closeOwnedContexts(browser,defaultContexts,phase){
  const contexts=await phase('context-enumeration',()=>{const list=browser.contexts();if(!Array.isArray(list))throw Error('context list unavailable');return list});
  if(!contexts)return;
  for(const context of contexts){
    if(defaultContexts.has(context)){
      const pages=await phase('default-page-enumeration',()=>{const list=context.pages();if(!Array.isArray(list))throw Error('page list unavailable');return list});
      if(pages)for(const page of pages)await phase('default-page-close',()=>page.close());
    }else await phase('context-close',()=>context.close());
  }
}
export function profileMatches({saved,marker,id,profile,actual,st,pid,root,uid}){
  return !!saved&&saved.verified===true&&!!marker&&!!root&&saved.runId===id&&marker.runId===id&&saved.profile===profile&&actual===profile&&saved.dev===st.dev&&saved.ino===st.ino&&saved.uid===st.uid&&saved.uid===uid&&saved.rootPid===pid&&saved.rootStartSec===root.startSec&&saved.rootStartUsec===root.startUsec&&saved.rootUid===root.uid&&st.isDirectory()&&!st.isSymbolicLink()&&(st.mode&0o777)===0o700;
}
export function readNativeRecords(invoke,ids,timeout){
  if(!Number.isFinite(timeout)||timeout<=0)throw Error('native census deadline invalid');
  const data=JSON.parse(invoke(ids,timeout));return {data,records:validateNativeSnapshot(data)};
}
export async function preflightThenSpawn(preflight,spawnOwned){await preflight();return spawnOwned()}
export function rootMatchesSpawn(root,{pid,uid,parentPid,spawnAt,now,exited}){
  return !!root&&root.pid===pid&&root.uid===uid&&root.ppid===parentPid&&!exited&&root.startSec*1000+root.startUsec/1000>=spawnAt-1000&&root.startSec*1000+root.startUsec/1000<=now+1000;
}
export async function rescueVerifiedConnection({hasBrowser,verify,connect}){if(hasBrowser)return false;await verify();await connect();return true}
// Each shutdown stage is attempted even if an earlier stage throws.
export async function runShutdownLifecycle({rescue,closeContexts,sendClose,waitExit,waitDisconnect,finalize,persist,onError}){
  let command='not-sent';
  const stage=async(name,fn)=>{try{return await fn()}catch(e){onError(name,e);return undefined}};
  await stage('rescue',rescue);await stage('contexts',closeContexts);
  command=(await stage('send-close',sendClose))??'not-sent';
  await stage('native-exit',waitExit);await stage('client-disconnect',waitDisconnect);
  await stage('finalize',()=>finalize(command));await stage('final-receipt',persist);
}
export function describeNativeError(e){return {errorClass:e?.constructor?.name||'Error',code:typeof e?.code==='string'?e.code:null,status:Number.isInteger(e?.status)?e.status:null,signal:typeof e?.signal==='string'?e.signal:null,timedOut:e?.code==='ETIMEDOUT',stderr:e?.stderr?String(e.stderr).slice(0,512):null}}
export function markUnstartedBrowser(audit,pid){
  if(Number.isInteger(pid))return false;
  audit.browserStarted=false;audit.remaining=[];audit.liveness='not-applicable-no-browser';audit.errors.push('private profile retained: browser not started');return true;
}
export async function recordBackendReadiness(audit,check,persist){
  let result;try{result=await check()}catch(e){audit.backend.readiness={ok:false,...describeNativeError(e)};throw e}
  audit.backend.readiness={ok:true,...result};
  try{await persist()}catch(e){audit.backend.setupFailure={stage:'readiness-persist',...describeNativeError(e)};throw e}
}
