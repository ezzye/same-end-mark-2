import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,tick} from './clip-app-fixture.mjs';

test('an empty receiver has controls and status rather than a decorative programme placeholder',async()=>{
 const f=await fixture();f.api.setRole('viewer');f.api.connect();f.api.renderProgramme();await tick();
 assert.equal(f.elements('programme-orientation').hidden,true);
 assert.equal(f.elements('programme-source-choice').classList.contains('hidden'),true);
 assert.equal(f.api.programme().intent,'paused');
 assert.match(f.elements('programme-state').textContent,/paused/i);
 assert.notEqual(f.elements('stream-sound').hidden,true);
 assert.notEqual(f.elements('watch-start').hidden,true);
});

test('an actual native-ready paused source can keep its programme orientation',async()=>{
 const f=await fixture();f.api.setRole('viewer');f.api.connect();const p=f.api.programmer();p.pause();
 const audio=f.elements('programme-live-audio');audio.src='blob:received-source';audio.currentSrc=audio.src;audio.readyState=3;
 p.setLive({sourceId:'r',connected:true,available:true,decodable:true,startReady:true,positionExpired:false});f.api.renderProgramme();await tick();
 assert.equal(f.elements('programme-orientation').hidden,false);
 assert.match(f.elements('programme-state').textContent,/paused/i);
 audio.error={code:3};f.api.renderProgramme();await tick();assert.equal(f.elements('programme-orientation').hidden,true);
});
