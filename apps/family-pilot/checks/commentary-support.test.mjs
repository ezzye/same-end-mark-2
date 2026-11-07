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
    ['first x last', ['first', 'first'], 'first'],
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
