// Explicit local operator gate. The diagnostic itself always exits 1 and is never a pass signal.
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {readFile,mkdir,realpath,stat,access,writeFile} from 'node:fs/promises';
import {stabilityInputs} from '../scripts/stability-inputs.mjs';
import {isAbsolute,resolve,relative,sep} from 'node:path';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {evaluatePaced,evaluateFreshnessNegative} from './experimental-paced-gates.mjs';
const names=['--browser','--version','--label','--manifest','--digest'];
const args=process.argv.slice(2);if(args.length!==10)throw Error('Require --browser PATH --version VERSION --label LABEL --manifest PATH --digest SHA256');
const options={};for(let i=0;i<args.length;i+=2){if(!names.includes(args[i])||options[args[i]])throw Error('Invalid or duplicate option');options[args[i]]=args[i+1];}
for(const n of names)if(!options[n])throw Error(`Missing ${n}`);
if(!isAbsolute(options['--browser'])||!isAbsolute(options['--manifest'])||!/^[a-f0-9]{64}$/.test(options['--digest']))throw Error('Browser/manifest must be absolute and digest must be SHA-256');
const browser=await realpath(options['--browser']),browserStat=await stat(browser);if(!browserStat.isFile()||!(browserStat.mode&0o111))throw Error('Browser is not an executable file');
const root=await realpath(process.cwd()),manifestBytes=await readFile(options['--manifest']);
const hash=b=>createHash('sha256').update(b).digest('hex');if(hash(manifestBytes)!==options['--digest'])throw Error('Manifest digest mismatch');
const manifest=JSON.parse(manifestBytes.toString('utf8'));if(!manifest||Array.isArray(manifest)||typeof manifest!=='object')throw Error('Manifest must be a flat file-to-hash object');
async function verify(){for(const name of await stabilityInputs(root))if(!Object.hasOwn(manifest,name))throw Error(`Manifest omits ${name}`);for(const [name,digest] of Object.entries(manifest)){if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)||isAbsolute(name)||name.split('/').some(x=>x==='..'||!x))throw Error('Invalid manifest entry');const file=await realpath(resolve(root,name));if(relative(root,file).startsWith('..'+sep)||file===root)throw Error('Manifest file escapes app');if(hash(await readFile(file))!==digest)throw Error(`Frozen input changed: ${name}`);}}
const helper=(await build({entryPoints:['checks/fixtures/native-marker-observer.ts'],bundle:true,write:false,platform:'node',format:'esm'})).outputFiles[0].contents;
const {projectReportedMarker,reportedVideoInterval,subtractIntervals,evaluateMarkerGates}=await import('data:text/javascript;base64,'+Buffer.from(helper).toString('base64'));
function recomputeMarker(r){
  const w=r.worklet;if(!w?.observer||w.observer.overflow||w.errors?.length||!Array.isArray(w.clockAnchors))return {status:'inconclusive'};
  const projected=w.observer.events.map(event=>({event,...projectReportedMarker(event,w.clockAnchors)}));
  const offsets=[2,18].map(t=>{const expectedFrameIndex=t*20,frames=r.final?.flashes?.filter(f=>f.frameIndex===expectedFrameIndex&&f.confident&&f.associationError===0)||[];if(frames.length!==1)return undefined;
    const f=frames[0],video=reportedVideoInterval({presentationTime:f.presentation-w.realmTimeOrigin,expectedDisplayTime:f.expected-w.realmTimeOrigin,frameIndex:f.frameIndex,expectedFrameIndex,pixelConfidence:f.confident});
    const candidates=projected.filter(x=>x.interval&&Math.abs((x.interval.lo+x.interval.hi)/2-(f.expected-w.realmTimeOrigin))<500);return candidates.length===1?subtractIntervals(candidates[0].interval,video):undefined;});
  return {...evaluateMarkerGates(offsets[0],offsets[1]),offsets};
}
const directory=resolve(root,'.local/improvements/c2-acceptance-'+Date.now()+'-'+randomUUID());await mkdir(directory,{recursive:true});
const summaries=[];let failure;
try{
  await verify();
  for(const mode of ['normal','no-new-audio','wrong-frequency']){
    await verify();const runId=randomUUID(),reportPath=resolve(directory,mode+'-'+runId+'.json');
    try{await access(reportPath);throw Error('Report path already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
    const env={...process.env};for(const k of Object.keys(env))if(k.startsWith('PACED_'))delete env[k];
    Object.assign(env,{PACED_CASE:mode,PACED_EXECUTABLE_PATH:browser,PACED_ENGINE_LABEL:options['--label'],PACED_ENGINE_VERSION:options['--version'],PACED_FREEZE_SHA256:options['--digest'],PACED_REPORT_PATH:reportPath,PACED_RUN_ID:runId});
    const child=spawnSync(process.execPath,['checks/experimental-paced-audio-diagnostic.mjs'],{env,stdio:'inherit',timeout:90000});
    if(child.status!==1||child.signal||child.error)throw Error(`${mode}: diagnostic did not finish with its expected diagnostic exit`);
    const r=JSON.parse(await readFile(reportPath,'utf8'));await verify();
    assert.equal(r.runId,runId);assert.equal(r.mode,mode);assert.equal(r.freezeManifestSha256,options['--digest']);assert(!r.error&&!r.partial&&Array.isArray(r.errors)&&r.errors.length===0,'Diagnostic reported an error, page error or partial result');
    assert.equal(r.engine?.executablePath,browser);assert.equal(r.engine?.label,options['--label']);assert.equal(r.engine?.actualVersion,options['--version']);
    const ownership=JSON.parse(await readFile(resolve(root,`.local/pilot/experimental-paced-ownership-${mode}-${runId}.json`),'utf8'));
    assert.equal(ownership.engine?.actualVersion,options['--version']);assert.equal(ownership.engine?.executablePath,browser);assert(ownership.rootPid&&ownership.identities?.some(x=>x.pid===ownership.rootPid&&x.started),'Missing pre-media root identity');
    const a=r.audit;assert(a&&a.errors?.length===0&&a.signals?.length===0&&a.remaining?.length===0&&a.exit?.code===0&&a.exit?.signal===null,'Owned audit failed');
    for(const phase of ['context-close','client-close','server-close','http-close'])assert(a.phases?.some(x=>x.label===phase&&x.ok===true),`Missing ${phase}`);
    assert(a.identities?.some(x=>x.pid===ownership.rootPid&&x.started===ownership.identities.find(y=>y.pid===ownership.rootPid)?.started),'Browser identity changed');
    for(const phase of ['before-connect','before-media','before-cleanup'])assert(a.snapshots?.some(x=>x.label===phase&&x.pids?.length),'Missing process snapshot');
    if(mode==='normal'){const m=recomputeMarker(r);assert.equal(m.status,'pass','Recomputed marker gate did not pass');assert.deepEqual(m.offsets,r.markerGate.markerIntervals.map(x=>x.offset));}
    const gates=mode==='normal'?evaluatePaced(r):evaluateFreshnessNegative(r);assert.equal(gates.status,'pass',`${mode} gates failed or inconclusive`);assert.equal(r.localGates?.status,'pass','Diagnostic gate inconsistent');
    summaries.push({mode,runId,reportPath,gates});
  }
}catch(error){failure=error instanceof Error?error.message:String(error);process.exitCode=1;}
await writeFile(resolve(directory,'summary.json'),JSON.stringify({scope:'local generated media on the explicitly selected test browser only',browser,version:options['--version'],label:options['--label'],manifest:options['--manifest'],digest:options['--digest'],passed:!failure&&summaries.length===3,failure,summaries},null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(`Local C2 evidence: ${directory}/summary.json`);if(failure)console.error(failure);
