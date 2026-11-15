import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/key-moment-clips.ts'],bundle:true,format:'esm',platform:'node',write:false});const {keyMomentClips}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));
test('key-moment clips are found only through standing top-significance Editor posts and signed positions',()=>{
 const t={id:'cited',roomId:'room',sourceKey:'source',signature:'ts',revision:0,text:'It is in!',startMs:1000,endMs:2000},clips=[{clipId:'goal',roomId:'room',sourceKey:'source',signature:'cs'},{clipId:'other',roomId:'room',sourceKey:'source',signature:'os'}];
 const position=(kind,id)=>kind==='transcript'?{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'ts'},recordingId:'r',startMs:1000,endMs:2000,uncertaintyMs:0}:id==='goal'?{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'cs'},recordingId:'r',startMs:0,endMs:5000,uncertaintyMs:0}:{roomId:'room',sourceKey:'source',subject:{kind,id,signature:'os'},recordingId:'r',startMs:9000,endMs:15000,uncertaintyMs:0};
 const post=fields=>({type:'ai-commentary',version:'semk2-commentary/2',kind:'update',headline:'Headline',significance:1,updated:false,roomId:'room',sourceKey:'source',id:'p',revision:0,text:'It is in!',model:'deepseek-flash',edited:false,withdrawn:false,signature:'s',evidence:[{transcript:t,quote:'It is in!'}],...fields});
 const key=post({kind:'key-moment',significance:3});
 assert.deepEqual([...keyMomentClips([key],()=>'current',clips,position)],['goal']);
 assert.deepEqual([...keyMomentClips([key],()=>'unknown',clips,position)],['goal'],'a newcomer who has not yet verified the transcript still gets the key moment');
 assert.deepEqual([...keyMomentClips([post({})],()=>'current',clips,position)],[],'routine posts do not mark a clip');
 assert.deepEqual([...keyMomentClips([post({significance:2,kind:'correction'})],()=>'current',clips,position)],[]);
 assert.deepEqual([...keyMomentClips([key],()=>'stale',clips,position)],[]);assert.deepEqual([...keyMomentClips([{...key,withdrawn:true}],()=>'current',clips,position)],[]);
 assert.deepEqual([...keyMomentClips([{...key,version:'semk2-commentary/1'}],()=>'current',clips,position)],[],'plain commentary has no significance');
 assert.deepEqual([...keyMomentClips([key],()=>'current',clips,()=>undefined)],[],'no signed position, no clip');
 assert.deepEqual([...keyMomentClips([key],()=>{throw Error('x')},clips,position)],[]);
});
