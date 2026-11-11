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
export async function preflightThenSpawn(preflight,spawnOwned,recheck=async()=>{}){await preflight();await recheck();return spawnOwned()}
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
// Only fixed enums and bounded numbers; never copy command, message or streams.
export function boundedNativeError(e,phase='unknown'){
 const phases=['unknown','periodic-read','periodic-commit','checkpoint-read','checkpoint-commit','combined-helper','combined-operation'];
 const codes=['ETIMEDOUT','ESRCH','EACCES','EPERM','ENOENT','EIO','ENOMEM','EMFILE','ENFILE','ERR_CHILD_PROCESS_STDIO_MAXBUFFER'];
 const signals=['SIGTERM','SIGKILL','SIGABRT','SIGSEGV'];
 const number=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max?v:null;
 const source=e?.cause?.kind==='bounded-native-error'?e.cause:e?.childExit?{...e.childExit,helperPid:e.helperPid,errno:e.nativeFailure?.errno}:e;
 const safePhase=e?.cause?.kind==='bounded-native-error'?source.phase:phase;
 return {kind:'bounded-native-error',phase:phases.includes(safePhase)?safePhase:'unknown',code:codes.includes(source?.code)?source.code:null,signal:signals.includes(source?.signal)?source.signal:null,killed:typeof source?.killed==='boolean'?source.killed:null,exitCode:number(source?.exitCode??(typeof source?.code==='number'?source.code:source?.status),0,255),errno:number(source?.errno,-65535,65535),helperPid:number(source?.helperPid,1,2147483647)};
}
export function describeNativeError(e){const x=boundedNativeError(e);return {errorClass:'Error',code:x.code,status:x.exitCode,signal:x.signal,killed:x.killed,errno:x.errno,timedOut:x.code==='ETIMEDOUT',stderr:null}}

export function markUnstartedBrowser(audit,pid){
  if(Number.isInteger(pid))return false;
  audit.browserStarted=false;audit.remaining=[];audit.liveness='not-applicable-no-browser';audit.errors.push('private profile retained: browser not started');return true;
}
export async function recordBackendReadiness(audit,check,persist){
  let result;try{result=await check()}catch(e){audit.backend.readiness={ok:false,...describeNativeError(e)};throw e}
  audit.backend.readiness={ok:true,...result};
  try{await persist()}catch(e){audit.backend.setupFailure={stage:'readiness-persist',...describeNativeError(e)};throw e}
}
