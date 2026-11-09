import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import ts from 'typescript';import vm from 'node:vm';
const source=await readFile(new URL('./shared-link-browser.mjs',import.meta.url),'utf8');const tree=ts.createSourceFile('driver.mjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
function callback(name){let result;function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText(tree)===name){const awaited=n.initializer;assert(ts.isAwaitExpression(awaited));const call=awaited.expression;assert(ts.isCallExpression(call));result=call.arguments[1].getText(tree)}ts.forEachChild(n,visit)}visit(tree);assert(result,name);return result}
const holdCode=callback('windowHandle'),manualCode=callback('manualRequestHandle');
function familyCallback(){let result;function visit(n){if(ts.isBinaryExpression(n)&&n.left.getText(tree)==='p.familyHashes'&&n.operatorToken.kind===ts.SyntaxKind.EqualsToken)result=n.right.getText(tree);ts.forEachChild(n,visit)}visit(tree);assert(result,'family hash observer');return result}
const familyCode=familyCallback();
function fixture(){let t=0,critical=true;const card={clipId:'c',infoHash:'hash',hash:'sha',manifest:{infoHash:'hash',sha256:'parent-sha'}},probe={clipCards:[card],_signedCards:[card],metaRequests:[],metaDropped:0,cardDropped:0,hashDropped:0};const viewer={automaticWait:{clipId:'c',reason:'live-audio-critical'},enabled:true,held:false,manualIntent:false,ownership:null};const window={__sharedHoldWindow:null,__sharedHoldProgress:{resets:0,longestMs:0,requestsDuringInterruptedWindow:0,interruptedRequests:[],interruptedOverflow:0},sameEndPilotTest:{sharedLinkState:()=>({policy:{critical},viewer,directorWaiting:false})},__verifyClipManifestNow:(raw,owner)=>{if(raw.clipId!==owner.clipId||!Array.isArray(raw.objects))throw Error('fixture manifest mismatch');return raw}};const p={manifestPending:{},manifestDrops:0,envelopeDrops:0,errors:0,envelopes:[],manifests:[{sha256:'parent-sha',bytes:new TextEncoder().encode(JSON.stringify({clipId:'c',objects:[]}))}]};const context={window,p,sharedLinkProbe:probe,__chosenClipProof:p,performance:{now:()=>t},document:{querySelector:()=>({checked:true})},Number,Set,TextDecoder};p.familyHashes=vm.runInNewContext('('+familyCode+')',context);return {probe,window,viewer,p,context,run:vm.runInNewContext('('+holdCode+')',context),setTime(v){t=v},setCritical(v){critical=v},manifest(card,objects){p.manifests.push({sha256:card.manifest.sha256,bytes:new TextEncoder().encode(JSON.stringify({clipId:card.clipId,objects:objects.map(infoHash=>({infoHash}))}))})}}}
test('a healthy request in an interrupted window is recorded without invalidating a later complete hold',()=>{const f=fixture();assert.equal(f.run([]),false);f.setTime(100);f.probe.metaRequests.push({lane:'base',hash:'hash',at:100,snapshot:{snapshotAt:101,critical:false,reason:'live-audio-healthy'}});f.setTime(102);f.setCritical(false);assert.equal(f.run([]),false);assert.equal(f.window.__sharedHoldProgress.interruptedRequests[0].classification,'healthy-at-attempt');f.setCritical(true);f.setTime(200);assert.equal(f.run([]),false);f.setTime(3201);const held=f.run([]);assert.equal(held.requestsDuring,0);assert.equal(held.observedAt-held.startedAt,3001);assert(f.window.__sharedHoldProgress.interruptedRequests.every(r=>r.classification==='healthy-at-attempt'))});
test('critical and missing-snapshot attempts are retained as unresolved, never accepted as healthy',()=>{for(const snapshot of [{snapshotAt:101,critical:true,reason:'live-audio-critical'},null,{critical:false},{snapshotAt:101,critical:false,reason:'live-audio-not-required'}]){const f=fixture();f.run([]);f.setTime(100);f.probe.metaRequests.push({lane:'base',hash:'hash',at:100,snapshot});f.setTime(102);f.setCritical(false);f.run([]);assert.notEqual(f.window.__sharedHoldProgress.interruptedRequests[0].classification,'healthy-at-attempt');assert(!f.window.__sharedHoldProgress.interruptedRequests.every(r=>r.classification==='healthy-at-attempt'))}});
test('manual post-click request may target a verified family object and not an unrelated object',()=>{const f=fixture();f.p.manifests=[];f.manifest(f.probe._signedCards[0],['piece']);f.probe.metaRequests.push({lane:'base',hash:'piece',at:51});const run=vm.runInNewContext('('+manualCode+')',f.context);assert.equal(run({id:'c',hash:'hash',at:50}).kind,'family-manifest-or-object');assert.equal(run({id:'c',hash:'hash',at:52}),false);f.p.manifests=f.p.manifests.filter(x=>x.sha256!=='parent-sha');assert.equal(run({id:'c',hash:'hash',at:50}),false)});
test('an attempted request in the completed critical hold fails its zero-request predicate',()=>{const f=fixture();f.run([]);f.setTime(100);f.probe.metaRequests.push({lane:'base',hash:'hash',at:100,snapshot:{snapshotAt:101,critical:true}});f.setTime(102);const held=f.run([]);assert.equal(held.requestsDuring,1);assert.notEqual(held.requestsDuring,0)});
test('interrupted request evidence is bounded and overflow cannot qualify as complete',()=>{const f=fixture();f.run([]);for(let i=0;i<65;i++)f.probe.metaRequests.push({lane:'base',hash:'hash',at:100+i,snapshot:{snapshotAt:101+i,critical:false}});f.setCritical(false);f.setTime(200);f.run([]);assert.equal(f.window.__sharedHoldProgress.interruptedRequests.length,64);assert.equal(f.window.__sharedHoldProgress.interruptedOverflow,1)});

