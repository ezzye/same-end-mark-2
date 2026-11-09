import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {build} from 'esbuild';
const b=await build({entryPoints:['src/media-anchoring.ts'],bundle:true,format:'esm',platform:'node',write:false});const {createMediaAnchoring,automaticFollowingEligible}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
test('two media owners do not clear each other',()=>{let enabled=false;const panel={classList:{toggle(name,on){assert.equal(name,'media-following');enabled=on}}};const manager=createMediaAnchoring(panel),video=manager.owner('video'),audio=manager.owner('audio');video(true);audio(false);assert(enabled);audio(true);video(false);assert(enabled);audio(false);assert(!enabled)});
test('CSS and app bind the shared controller to the session panel and both stages',async()=>{const [html,app]=await Promise.all([readFile('index.html','utf8'),readFile('src/app.ts','utf8')]);assert.match(html,/#session-panel\.media-following\s*\{\s*overflow-anchor\s*:\s*none\s*\}/);assert.match(app,/createMediaAnchoring\(\$\('session-panel'\)\)/);assert.match(app,/videoFollowing\s*=\s*mediaAnchoring\.owner\('video'\)/);assert.match(app,/audioFollowing\s*=\s*mediaAnchoring\.owner\('audio'\)/);assert.match(app,/const clipStage\s*=\s*createClipCardStage\(\{[\s\S]*?onFollowingMediaChange:\s*active\s*=>\s*\{\s*videoFollowing\(active\);\s*timelineView\.refreshLatest\(\)\s*\}/);assert.match(app,/const audioStage\s*=\s*createClipCardStage\(\{[\s\S]*?onFollowingMediaChange:\s*active\s*=>\s*\{\s*audioFollowing\(active\);\s*timelineView\.refreshLatest\(\)\s*\}/)});

test('automatic following keeps anchoring disabled across a parked player and yields to reader intent',()=>{
 let enabled=false;const panel={classList:{toggle(_name,on){enabled=on}}},manager=createMediaAnchoring(panel),automatic=manager.automatic('automatic'),video=manager.owner('video');
 automatic.update(true);video(true);video(false);assert.equal(enabled,true,'parking a completed player retains the automatic owner');
 automatic.veto();assert.equal(enabled,false);automatic.update(true);assert.equal(enabled,false,'render updates cannot silently undo reader intent');
 automatic.rearm();assert.equal(enabled,true);automatic.update(false);assert.equal(enabled,false,'pause, hidden, manual or disconnected state removes ownership');
 automatic.update(true);assert.equal(enabled,true);automatic.veto();automatic.update(false);assert.equal(enabled,false,'leave stays disarmed');
});


test('app eligibility and owner retain following through recovery but never erase reader veto',()=>{
 let enabled=false;const manager=createMediaAnchoring({classList:{toggle(_name,on){enabled=on}}}),owner=manager.automatic('automatic');
 const state={viewer:true,connected:true,visible:true,reading:false,enabled:true,highlights:true,suspended:false,userPaused:false,manual:false,programmePaused:false};
 const apply=()=>owner.update(automaticFollowingEligible(state));apply();assert(enabled);
 state.connected=false;apply();assert(!enabled);state.connected=true;apply();assert(enabled,'automatic reconnect preserves armed intent');
 owner.veto();state.connected=false;apply();state.connected=true;apply();assert(!enabled,'reconnect cannot override reader veto');
 owner.rearm();apply();assert(enabled);for(const key of ['visible','enabled','highlights']){state[key]=false;apply();assert(!enabled,key);state[key]=true;apply();assert(enabled,key)}
 for(const key of ['reading','suspended','userPaused','manual','programmePaused']){state[key]=true;apply();assert(!enabled,key);state[key]=false;apply();assert(enabled,key)}
 state.programmePaused=true;apply();owner.veto();state.programmePaused=false;apply();assert(!enabled);owner.rearm();apply();assert(enabled,'explicit rearm after resume');
});
