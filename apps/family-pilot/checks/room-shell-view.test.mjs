import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';

const modulePath = fileURLToPath(new URL('../src/room-shell-view.ts', import.meta.url));
const {outputFiles} = await build({entryPoints:[modulePath], bundle:true, format:'esm', write:false});
const {createRoomShellView} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

function element() {
  const classes = new Set();
  return {
    textContent:'',
    hidden:false,
    open:false,
    classList:{
      contains:name => classes.has(name),
      toggle(name, value) {
        if (value) classes.add(name);
        else classes.delete(name);
      }
    },
    append(node) { node.parentElement = this; }
  };
}

function fixture() {
  const elements = new Map();
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  const body = element();
  const doc = {getElementById, body};
  return {view:createRoomShellView(doc), body, get:getElementById, hidden:id => getElementById(id).classList.contains('hidden')};
}

test('room chrome keeps the title, settings, and draft during reconnect and clears room presentation on exit', () => {
  const {view, body, get, hidden} = fixture();
  view.name(' Open football discussion ');
  view.enter('viewer', true);
  view.status('viewer');
  assert.equal(get('unified-room-name').textContent, 'Open football discussion');
  assert.equal(get('room-status').textContent, 'In the room');
  assert.equal(get('unified-invite').parentElement, get('viewer-invite-slot'));
  assert.equal(get('rejoin').textContent, 'Reconnect to room');
  assert.equal(hidden('host-panel'), true);
  assert.equal(body.classList.contains('room-host'), false);

  get('chat-text').value = 'I have more to say';
  get('room-controls').open = true;
  view.status(null);
  assert.equal(get('room-status').textContent, 'Reconnecting…');
  view.enter('viewer', true);
  assert.equal(get('room-controls').open, true);
  assert.equal(get('chat-text').value, 'I have more to say');
  assert.equal(get('unified-room-name').textContent, 'Open football discussion');

  view.home();
  view.status(null);
  assert.equal(get('unified-room-name').textContent, 'Room');
  assert.equal(get('room-status').textContent, 'No room joined');
  assert.equal(get('room-controls').open, false);
  assert.equal(hidden('session-panel'), true);
});

test('hosts have one capture entry point and can stop or recover while settings are closed', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  assert.equal(get('unified-invite').parentElement, get('host-invite-slot'));
  assert.equal(hidden('rejoin'), true);

  view.hostCapture({host:true, active:false, picker:false, unavailable:false});
  assert.equal(get('moments-start').hidden, false);
  assert.equal(hidden('story-capture-bar'), true);
  assert.equal(hidden('capture-ended-bar'), true);

  view.hostCapture({host:true, active:true, picker:true, unavailable:true});
  assert.equal(get('moments-start').hidden, true);
  assert.equal(get('moments-stop-global').textContent, 'Cancel sharing');
  view.hostCapture({host:false, active:true, picker:false, unavailable:true});
  assert.equal(hidden('story-capture-bar'), false, 'a host can stop while the session is reconnecting');
  assert.equal(get('moments-stop-global').textContent, 'Stop sharing');

  view.hostCapture({host:true, active:false, picker:false, unavailable:true, ended:'video'});
  assert.equal(hidden('capture-ended-bar'), false);
  assert.equal(get('moments-start').hidden, true);
  assert.equal(get('capture-reselect').disabled, true, 'recovery waits for prior capture cleanup');
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'video'});
  assert.equal(get('capture-reselect').disabled, false);
  assert.equal(get('room-controls').open, false);
});

test('active manual recordings can finish or cancel with Room settings closed', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  view.manualCapture({recording:false, canFinish:false, rounds:false});
  assert.equal(hidden('manual-capture-actions'), true);
  assert.equal(hidden('stop'), true);

  view.manualCapture({recording:true, canFinish:false, rounds:false});
  assert.equal(hidden('manual-capture-actions'), false);
  assert.equal(hidden('clip-cancel'), false);
  assert.equal(get('clip-finish').disabled, true);
  view.manualCapture({recording:true, canFinish:true, rounds:false});
  assert.equal(get('clip-finish').disabled, false);

  view.manualCapture({recording:false, canFinish:false, rounds:true});
  assert.equal(hidden('rounds-stop'), false);
  assert.equal(hidden('clip-cancel'), true);
  assert.equal(get('room-controls').open, false);
  view.manualCapture({recording:false, canFinish:false, rounds:false});
  assert.equal(hidden('manual-capture-actions'), true);

  view.enter('host', false);
  assert.equal(hidden('stop'), false);
  view.enter('viewer', false);
  assert.equal(hidden('stop'), true);
});

test('the page has one Leave control and one settings entry point for secondary room actions', async () => {
  const html = await readFile('index.html', 'utf8');
  const room = html.slice(html.indexOf('<section id="session-panel"'), html.indexOf('<footer>'));
  assert.equal([...room.matchAll(/>Leave room<\/button>/g)].length, 1);
  assert.match(room, /id="room-controls" class="room-rail"><summary>Room settings<\/summary>/);
  const settings = room.slice(room.indexOf('<details id="room-controls"'));
  for (const id of ['publisher-request','manual-clip-options','clip-storage-delete','diagnostics','rejoin']) {
    assert.doesNotMatch(room.slice(0, room.indexOf('<details id="room-controls"')), new RegExp('id="'+id+'"'));
    assert.match(settings, new RegExp('id="'+id+'"'));
  }
  assert.match(room.slice(0, room.indexOf('<details id="room-controls"')), /id="moments-start"[^>]*>Share screen and sound/);
  assert.match(room, /id="manual-capture-actions" class="actions hidden"[^>]*><button id="rounds-stop"[^>]*>[^<]+<\/button><button id="clip-finish"[^>]*>[^<]+<\/button><button id="clip-cancel"/);
  assert.match(settings, /<details id="manual-clip-options">[^]*?id="clip-record"[^]*?id="rounds-start"/);
  assert.doesNotMatch(html, /Find a live room|Private watch rooms|>Private room</);
});
