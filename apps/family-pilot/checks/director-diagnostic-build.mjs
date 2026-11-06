// Diagnostic-only build generator. Run ONLY in an isolated copy, never a release checkout.
// Required: PILOT_DIAG_DIR absolute fresh directory; PILOT_DIAG_APP_SHA,
// PILOT_DIAG_DIRECTOR_SHA, PILOT_DIAG_RUNNER_SHA, PILOT_DIAG_PROD_BUNDLE_SHA.
// Produces a separate bundle and generated runner; never modifies src or dist.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
const digest=b=>createHash('sha256').update(b).digest('hex');
const out=process.env.PILOT_DIAG_DIR;assert(out?.startsWith('/'),'absolute PILOT_DIAG_DIR required');
const base=await realpath('.'),target=resolve(out);assert(target.startsWith(base+'/.local/'),'diagnostic output must be a fresh directory under isolated copy .local');
const paths={'src/app.ts':'PILOT_DIAG_APP_SHA','src/stream-director.ts':'PILOT_DIAG_DIRECTOR_SHA','checks/automatic-stream-browser.mjs':'PILOT_DIAG_RUNNER_SHA','dist/app.js':'PILOT_DIAG_PROD_BUNDLE_SHA'};
const originals={};for(const [p,key] of Object.entries(paths)){const data=await readFile(p),actual=digest(data),expected=process.env[key];assert(/^[a-f0-9]{64}$/.test(expected||'')&&actual===expected,`${p} expected SHA mismatch`);originals[p]=actual}
await mkdir(target,{recursive:false,mode:0o700});
const replaceOnce=(s,old,next,label)=>{const n=s.split(old).length-1;assert.equal(n,1,`${label} transform count`);return s.replace(old,next)};
let transforms=0;
const instrumentation=`
 const diag=(()=>{const trace={events:[],dropped:0};let row,started=false;const record=(type,detail={})=>{try{if(type==='start-choices'&&!started){trace.events.length=0;trace.dropped=0;started=true}if(!started)return;if(trace.events.length>=128){trace.dropped++;return}const list=document.querySelector('#room-timeline'),button=document.querySelector('#clip-download-cancel'),image=row?.querySelector('img.clip-picture'),r=button?.getBoundingClientRect();trace.events.push({type,at:performance.now(),windowY:window.scrollY,listTop:list?.scrollTop??null,busyHeight:r?.height??null,image:row?{connected:row.isConnected,decoded:!!image?.complete&&(image?.naturalWidth||0)>0}:null,...detail})}catch{}};const scroll=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(...args){const result=Reflect.apply(scroll,this,args);if(this.matches?.('li[data-entry-type]'))row=this;return result};for(const type of ['wheel','touchmove','pointerdown','keydown','focusin','scroll'])window.addEventListener(type,e=>record('event',{event:type,trusted:e.isTrusted,surface:e.target===document?'document':e.target===document.querySelector('#room-timeline')?'timeline':'other'}),{capture:true,passive:true});window.__directorDiagnostic=trace;return record})();
`;
let src=await readFile('src/stream-director.ts','utf8');
for(const [old,next,label] of [
 [" const now=options.now||(()=>performance.now());", " const now=options.now||(()=>performance.now());"+instrumentation,'inject'],
 ["  if(!active)return;active=false;", "  if(!active)return;diag('finish');active=false;",'finish'],
 ["  if(now()>=deadline){finish();return}", "  if(now()>=deadline){diag('deadline');finish();return}",'deadline'],
 ["   if(!options.valid(choice))continue;", "   if(!options.valid(choice)){diag('queued-invalid',{kind:choice.kind});continue;}",'queued invalid'],
 ["   if(!options.present(choice)){current=undefined;continue}", "   if(!options.present(choice)){diag('present-failed',{kind:choice.kind});current=undefined;continue}diag('presented',{kind:choice.kind,dwellMs:choice.dwellMs});",'present'],
 ["    if(!options.valid(choice)||now()>=until){next(stamp);return}", "    if(!options.valid(choice)){diag('timer-invalid',{kind:choice.kind});next(stamp);return}if(now()>=until){diag('timer-expired',{kind:choice.kind});next(stamp);return}",'timer'],
 ["  finish();\n }\n return {", "  diag('queue-empty');finish();\n }\n return {",'empty'],
 ["queue=selectDirectorCards(options.candidates().filter(candidate=>!seen.has(candidate.key)));if(!queue.length)return;", "queue=selectDirectorCards(options.candidates().filter(candidate=>!seen.has(candidate.key)));diag('start-choices',{choices:queue.map(x=>({kind:x.kind,dwellMs:x.dwellMs}))});if(!queue.length)return;",'choices'],
 ["  cancel(){finish()},", "  cancel(){diag('cancel');finish()},",'cancel'],
 ["  veto(){armed=false;finish()},", "  veto(){diag('veto');armed=false;finish()},",'veto'],
 ["  sourceChanged(){finish();seen.clear()},", "  sourceChanged(){diag('source-changed');finish();seen.clear()},",'source'],
 ["  reset(){armed=true;finish();seen.clear()},", "  reset(){diag('reset');armed=true;finish();seen.clear()},",'reset'],
 ["revalidate(){if(current&&!options.valid(current)){if(timer", "revalidate(){if(current&&!options.valid(current)){diag('revalidate-invalid',{kind:current.kind});if(timer",'revalidate']
]){src=replaceOnce(src,old,next,label);transforms++}
const result=await build({entryPoints:['src/app.ts'],bundle:true,platform:'browser',format:'iife',target:['chrome120','safari17'],sourcemap:false,write:false,plugins:[{name:'diagnostic-director',setup(b){b.onLoad({filter:/[\\/]src[\\/]stream-director\.ts$/},()=>({contents:src,loader:'ts',resolveDir:resolve('src')}))}}]});
assert.equal(result.outputFiles.length,1);const bundle=result.outputFiles[0].contents,debugSha=digest(bundle);assert.notEqual(debugSha,originals['dist/app.js'],'debug bundle must differ from production');const bundlePath=join(target,'director-debug-app.js');await writeFile(bundlePath,bundle,{mode:0o600,flag:'wx'});
let runner=await readFile('checks/automatic-stream-browser.mjs','utf8');
runner=replaceOnce(runner,"const hash=b=>createHash('sha256').update(b).digest('hex');",`const hash=b=>createHash('sha256').update(b).digest('hex');\nassert(directorMode&&!shaped,'diagnostic runner requires PILOT_DIRECTOR=1 without shaping');const diagnosticPath=process.env.PILOT_DIAG_BUNDLE;assert(diagnosticPath===${JSON.stringify(bundlePath)},'exact diagnostic bundle required');const diagnosticBytes=await readFile(diagnosticPath);assert.equal(hash(diagnosticBytes),${JSON.stringify(debugSha)},'diagnostic bundle hash mismatch');`,'runner bundle');
runner=replaceOnce(runner,"const hashes=async()=>Object.fromEntries","files.push(diagnosticPath,'checks/director-diagnostic-generated.mjs');\nconst hashes=async()=>Object.fromEntries",'runner hashes');
runner=replaceOnce(runner,"const p=await context.newPage();pages.push(p);", "const p=await context.newPage();pages.push(p);await p.route('**/app.js',route=>route.fulfill({status:200,contentType:'text/javascript; charset=utf-8',body:diagnosticBytes}));",'runner route');
runner=replaceOnce(runner,"finally{\n observations.providerCounts=providerSnapshot();", "finally{\n if(directorMode&&pages[1]&&!pages[1].isClosed())try{observations.diagnosticTrace=await independent(pages[1].evaluate(()=>window.__directorDiagnostic||null),1500)}catch{errors.push('diagnostic trace unavailable')}\n observations.providerCounts=providerSnapshot();",'runner capture');
runner=replaceOnce(runner,"const report={shaped,directorMode,requireGesture,autoplayPolicy,runLimitMs:", "const report={diagnosticOnly:true,productionQualification:false,debugBundleSha256:"+JSON.stringify(debugSha)+",shaped,directorMode,requireGesture,autoplayPolicy,runLimitMs:",'runner flag');
// Generated runner must sit under checks so its original relative imports remain correct.
const generated=join(base,'checks/director-diagnostic-generated.mjs');await writeFile(generated,runner,{mode:0o600,flag:'wx'});
for(const [p,expected] of Object.entries(originals))assert.equal(digest(await readFile(p)),expected,`${p} changed during diagnostic build`);
await writeFile(join(target,'manifest.json'),JSON.stringify({diagnosticOnly:true,productionQualification:false,originals,debugSha,transforms,generatedRunnerSha256:digest(Buffer.from(runner)),bundlePath,generatedRunner:generated},null,2)+'\n',{mode:0o600,flag:'wx'});
console.log(JSON.stringify({diagnosticOnly:true,debugSha,transforms,manifest:join(target,'manifest.json'),generatedRunner:generated}));
