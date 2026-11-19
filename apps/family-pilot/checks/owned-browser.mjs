import {enterAdoptedProfile,checkBeforeAdoptedSpawn,closeProfileDisposition} from './profile-session-seams.mjs';
import {inspectProfile} from './profile-handoff.mjs';
import {authorizeAdoption} from './adoption-gate.mjs';
import {makeAdoptionOsProbe} from './adoption-os-probe.mjs';
import {publishPendingReceipt} from './owned-persist-observation.mjs';
import {commitCombinedTransaction} from './owned-resource-transaction.mjs';
import {validateNativeSnapshot} from './owned-process-native-state.mjs';
import {parseSystemMemory} from './owned-process-memory.mjs';
// Test-only owned Chrome lifecycle. Observations are snapshots, not a complete process-tree proof.
import {chromium} from 'playwright';
import {reconcileNative,readBeforeDeadline} from './owned-process-native-state.mjs';
import {closeOwnedContexts,profileMatches,readNativeRecords,preflightThenSpawn,rootMatchesSpawn,rescueVerifiedConnection,runShutdownLifecycle,describeNativeError,markUnstartedBrowser,recordBackendReadiness} from './owned-browser-safety.mjs';
import {spawn,execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createRuntimeCensus} from './owned-runtime-census.mjs';
const execFileAsync=promisify(execFile);
import {mkdir,mkdtemp,readFile,writeFile,rename,rm,chmod,realpath,lstat} from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import {join,resolve} from 'node:path';

