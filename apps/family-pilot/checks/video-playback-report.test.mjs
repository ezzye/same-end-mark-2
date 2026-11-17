import test from 'node:test';
import assert from 'node:assert/strict';
import {createVideoPlaybackReport,videoDevice} from '../src/video-playback-report.ts';
function fixture(){
 let at=0,next=0;const callbacks=new Map();
 const video={currentSrc:'blob:clip',videoWidth:320,paused:false,requestVideoFrameCallback(fn){callbacks.set(++next,fn);return next;},cancelVideoFrameCallback(id){callbacks.delete(id);}};
 const api=createVideoPlaybackReport({video,device:videoDevice('Android Chrome/130',0),selected:id=>id==='chosen',changed(){},now:()=>at});
 return {api,video,frame(ms,t){at=ms;const todo=[...callbacks.values()];callbacks.clear();for(const fn of todo)fn(ms,{mediaTime:t});}};
}
test('counts advancing frames only for the chosen post and a single user press',()=>{
 const f=fixture();f.api.start('chosen');f.frame(200,.1);f.frame(320,.1);
 assert.equal(JSON.parse(f.api.wire()).moving,0);f.frame(400,.2);const r=JSON.parse(f.api.wire());
 assert.equal(r.presses,1);assert.equal(r.withinFive,1);assert.equal(r.firstFrameMs,200);
 f.api.start('other');f.frame(500,.4);f.frame(550,.5);f.api.failed('other','decode');assert.equal(JSON.parse(f.api.wire()).decode,1);f.api.reset();
});
test('tracks late success, cancellation and failures; room peers exchange only bounded counters',()=>{
 const f=fixture();f.api.start('chosen');f.frame(4000,0);f.frame(5100,.1);f.api.start('chosen');f.api.cancel();f.api.start('chosen');f.api.failed('chosen','transfer');
 const wire=f.api.wire(),r=JSON.parse(wire);assert.equal(r.withinFive,0);assert.equal(r.moving,1);assert.equal(r.cancelled,1);assert.equal(r.transfer,1);
 const other=fixture();assert.equal(other.api.receive('p',wire),true);assert.match(other.api.lines()[0][0],/peer 1.*Android Chrome/);
 other.api.receive('p',wire);assert.equal(other.api.lines().length,1);
 other.api.receive('p',JSON.stringify({...r,moving:100}));assert.match(other.api.lines()[0][1],/1 showed moving/);
 assert.equal(other.api.receive('p',JSON.stringify({type:'text',text:wire.repeat(4)})),false);
 other.api.forget('p');assert.deepEqual(other.api.lines(),[]);f.api.reset();
});
