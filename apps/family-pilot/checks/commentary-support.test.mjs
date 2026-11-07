import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createDeepseekCommentary} from '../deepseek-commentary.mjs';
import {validateCommentaryResult} from '../commentary-contract.mjs';

const built = await build({stdin: {contents: "export * from './src/transcript-room.ts';export * from './src/authority.ts';export * from './src/commentary-room.ts'", resolveDir: process.cwd()}, bundle: true, platform: 'node', format: 'esm', write: false});
const {createTranscriptRoom, createSourceIdentity, createCommentaryRoom} = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].contents).toString('base64'));
const first = 'first', last = 'last';
const atCharacterLimit = `first ${'.'.repeat(109)} last`;
const atByteLimit = `first ${'界'.repeat(49)}xx last`;
const source = text => ({id: 'source', revision: 0, text});
const output = quotes => ({text: 'Short update.', evidence: quotes.map(quote => ({ref: '1', quote}))});
async function generate(text, quotes = [first, last], purpose = 'commentary') {
  const provider = createDeepseekCommentary({apiKey: 'fixture-only', fetchImpl: async () => new Response(JSON.stringify({choices: [{finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify(output(quotes))}}]}))});
  return provider({transcripts: [source(text)], purpose});
}

test('every declared same-source quote survives at both wire boundaries for commentary and captions', async () => {
  assert.equal(atCharacterLimit.length, 120); assert.equal(Buffer.byteLength(atByteLimit), 160);
  for (const purpose of ['commentary', 'clip-caption']) for (const text of [atCharacterLimit, atByteLimit]) for (const quotes of [[first, last], [last, first]]) {
    const {usage, ...result} = await generate(text, quotes, purpose);
    assert.equal(result.evidence.length, 1); assert.equal(result.evidence[0].quote, text);
    assert.equal(validateCommentaryResult(result, [source(text)], purpose), result);
    for (const quote of quotes) assert(result.evidence[0].quote.includes(quote));
  }
});

test('one extra character or byte rejects all generated text in both purposes', async () => {
  const texts = [`first ${'.'.repeat(110)} last`, `first ${'界'.repeat(50)} last`];
  assert.equal(texts[0].length, 121); assert.equal(Buffer.byteLength(texts[1]), 161);
  for (const purpose of ['commentary', 'clip-caption']) for (const text of texts) for (const quotes of [[first, last], [last, first]]) {
    await assert.rejects(generate(text, quotes, purpose), {code: 'COMMENTARY_RESPONSE'});
  }
});

test('identical, nested and overlapping exact quotes retain all declared support', async () => {
  for (const [text, quotes, expected] of [
    ['first x last', ['first', 'first'], 'first x last'],
    ['first x last', ['first x last', 'x'], 'first x last'],
    ['first x last', ['first x', 'x last'], 'first x last'],
    ['first x last', ['x last', 'first x'], 'first x last'],
  ]) {
    const result = await generate(text, quotes); assert.equal(result.evidence[0].quote, expected);
    for (const quote of quotes) assert(result.evidence[0].quote.includes(quote));
  }
});

test('accepted merged support remains unchanged through signed publication and peer validation', async () => {
  const identity = await createSourceIdentity(), sent = [], transcripts = createTranscriptRoom(() => {});
  const base = {roomId: 'test-room', sourceKey: identity.publicKey, current: () => true, peers: () => ['test-peer'], send: (_peer, raw) => {sent.push(raw); return true;}, changed: () => {}};
  transcripts.attach({...base, privateKey: identity.privateKey}); await transcripts.publish(atByteLimit, 0, 1000);
  const entry = transcripts.list()[0], provider = createDeepseekCommentary({apiKey: 'fixture-only', fetchImpl: async () => new Response(JSON.stringify({choices: [{finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify(output([first, last]))}}]}))});
  const {usage, ...result} = await provider({transcripts: [entry]}); validateCommentaryResult(result, [entry]);
  sent.length = 0;
  const host = createCommentaryRoom(() => {}), peer = createCommentaryRoom(() => {}), context = {...base, transcripts: () => transcripts.list()};
  host.attach({...context, privateKey: identity.privateKey}); peer.attach(context);
  await host.publish(result, [entry], () => true); assert.equal(sent.length, 1); assert(Buffer.byteLength(sent[0]) <= 4096);
  peer.receive('test-peer', sent[0]); assert.equal(peer.list().length, 1);
  assert.equal(peer.list()[0].text, result.text); assert.equal(peer.list()[0].evidence[0].quote, atByteLimit);
  const tampered = JSON.parse(sent[0]); tampered.evidence[0].quote = first; peer.receive('test-peer', JSON.stringify(tampered));
  assert.equal(peer.list().length, 1); assert.equal(peer.list()[0].evidence[0].quote, atByteLimit);
});

