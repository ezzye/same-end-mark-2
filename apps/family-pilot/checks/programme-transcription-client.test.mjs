import {build} from 'esbuild';
import assert from 'node:assert/strict';
import test from 'node:test';

const {outputFiles}=await build({entryPoints:['src/programme-transcription.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {createProgrammeRecognizer,programmeTranscriptionConfig,requestProgrammeSpeech}=
 await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const endpoint={available:true,url:'https://ai.example.org/api/transcription',maxDurationMs:15000};
const room={roomId:'fixture-room',sourceKey:'fixture-source',token:'fixture-token'};
const pcm=new Float32Array(32000).fill(0.25);
const gpt=(requestId,text,extra={})=>Response.json({requestId,text,model:'gpt-transcribe',...extra});
const localResult={segments:[{text:'Local recognition',startMs:100,endMs:1200}],omittedSegments:0,adjustedSegments:0};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve}};

test('hosted audio can only go to the advertised AI origin or this site',()=>{
 assert.deepEqual(programmeTranscriptionConfig(endpoint,'https://ai.example.org/','https://www.example.org'),endpoint);
 assert.equal(programmeTranscriptionConfig(endpoint,'https://other.example.org/','https://www.example.org'),undefined);
 for(const patch of [{url:endpoint.url+'?another=destination'},{url:endpoint.url.replace('https:','http:')},{maxDurationMs:30000}]){
  assert.equal(programmeTranscriptionConfig({...endpoint,...patch},'https://ai.example.org/','https://www.example.org'),undefined);
 }
});

test('the fixed host endpoint receives the private metadata in headers and PCM WAV in the request body',async()=>{
 const recognise=requestProgrammeSpeech(endpoint,room,()=>'window-a',async(url,init)=>{
  assert.equal(url,endpoint.url);
  assert.deepEqual(init.headers,{Authorization:'Bearer fixture-token','Content-Type':'audio/wav',
   'X-Room-Id':'fixture-room','X-Source-Key':'fixture-source','X-Request-Id':'window-a'});
  assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.referrerPolicy,'no-referrer');
  const wav=new DataView(init.body);
  assert.equal(init.body.byteLength,64044);
  assert.equal(String.fromCharCode(...new Uint8Array(init.body,0,4)),'RIFF');
  assert.equal(wav.getUint16(22,true),1);
  assert.equal(wav.getUint32(24,true),16000);
  assert.equal(wav.getUint16(34,true),16);
  assert.equal(wav.getInt16(44,true),8192);
  return gpt('window-a','The keeper parries the shot.');
 });
 const result=await recognise(pcm,new AbortController().signal);
 assert.equal(result.recogniser,'openai');assert.equal(result.timing,'window');
 assert.deepEqual(result.segments,[{text:'The keeper parries the shot.',startMs:0,endMs:2000}]);
});

test('genuine matching offsets stay bounded and an empty result stays empty',async()=>{
 let text='Saved well!', words=[{text:'Saved',startMs:150,endMs:420},{text:'well!',startMs:440,endMs:730}];
 const recognise=requestProgrammeSpeech(endpoint,room,()=>'window-a',async()=>gpt('window-a',text,{words}));
 const signal=new AbortController().signal;
 assert.deepEqual((await recognise(pcm,signal)).segments,[{text,startMs:150,endMs:730}]);
 words[1].startMs=419;
 assert.equal((await recognise(pcm,signal)).timing,'window');
 text='   ';
 assert.deepEqual((await recognise(pcm,signal)).segments,[]);
});

test('timeout falls back on the original PCM once, discards a late response and probes with a later window',async()=>{
 const late=deferred(),states=[];let now=100,attempts=0,locals=0,aborted=false,results=0;
 const recognizer=createProgrammeRecognizer({now:()=>now,timeoutMs:10,state:value=>states.push(value),
  hosted:async(_pcm,signal)=>{
   if(++attempts===1){signal.addEventListener('abort',()=>{aborted=true});return late.promise}
   return {...localResult,recogniser:'openai'};
  }});
 const submit=()=>new Promise((resolve,reject)=>recognizer.submit({pcm,
  local:async same=>{assert.equal(same,pcm);locals++;return localResult},
  result:value=>{results++;resolve(value)},error:reject}));
 assert.equal((await submit()).recogniser,undefined);
 assert.equal(aborted,true);
 late.resolve({...localResult,recogniser:'openai'});
 await tick();assert.equal(results,1);
 now+=10000;await submit();assert.equal(attempts,1);
 now+=21000;assert.equal((await submit()).recogniser,'openai');
 assert.equal(attempts,2);assert.equal(locals,2);assert.equal(results,3);
 assert.deepEqual(states,['local-fallback','local-fallback','hosted']);
 recognizer.stop();
});

test('a room allowance uses the delay from Retry-After and selects local audio in the meantime',async()=>{
 let now=0,attempts=0;
 const hosted=requestProgrammeSpeech(endpoint,room,()=>'window-a',async()=>{
  attempts++;
  return attempts===1?new Response('',{status:429,headers:{'Retry-After':'90'}}):gpt('window-a','');
 });
 const recognizer=createProgrammeRecognizer({hosted,now:()=>now,state:()=>{}});
 const submit=()=>new Promise((resolve,reject)=>recognizer.submit({pcm,local:async()=>localResult,result:resolve,error:reject}));
 assert.equal(await submit(),localResult);
 now=89999;assert.equal(await submit(),localResult);
 now=90001;assert.deepEqual((await submit()).segments,[]);
 assert.equal(attempts,2);
 recognizer.stop();
});

test('a temporarily unready host falls back and can recover after the authorization backoff',async()=>{
 let now=0,attempts=0;
 const hosted=requestProgrammeSpeech(endpoint,room,()=>'window-a',async()=>{
  attempts++;
  return attempts===1?new Response('',{status:403}):gpt('window-a','Host is ready.');
 });
 const recognizer=createProgrammeRecognizer({hosted,now:()=>now,state:()=>{}});
 const submit=()=>new Promise((resolve,reject)=>recognizer.submit({pcm,local:async()=>localResult,result:resolve,error:reject}));
 assert.equal(await submit(),localResult);
 now=299999;assert.equal(await submit(),localResult);
 now=300001;assert.equal((await submit()).segments[0].text,'Host is ready.');
 assert.equal(attempts,2);
 recognizer.stop();
});

test('stopping a source aborts its upload and omits the waiting window',async()=>{
 const source=new AbortController(),late=deferred(),errors=[],results=[];
 let attempts=0,local=0,aborted=false;
 const recognizer=createProgrammeRecognizer({signal:source.signal,state:()=>{}, hosted:async(_pcm,signal)=>{
  attempts++;signal.addEventListener('abort',()=>{aborted=true});return late.promise;
 }});
 const submit=()=>recognizer.submit({pcm,local:async()=>{local++;return localResult},result:v=>results.push(v),error:e=>errors.push(e)});
 submit();submit();
 source.abort();late.resolve(localResult);await tick();
 assert.equal(aborted,true);assert.equal(attempts,1);assert.equal(local,0);
 assert.deepEqual(results,[]);assert.deepEqual(errors,[]);
});
