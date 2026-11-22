import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const built = await build({entryPoints: [fileURLToPath(new URL('../src/post-text.ts', import.meta.url))], bundle: true, format: 'esm', write: false});
const {POST_LIMIT, postParts, postRoomLeft, showPostText, limitPost} =
  await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));

class Element {
  constructor(tag) { this.tagName = tag; this.dataset = {}; this.children = []; this.textContent = ''; this.listeners = {}; this.value = ''; }
  replaceChildren(...nodes) { this.children = nodes; this.textContent = nodes.map(node => node.textContent).join(''); }
  addEventListener(name, fn) { this.listeners[name] = fn; }
}
globalThis.document = {createElement: tag => new Element(tag), createTextNode: text => ({textContent: text})};

test('a post keeps its words and turns https addresses into links', () => {
  assert.deepEqual(postParts('No links here.'), ['No links here.']);
  assert.deepEqual(postParts('Seen this? https://www.bbc.co.uk/sport/football/live/spain-england, it says so (https://en.wikipedia.org/wiki/Declan_Rice).'), [
    'Seen this? ',
    {href: 'https://www.bbc.co.uk/sport/football/live/spain-england', label: 'bbc.co.uk/sport/football/live/sp…'},
    ', it says so (',
    {href: 'https://en.wikipedia.org/wiki/Declan_Rice', label: 'en.wikipedia.org/wiki/Declan_Rice'},
    ').',
  ]);
});

test('only plain https addresses open; scripts, plain http and addresses carrying a login stay as words', () => {
  for (const text of ['javascript:alert(1)', 'http://example.com/a', 'https://user:secret@example.com/', 'data:text/html,<b>x</b>', 'https://'])
    assert.deepEqual(postParts(text), [text]);
});

test('links open away from the room and never run as markup', () => {
  const body = new Element('span');
  showPostText(body, 'Look <img src=x onerror=alert(1)> https://example.com/a');
  const [words, link] = body.children;
  assert.equal(words.textContent, 'Look <img src=x onerror=alert(1)> ');
  assert.equal(link.href, 'https://example.com/a');
  assert.equal(link.target, '_blank');
  assert.equal(link.rel, 'noopener noreferrer nofollow');
  assert.equal(link.title, 'https://example.com/a', 'the whole address is there to check before opening');
  showPostText(body, 'Plain words');
  assert.equal(body.textContent, 'Plain words');
});

test('a post is short, and the room left shows once it is nearly full', () => {
  assert.equal(POST_LIMIT, 280);
  assert.equal(postRoomLeft('a'.repeat(200)), '');
  assert.equal(postRoomLeft('a'.repeat(250)), '30 characters left');
  assert.equal(postRoomLeft('a'.repeat(279)), '1 character left');
  assert.equal(postRoomLeft('😀'.repeat(278)), '2 characters left', 'an emoji counts once');
  const input = new Element('input'), counter = new Element('small');
  const refresh = limitPost(input, counter);
  assert.equal(input.maxLength, 560);
  assert.equal(postRoomLeft('😀'.repeat(281)), '1 over the limit');
  assert.equal(counter.hidden, true);
  input.value = 'a'.repeat(270); input.listeners.input();
  assert.equal(counter.textContent, '10 characters left'); assert.equal(counter.hidden, false);
  input.value = ''; refresh();
  assert.equal(counter.hidden, true);
});