test('short exact sampled context is retained before commentary or caption publication',async()=>{
 const text='Greetinal football match. Green United and Blue City are level at one goal each.';
 const sources=Object.freeze([Object.freeze({id:'sample',revision:0,text})]);
 for(const purpose of ['commentary','clip-caption']){
  const provider=createDeepseekCommentary({apiKey:'fixture-only',fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text:'Audio mentions Green United and Blue City in a football context.',evidence:[{ref:'1',quote:'Green United and Blue City are level at one goal each.'}]})}}]}))});
  const result=await provider({transcripts:sources,purpose});
  assert.deepEqual(result.evidence,[{id:'sample',revision:0,quote:text}]);
  assert.equal(sources[0].text,text);assert(result.evidence[0].quote.includes('football match'));
 }
});

test('whole-source context expansion respects both existing caps including non-BMP text',async()=>{
 const fit=['A'+'x'.repeat(119),'A'+'界'.repeat(53),'A'+'😀'.repeat(39)+'abc'];
 for(const purpose of ['commentary','clip-caption']) for(const text of fit){
  const result=await generate(text,['A'],purpose);assert.equal(result.evidence[0].quote,text);
  const over=await generate(text+'x',['A'],purpose);assert.equal(over.evidence[0].quote,'A');
 }
});

test('context expansion never rescues an invalid original model quote',async()=>{
 for(const purpose of ['commentary','clip-caption'])for(const quotes of [['missing'],['first','missing'],[' ']])await assert.rejects(generate('first x last',quotes,purpose),{code:'COMMENTARY_RESPONSE'});
});

test('expanded short context keeps its signed source and survives actual peer validation',async()=>{
 const identity=await createSourceIdentity(),wire=[],transcripts=createTranscriptRoom(()=>{});
 const base={roomId:'short-context-room',sourceKey:identity.publicKey,current:()=>true,peers:()=>['peer'],send:(_peer,raw)=>{wire.push(raw);return true},changed:()=>{}};
 transcripts.attach({...base,privateKey:identity.privateKey});
 const text='A shot is heard. It was ruled out for offside.';await transcripts.publish(text,1000,5000);const signed=transcripts.list()[0];
 const provider=createDeepseekCommentary({apiKey:'fixture-only',fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({text:'The audio describes a shot ruled out for offside.',evidence:[{ref:'1',quote:'A shot is heard.'}]})}}]}))});
 const {usage,...result}=await provider({transcripts:[signed]});
 assert.deepEqual(result.evidence,[{id:signed.id,revision:signed.revision,quote:text}]);
 wire.length=0;const host=createCommentaryRoom(()=>{}),peer=createCommentaryRoom(()=>{}),context={...base,transcripts:()=>transcripts.list()};
 host.attach({...context,privateKey:identity.privateKey});peer.attach(context);await host.publish(result,[signed],()=>true);
 assert.equal(wire.length,1);assert(Buffer.byteLength(wire[0])<=4096);peer.receive('peer',wire[0]);
 assert.equal(peer.list()[0].evidence[0].quote,text);assert.equal(peer.list()[0].evidence[0].transcript.signature,signed.signature);
 const tampered=JSON.parse(wire[0]);tampered.evidence[0].quote='A shot is heard.';peer.receive('peer',JSON.stringify(tampered));
 assert.equal(peer.list()[0].evidence[0].quote,text);assert.equal(transcripts.list()[0].text,text);
});

test('direct adapter rejects duplicate source IDs before provider work',async()=>{
 for(const purpose of ['commentary','clip-caption','event-selection'])for(const revision of [0,1]){
  let calls=0;const provider=createDeepseekCommentary({apiKey:'fixture-only',fetchImpl:async()=>{calls++;throw Error('must not run')}});
  const transcripts=[{id:'duplicate',revision:0,text:'A shot is heard.'},{id:'duplicate',revision,text:'Different source words.'}];
  await assert.rejects(provider({purpose,transcripts}),{code:'COMMENTARY_INPUT'});assert.equal(calls,0);assert.equal(transcripts[1].text,'Different source words.');
 }
});