test('child manifest and verified object requests are detected in a critical hold',()=>{for(const hash of ['child-manifest','child-piece']){const f=fixture(),child={clipId:'child',manifest:{infoHash:'child-manifest',sha256:'child-sha'}};f.p.envelopes.push({parentClipId:'c',child});f.manifest(child,['child-piece']);assert.equal(f.run([]),false);f.setTime(100);f.probe.metaRequests.push({lane:'base',hash,at:100});assert.equal(f.run([]).requestsDuring,1)}});
test('an unclassified object waits without qualifying a zero-request hold',()=>{
 const f=fixture(),child={clipId:'child',manifest:{infoHash:'child-manifest',sha256:'child-sha'}};
 f.p.envelopes.push({parentClipId:'c',child});f.p.manifestPending.child=1;
 assert.equal(f.run([]),false);delete f.p.manifestPending.child;
 f.probe.metaRequests.push({lane:'base',hash:'child-piece',at:1});f.setTime(4000);
 assert.equal(f.run([]),false);f.setTime(90000);assert.equal(f.run([]),false);
 f.manifest(child,['child-piece']);assert.equal(f.run([]).requestsDuring,1);
});
test('one interrupted window retains its exact end while waiting for a manifest',()=>{
 const f=fixture();f.run([]);f.p.manifests=[];
 f.probe.metaRequests.push({lane:'base',hash:'hash',at:100,snapshot:{snapshotAt:101,critical:false,reason:'live-audio-healthy'}});
 f.probe.metaRequests.push({lane:'base',hash:'piece',at:101,snapshot:{snapshotAt:101,critical:true,reason:'live-audio-critical'}});
 f.setTime(102);f.setCritical(false);assert.equal(f.run([]),false);
 const closed=f.window.__sharedHoldWindow;assert.equal(closed.endRequests,2);assert.equal(closed.endedAt,102);
 f.setCritical(true);f.setTime(1000);assert.equal(f.run([]),false);assert.equal(f.window.__sharedHoldWindow,closed);
 f.probe.metaRequests.push({lane:'base',hash:'hash',at:1100,snapshot:{snapshotAt:1101,critical:true,reason:'live-audio-critical'}});
 f.manifest(f.probe._signedCards[0],['piece']);f.setTime(1200);assert.equal(f.run([]),false);
 assert.equal(f.window.__sharedHoldProgress.interruptedRequests.length,2);
 assert.equal(f.window.__sharedHoldProgress.interruptedRequests[0].classification,'healthy-at-attempt');
 assert.equal(f.window.__sharedHoldProgress.longestMs,102);
 assert.equal(f.window.__sharedHoldWindow.startedAt,1200);
 f.setTime(4201);assert.equal(f.run([]).requestsDuring,0);
});
test('a child arriving during pending closure cannot hide its earlier object request',()=>{
 const f=fixture();f.run([]);f.p.manifests=[];
 f.probe.metaRequests.push({lane:'base',hash:'hash',at:50,snapshot:{snapshotAt:51,critical:false,reason:'live-audio-healthy'}});
 f.probe.metaRequests.push({lane:'base',hash:'child-piece',at:60,snapshot:{snapshotAt:61,critical:true,reason:'live-audio-critical'}});
 f.setTime(100);f.setCritical(false);assert.equal(f.run([]),false);
 const child={clipId:'child',manifest:{infoHash:'child-manifest',sha256:'child-sha'}};
 f.p.envelopes.push({parentClipId:'c',child});f.manifest(child,['child-piece']);f.manifest(f.probe._signedCards[0],[]);
 f.setTime(500);assert.equal(f.run([]),false);
 assert.equal(f.window.__sharedHoldProgress.interruptedRequests.length,2);
 assert.equal(f.window.__sharedHoldProgress.interruptedRequests[1].classification,'critical-at-attempt-unresolved');
});
test('manual proof recognizes signed manifest dispatch and waits for an unknown object',()=>{
 const f=fixture();f.p.manifests=[];f.probe.metaRequests.push({lane:'base',hash:'piece',at:51});
 const run=vm.runInNewContext('('+manualCode+')',f.context);assert.equal(run({id:'c',hash:'hash',at:50}),false);
 f.probe.metaRequests.push({lane:'base',hash:'hash',at:52});assert.equal(run({id:'c',hash:'hash',at:52}).kind,'parent-manifest');
 assert.equal(f.p.lastFamilyObservation.state,'pending');
 f.manifest(f.probe._signedCards[0],['piece']);assert.equal(run({id:'c',hash:'hash',at:50}).kind,'family-manifest-or-object');
 assert.equal(run({id:'c',hash:'hash',at:53}),false);
});
test('an empty complete request slice proves zero even while an older receipt is pending',()=>{
 const f=fixture();f.p.manifests=[];f.probe.metaRequests.push({lane:'base',hash:'hash',at:-1});
 assert.equal(f.run([]),false);f.setTime(3001);const held=f.run([]);
 assert.equal(f.p.lastFamilyObservation.state,'pending');assert.equal(held.requestsDuring,0);assert.equal(held.traceComplete,true);
});
test('loss still fails on an otherwise empty request slice',()=>{
 for(const kind of ['metadata','manifest','observer']){
  const f=fixture();f.run([]);f.setTime(3001);
  if(kind==='metadata')f.probe.metaDropped=1;if(kind==='manifest')f.p.manifestDrops=1;if(kind==='observer')f.p.errors=1;
  assert.throws(()=>f.run([]),/incomplete/);
 }
});
test('mixed known and unknown requests cannot hide the unknown part',()=>{
 const f=fixture();f.run([]);f.probe.metaRequests.push({lane:'base',hash:'hash',at:100});f.probe.metaRequests.push({lane:'base',hash:'late-child-manifest',at:101});
 f.setTime(4000);assert.equal(f.run([]),false);
 f.p.envelopes.push({parentClipId:'c',child:{clipId:'late-child',manifest:{infoHash:'late-child-manifest',sha256:'late-child-sha'}}});
 assert.equal(f.run([]).requestsDuring,2);
});
test('a healthy unknown interrupted request is labelled as an upper bound, never excluded',()=>{
 const f=fixture();f.run([]);f.probe.metaRequests.push({lane:'base',hash:'unknown',at:100,snapshot:{snapshotAt:101,critical:false,reason:'live-audio-healthy'}});
 f.setTime(102);f.setCritical(false);assert.equal(f.run([]),false);
 assert.equal(f.window.__sharedHoldProgress.interruptedRequests[0].attribution,'healthy-base-upper-bound');
 assert.equal(f.window.__sharedHoldProgress.requestsDuringInterruptedWindow,1);
});
test('invalid family data and evidence overflow remain hard failures',()=>{
 for(const kind of ['overflow','invalid']){
  const f=fixture();if(kind==='overflow')f.p.manifestDrops=1;else f.p.manifests[0].bytes=new TextEncoder().encode('{"clipId":"wrong","objects":[]}');
  assert.throws(()=>f.run([]),kind==='overflow'?/incomplete/:/mismatch/);
 }
});