export function validateOwnedBrowserOptions({executablePath,version,label,args=[],autoplayPolicy='no-user-gesture-required',runtimeAsyncCensus=false,headless=true}) {
  if(typeof executablePath!=='string' || !executablePath.startsWith('/') || !version || !/^[a-z0-9_-]{1,48}$/i.test(label||'') || !Array.isArray(args) || args.some(x=>typeof x!=='string'||!x.startsWith('--')||/^--(?:user-data-dir|remote-debugging|headless)/.test(x))) throw Error('Invalid owned browser options');
  if(typeof runtimeAsyncCensus!=='boolean')throw Error('Invalid runtime census option');
  if(typeof headless!=='boolean')throw Error('Invalid owned headless option');
  if(!['no-user-gesture-required','user-gesture-required','document-user-activation-required'].includes(autoplayPolicy)||args.some(x=>x.startsWith('--autoplay-policy')&&x!==`--autoplay-policy=${autoplayPolicy}`))throw Error('Invalid owned autoplay policy');
  // Existing media fixtures retain their explicit exemption; gesture tests opt out.
  return {executablePath,version,label,args:args.filter(x=>!x.startsWith('--autoplay-policy')),autoplayPolicy,runtimeAsyncCensus,headless};
}
export function ownedBrowserFlags({profile,args,autoplayPolicy,headless}) {
  // Disposable macOS profiles use Chromium's test keychain so the browser can close unattended.
  return [...(headless?['--headless']:[]), '--use-mock-keychain', '--no-first-run','--no-default-browser-check','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',`--autoplay-policy=${autoplayPolicy}`,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',`--user-data-dir=${profile}`,...args,'about:blank'];
}
// Both historical option values share one serialized ownership queue.
export function createOwnedRuntimeQueue(runtimeAsyncCensus, callbacks){if(typeof runtimeAsyncCensus!=='boolean')throw Error('Invalid runtime census option');return createRuntimeCensus(callbacks)}
export async function launchOwnedBrowser(options) {
  const {executablePath,version,label,args,autoplayPolicy,runtimeAsyncCensus,headless}=validateOwnedBrowserOptions(options);
  const id=randomUUID(),base=resolve('.local/pilot');await mkdir(base,{recursive:true,mode:0o700});
  const baseStat=await lstat(base);if(!baseStat.isDirectory()||baseStat.isSymbolicLink()||baseStat.uid!==process.getuid()||(baseStat.mode&0o777)!==0o700||await realpath(base)!==base)throw Error('private test directory is not secure');
  const nativeSource=resolve('checks/owned-process-native.c'),nativeBinary=join(base,`owned-native-${id}`);
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const nativeSourceHash=digest(await readFile(nativeSource));
  execFileSync('/usr/bin/cc',['-Wall','-Wextra','-o',nativeBinary,nativeSource],{timeout:15000,stdio:['ignore','pipe','pipe']});await chmod(nativeBinary,0o700);
  if(digest(await readFile(nativeSource))!==nativeSourceHash)throw Error('native census source changed during compilation');
  const nativeBinaryHash=digest(await readFile(nativeBinary));
  const session=options.profileSession;
  if(session!==undefined&&(!session||!['retain','adopt'].includes(session.mode)))throw Error('invalid profile session');
  let profile,markerId,adoption;
  const removeOwnHelper=async()=>{const st=await lstat(nativeBinary);if(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700&&digest(await readFile(nativeBinary))===nativeBinaryHash)await rm(nativeBinary,{force:false})};
  if(session?.mode==='adopt'){
    adoption=await enterAdoptedProfile({makeProbe:()=>makeAdoptionOsProbe({nativeBinary,nativeBinarySha256:nativeBinaryHash}),authorize:probe=>authorizeAdoption({files:session.files,base,uid:process.getuid(),probe,claimBase:base}),removeOwnHelper});
    profile=adoption.profile.path;markerId=adoption.profile.marker;
  }else{profile=await mkdtemp(join(base,'owned-profile-'));await chmod(profile,0o700);markerId=id;}

  const receipt=join(base,`owned-browser-${label}-${id}.json`);
  const ownershipReceipt=join(base,`owned-profile-ownership-${id}.json`),marker=join(profile,'.owned-test-profile.json');
  let profileIdentity;
  async function writeOwnership(){const tmp=ownershipReceipt+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(profileIdentity,null,2)+'\n',{mode:0o600,flag:'wx'});await rename(tmp,ownershipReceipt);}
  async function initializeProfileOwnership(){
    const actual=await realpath(profile),st=await lstat(profile);
    if(actual!==profile||!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||(st.mode&0o777)!==0o700)throw Error('private profile identity unavailable');
    profileIdentity={runId:id,profile:actual,dev:st.dev,ino:st.ino,uid:st.uid,mode:st.mode&0o777,rootPid:null,parentPid:process.pid,spawnAt:null,verified:false,nativeSourceHash,nativeBinaryHash};
    if(session?.mode==='adopt'){const m=JSON.parse(await readFile(marker,'utf8'));if(m.runId!==markerId)throw Error('adopted marker changed')}else await writeFile(marker,JSON.stringify({runId:id})+'\n',{mode:0o600,flag:'wx'});
    await writeFile(ownershipReceipt,JSON.stringify(profileIdentity,null,2)+'\n',{mode:0o600,flag:'wx'});
  }
  async function validatePartialProfile(){
    const saved=JSON.parse(await readFile(ownershipReceipt,'utf8')),mark=JSON.parse(await readFile(marker,'utf8')),st=await lstat(profile),actual=await realpath(profile);
    if(!profileIdentity||saved.runId!==id||mark.runId!==markerId||saved.profile!==profile||actual!==profile||saved.dev!==st.dev||saved.ino!==st.ino||saved.uid!==st.uid||st.uid!==process.getuid()||saved.rootPid!==pid||saved.parentPid!==process.pid||saved.spawnAt!==spawnAt||!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o777)!==0o700)throw Error('partial profile ownership mismatch');
  }
  async function recordProfileOwnership(){
    await validatePartialProfile();const root=known.get(pid);if(!root?.startSec)throw Error('root identity unavailable');
    profileIdentity={...profileIdentity,rootStartSec:root.startSec,rootStartUsec:root.startUsec,rootUid:root.uid,verified:true};await writeOwnership();
  }
  async function removeVerifiedProfile(){if(!profileIdentity)throw Error('profile ownership not recorded');const saved=JSON.parse(await readFile(ownershipReceipt,'utf8')),mark=JSON.parse(await readFile(marker,'utf8')),actual=await realpath(profile),st=await lstat(profile);if(mark.runId!==markerId||!profileMatches({saved,marker:{runId:id},id,profile,actual,st,pid,root:known.get(pid),uid:process.getuid()}))throw Error('profile identity mismatch');await rm(profile,{recursive:true,force:false});}
  const flags=ownedBrowserFlags({profile,args,autoplayPolicy,headless});
  const audit={label,version,flags:flags.map(x=>x.startsWith('--user-data-dir=')?'--user-data-dir=<private>':x),passed:false,backend:{kind:'macos-kinfo-proc',nativeSourceHash,nativeBinaryHash},errors:[],phases:[],observed:[],snapshots:[],identityChanges:[],censusErrors:[],zombies:[],signals:[],limitations:'Observed descendants only; short-lived or previously reparented processes may be missed. Profile checks assume a trusted same-user local directory; removal is not an atomic no-follow operation.'};
  const known=new Map();let child,browser,pid,spawnAt,exit,exitPromise,disconnected=false,timer,defaultContexts=new Set(),closed,runtimeCensus,drainUncertain=false;
  const persist=async()=>{audit.observed=[...known.values()];await writeFile(receipt,JSON.stringify(audit,null,2)+'\n',{mode:0o600});};
  const alive=id=>{try{process.kill(id,0);return true}catch(e){if(e.code==='ESRCH')return false;throw e}};
  const bound=async(p,name,ms=15000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>t=setTimeout(()=>reject(Error(name+' timeout')),ms))])}finally{clearTimeout(t)}};
  function snapshot(label,record=true,censusTimeout=1000){
    let data,records;try{
      const ids=[...new Set([pid,...known.keys()])];
      ({data,records}=readNativeRecords((pids,timeout)=>execFileSync(nativeBinary,pids.map(String),{encoding:'utf8',timeout,maxBuffer:4*1024*1024}),ids,censusTimeout));// Diagnostic ABI size comes from the SDK-compiled C helper; its sysctl byte count is checked there.
      if(audit.backend.recordSize!==undefined&&audit.backend.recordSize!==data.recordSize)throw Error('native record ABI changed');audit.backend.recordSize=data.recordSize;
    }catch(e){if(audit.censusErrors.length<10)audit.censusErrors.push({label,at:Date.now(),reason:'native census failed or returned invalid data',...describeNativeError(e)});throw Error('native census unavailable')}
    let result;try{result=reconcileNative({known,records,rootPid:pid,exists:alive})}catch(e){if(e.identity&&audit.identityChanges.length<100)audit.identityChanges.push({phase:'inventory',label,at:Date.now(),...e.identity});throw e}
    known.clear();for(const [id,item] of result.known)known.set(id,item);
    for(const z of result.zombies)if(audit.zombies.length<100)audit.zombies.push({label,at:Date.now(),...z});
    if(record)audit.snapshots.push({label,at:Date.now(),pids:result.present.map(x=>x.pid)});
    return result.present;
  }
  async function checkpoint(name){try{snapshot(name);await persist()}catch(e){audit.errors.push('inventory '+name+': '+e.message);try{await persist()}catch{}throw Error('owned browser inventory failed')}}
  function setupRuntimeCensus(){
    return createOwnedRuntimeQueue(runtimeAsyncCensus,{
      read:async()=>{
        if(digest(await readFile(nativeSource))!==nativeSourceHash||digest(await readFile(nativeBinary))!==nativeBinaryHash)throw Error('native census helper changed');
        const ids=[...new Set([pid,...known.keys()])];const {stdout}=await execFileAsync(nativeBinary,ids.map(String),{encoding:'utf8',timeout:1000,maxBuffer:4*1024*1024});
        return readNativeRecords(()=>stdout,ids,1000);
      },
      commit:async(label,{data,records},{signal})=>{
        if(audit.backend.recordSize!==undefined&&audit.backend.recordSize!==data.recordSize)throw Error('native record ABI changed');
        const result=reconcileNative({known,records,rootPid:pid,exists:alive});
        audit.backend.recordSize=data.recordSize;known.clear();for(const [id,item] of result.known)known.set(id,item);
        for(const z of result.zombies)if(audit.zombies.length<100)audit.zombies.push({label,at:Date.now(),...z});
        audit.snapshots.push({label,at:Date.now(),pids:result.present.map(x=>x.pid)});audit.observed=[...known.values()];
        if(label!=='periodic'){
          const tmp=receipt+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,JSON.stringify(audit,null,2)+'\n',{mode:0o600,flag:'wx',signal});if(signal.aborted)throw Error('runtime census closed before receipt');await rename(tmp,receipt)}finally{await rm(tmp,{force:true})}
        }
        return result.present;
      },
      onError:(label,e)=>{if(e.identity&&audit.identityChanges.length<100)audit.identityChanges.push({phase:'inventory',label,at:Date.now(),...e.identity});if(audit.censusErrors.length<10)audit.censusErrors.push({label,at:Date.now(),reason:'runtime native census failed or returned invalid data',...describeNativeError(e)});audit.errors.push('runtime inventory '+label+': native census failed')}
    });
  }
  async function runtimeCheckpoint(name){if(!runtimeCensus)return checkpoint(name);try{await runtimeCensus.checkpoint(name)}catch{throw Error('owned browser inventory failed')}}

  async function combinedResourceSample(readCombined,checkChangedObservation){
    if(typeof readCombined!=='function'||!runtimeCensus)throw Error('combined resource queue unavailable');
    return runtimeCensus.exclusive(async({signal})=>{
      if(signal.aborted)throw Error('combined sample aborted');
      verifyRoot();
      try{return await commitCombinedTransaction({known,audit,rootPid:pid,uid:process.getuid(),exists:alive,
        validateNativeSnapshot,reconcileNative,parseSystemMemory,readCombined,checkChangedObservation,signal,token:'combined-'+randomUUID(),
        writeReceipt:async(nextAudit,writeSignal)=>{
          const tmp=receipt+'.'+randomUUID()+'.tmp';
          await publishPendingReceipt({receipt,temp:tmp,data:nextAudit,signal:writeSignal});
        },
        commit:(nextKnown,nextAudit)=>{
          known.clear();for(const [id,item] of nextKnown)known.set(id,item);
          audit.snapshots=nextAudit.snapshots;audit.observed=nextAudit.observed;audit.zombies=nextAudit.zombies;audit.measurementCommit=nextAudit.measurementCommit;
        }});}catch(e){if(e.identity){if(audit.identityChanges.length<100)audit.identityChanges.push({phase:'combined-inventory',at:Date.now(),...e.identity});audit.errors.push('combined inventory identity failed')}throw e}
    });
  }

  async function phase(name,fn,ms=15000){const at=Date.now();try{const value=await bound(Promise.resolve().then(fn),name,ms);audit.phases.push({name,ok:true,ms:Date.now()-at});return value}catch(e){audit.errors.push(name+': '+e.message);audit.phases.push({name,ok:false,ms:Date.now()-at});return undefined}}
  function verifyRoot(){const root=known.get(pid);if(!rootMatchesSpawn(root,{pid,uid:process.getuid(),parentPid:process.pid,spawnAt,now:Date.now(),exited:!!exit}))throw Error('owned root identity not established');}
  async function connectOwned(timeout=15000){
    await validatePartialProfile();verifyRoot();
    let port,wsPath;const deadline=Date.now()+timeout;while(Date.now()<deadline){try{const data=await readFile(join(profile,'DevToolsActivePort'),'utf8');const [p,path]=data.trim().split('\n');port=Number(p);if(!Number.isInteger(port)||port<1||port>65535||!/^\/devtools\/browser\/[a-z0-9-]+$/i.test(path))throw Error('invalid DevToolsActivePort');wsPath=path;break}catch(e){if(e.code!=='ENOENT')throw e;if(exit)throw Error('browser exited before CDP');await new Promise(r=>setTimeout(r,50))}}
    if(!port)throw Error('CDP endpoint timeout');
    const listener=execFileSync('lsof',['-nP','-a','-p',String(pid),'-iTCP:'+port,'-sTCP:LISTEN','-Fn'],{encoding:'utf8',timeout:2000});
    if(!listener.split('\n').includes('p'+pid)||!listener.split('\n').includes('n127.0.0.1:'+port))throw Error('owned loopback listener not verified');
    snapshot('connect-verify',false);verifyRoot();
    browser=await bound(chromium.connectOverCDP('ws://127.0.0.1:'+port+wsPath,{timeout}),'CDP connect',timeout);browser.on('disconnected',()=>{disconnected=true});if(browser.version()!==version)throw Error('browser version mismatch');defaultContexts=new Set(browser.contexts());
  }
  async function shutdown(){
    if(closed)return closed;
    closed=(async()=>{
      clearInterval(timer);
      if(runtimeCensus)try{const drained=await bound(runtimeCensus.close(),'runtime census drain',4000);if(drained.error)audit.errors.push('runtime census drain failed: '+drained.error.message)}catch(e){audit.errors.push('runtime census drain: '+e.message);drainUncertain=true}
      try{if(pid&&alive(pid))snapshot('before-close')}catch(e){audit.errors.push('inventory before-close: '+e.message)}
      await runShutdownLifecycle({
        rescue:async()=>{if(!browser&&pid&&!exit&&profileIdentity)await phase('rescue-connect',()=>rescueVerifiedConnection({hasBrowser:!!browser,verify:async()=>{await validatePartialProfile();snapshot('rescue-verify',false);verifyRoot();await recordProfileOwnership()},connect:()=>connectOwned(5000)}),7000)},
        closeContexts:async()=>{if(browser)await closeOwnedContexts(browser,defaultContexts,phase)},
        sendClose:async()=>{let command='not-sent';if(browser&&!disconnected){let session;try{session=await bound(browser.newBrowserCDPSession(),'CDP session');snapshot('before-CDP-close',false);verifyRoot();try{await bound(session.send('Browser.close'),'CDP Browser.close');command='acknowledged'}catch(e){if(/target.*closed|session.*closed|browser.*closed|connection.*closed/i.test(e.message)){command='connection-closed-before-ack'}else{command='failed';audit.errors.push('CDP Browser.close: '+e.message)}}}catch(e){audit.errors.push('CDP session: '+e.message)}}return command},
        waitExit:async()=>{if(child)await phase('native-exit',()=>exitPromise)},
        waitDisconnect:async()=>{if(browser&&!disconnected)await phase('client-disconnect',()=>new Promise(resolve=>browser.once('disconnected',resolve)))},
        onError:(stage)=>audit.errors.push('shutdown stage failed: '+stage),
        finalize:async(command)=>{
          audit.command=command;audit.exit=exit;audit.disconnected=disconnected;
          if(markUnstartedBrowser(audit,pid))return;
          audit.browserStarted=true;
          if(!exit||exit.code!==0||exit.signal!==null)audit.errors.push('native exit not normal');
          if(browser&&!disconnected)audit.errors.push('client disconnect not observed');
          if(command!=='acknowledged'&&!(command==='connection-closed-before-ack'&&exit?.code===0&&exit?.signal===null&&disconnected))audit.errors.push('CDP close not confirmed');
      let remaining=[],livenessKnown=true;
      const observedStillRunning=(deadline=Infinity)=>{
        return readBeforeDeadline(deadline,timeout=>snapshot('observed-process-exit',false,timeout));
      };
      let polling=true;const pollDeadline=Date.now()+15000;
      await phase('observed-process-exit',async()=>{
        while(polling){
          try{remaining=observedStillRunning(pollDeadline)}catch(e){livenessKnown=false;throw e}
          if(!remaining.length)return;
          await new Promise(resolve=>setTimeout(resolve,100));
        }
      },15000);
      polling=false;
      // Reinspect after timeout or error; a phase failure remains a failure even if a process then exits.
      try{remaining=observedStillRunning()}catch(e){livenessKnown=false;audit.errors.push('liveness audit: '+e.message)}
      if(remaining.length)audit.errors.push('observed identities remain');
      audit.remainingBeforeFallback=remaining;
      // No automatic signals: uncertain or surviving observed PIDs remain a failed audit.
      audit.remaining=remaining;
      if(exit&&exit.code===0&&exit.signal===null&&livenessKnown&&remaining.length===0&&audit.errors.length===0){if(session?.mode==='retain'){await phase('profile-retain',async()=>{const r=await closeProfileDisposition({retain:true,validate:validatePartialProfile,inspect:()=>inspectProfile({base,profile,uid:process.getuid()}),remove:removeVerifiedProfile,expectedMarker:markerId});audit.retainedProfile=r.profile})}else await phase('profile-remove',()=>closeProfileDisposition({retain:false,remove:removeVerifiedProfile}))}else audit.errors.push('private profile retained: cleanup not fully verified');
        },
        persist:async()=>{audit.intermediateRetained=session?.mode==='retain'&&!!audit.retainedProfile&&audit.errors.length===0&&audit.signals.length===0;audit.passed=session?.mode!=='retain'&&audit.errors.length===0&&audit.signals.length===0;if(drainUncertain){audit.passed=false;audit.intermediateRetained=false;return}try{await persist()}catch(e){audit.passed=false;audit.intermediateRetained=false;throw e}}
      });
      return audit;
    })();return closed;
  }
  try{
    const readiness=()=>{const {data,records}=readNativeRecords((pids,timeout)=>execFileSync(nativeBinary,pids.map(String),{encoding:'utf8',timeout,maxBuffer:4*1024*1024}),[process.pid],15000);const self=records.find(x=>x.pid===process.pid);if(!self||self.uid!==process.getuid()||self.status===5)throw Error('native self identity unavailable');return {recordSize:data.recordSize};};
    await initializeProfileOwnership();
    try{await preflightThenSpawn(()=>recordBackendReadiness(audit,readiness,persist),()=>{
      spawnAt=Date.now();child=spawn(executablePath,flags,{stdio:'ignore',shell:false});pid=child.pid;
      exitPromise=new Promise(resolve=>{child.once('exit',(code,signal)=>{exit={code,signal};resolve(exit)});child.once('error',e=>{audit.errors.push('browser process error: '+e.message);resolve(undefined)})});
      if(!pid)throw Error('owned browser PID unavailable');
    },()=>checkBeforeAdoptedSpawn({adoption,removeOwnHelper}))}catch(e){if(audit.backend.readiness?.ok&&!audit.backend.setupFailure)audit.backend.setupFailure={stage:'spawn',...describeNativeError(e)};throw e}
    profileIdentity={...profileIdentity,rootPid:pid,spawnAt};await writeOwnership();
    await checkpoint('before-connect');verifyRoot();await recordProfileOwnership();
    await connectOwned();
    await checkpoint('ready');runtimeCensus=setupRuntimeCensus();timer=setInterval(()=>{if(runtimeCensus){runtimeCensus.periodic();return}try{snapshot('periodic')}catch(e){audit.errors.push('periodic inventory: '+e.message)}},2000);
    return {browser,audit,evidencePaths:{audit:receipt,ownership:ownershipReceipt},checkpoint:runtimeCheckpoint,combinedResourceSample,close:shutdown};
  }catch(e){audit.errors.push('launch failed during owned browser setup');await shutdown();if(adoption&&!pid){try{const st=await lstat(nativeBinary);if(st.isFile()&&!st.isSymbolicLink()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700&&digest(await readFile(nativeBinary))===nativeBinaryHash)await rm(nativeBinary,{force:false})}catch{}}const failure=Error('owned browser launch failed; see private receipt');failure.audit=audit;throw failure}
}
