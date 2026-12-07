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

test('a host is offered what the browser can share, and a shared camera is worded as a camera (ADR-134)', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  view.hostCapture({host:true, active:false, picker:false, unavailable:false});
  assert.equal(get('moments-camera').hidden, true, 'no camera offer unless the page says the browser can');

  const phone = {tab:false, camera:true, current:'camera'};
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:phone});
  assert.equal(get('moments-start').hidden, true, 'a phone is not offered a tab it cannot share');
  assert.equal(get('moments-camera').hidden, false);
  assert.equal(get('moments-camera').disabled, false);
  assert.equal(hidden('camera-choice-row'), false);

  view.hostCapture({host:true, active:true, picker:true, unavailable:true, source:phone});
  assert.equal(get('capture-bar-label').textContent, 'Allow the camera to share');
  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:phone});
  assert.equal(get('capture-bar-label').textContent, 'Sharing your camera');
  assert.equal(get('moments-camera').hidden, true);
  assert.equal(hidden('camera-choice-row'), true);

  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'video', source:phone});
  assert.equal(get('capture-ended-message').textContent, 'Camera sharing ended. Your room is still open.');
  assert.equal(get('capture-reselect').textContent, 'Share the camera again');

  const laptop = {tab:true, camera:true, current:'display'};
  view.hostCapture({host:true, active:false, picker:false, unavailable:true, source:laptop});
  assert.equal(get('moments-start').hidden, false);
  assert.equal(get('moments-camera').hidden, false);
  assert.equal(get('moments-camera').disabled, true, 'both wait for earlier capture cleanup');
  view.hostCapture({host:true, active:true, picker:false, unavailable:false, source:laptop});
  assert.equal(get('capture-bar-label').textContent, 'Sharing your screen');
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'video', source:laptop});
  assert.equal(get('capture-ended-message').textContent, 'Browser sharing ended. Your room is still open.');
  assert.equal(get('capture-reselect').textContent, 'Choose tab again');
});

test('a host who can play a video file is offered it, and the bar and notices are worded for a file (ADR-134)', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:{tab:true, camera:true, current:'display'}});
  assert.equal(get('moments-file').hidden, true, 'no file offer unless the page says the browser can');

  const phone = {tab:false, camera:true, file:true, current:'file'};
  view.hostCapture({host:true, active:false, picker:false, unavailable:true, source:phone});
  assert.equal(get('moments-file').hidden, false);
  assert.equal(get('moments-file').disabled, true, 'waits for earlier capture cleanup');
  assert.equal(get('moments-camera').hidden, false);
  assert.equal(get('moments-start').hidden, true);

  view.hostCapture({host:true, active:true, picker:true, unavailable:true, source:phone});
  assert.equal(get('capture-bar-label').textContent, 'Choose a video file');
  assert.equal(get('moments-file').hidden, true);
  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:phone});
  assert.equal(get('capture-bar-label').textContent, 'Playing your video to the room');
  assert.equal(hidden('story-capture-bar'), false);

  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'video', source:phone});
  assert.equal(get('capture-ended-message').textContent, 'The video finished. Your room is still open.');
  assert.equal(get('moments-camera').hidden, false, 'the host may switch to a camera after the file ends');
  assert.equal(get('capture-reselect').textContent, 'Choose a video file');
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'error', source:phone});
  assert.equal(get('capture-ended-message').textContent, 'Recording stopped. Your room is still open.');
});

test('cast hosts keep the separate Stop cast control', () => {
  const {view, hidden} = fixture();
  view.enter('host', true);
  assert.equal(hidden('stop'), true);
  view.enter('host', false);
  assert.equal(hidden('stop'), false);
  view.enter('viewer', false);
  assert.equal(hidden('stop'), true);
});

test('a legacy viewer can see the play control as the invitation screen returns focus', () => {
  const {view,get,hidden}=fixture();
  view.enter('viewer',false);
  assert.equal(get('room-controls').open,true,'legacy player disclosure opens on entry');
  assert.equal(hidden('viewer-panel'),false);
  assert.equal(hidden('viewer-media'),false);
  view.home();assert.equal(get('room-controls').open,false);
  view.enter('viewer',true);assert.equal(get('room-controls').open,false,'normal story entry leaves settings closed');
});

test('the page has one Leave control and one settings entry point for secondary room actions', async () => {
  const html = await readFile('index.html', 'utf8');
  const room = html.slice(html.indexOf('<section id="session-panel"'), html.indexOf('<footer>'));
  assert.equal([...room.matchAll(/>Leave room<\/button>/g)].length, 1);
  assert.match(room, /id="room-controls" class="room-rail"><summary>Room settings<\/summary>/);
  const settings = room.slice(room.indexOf('<details id="room-controls"'));
  for (const id of ['clip-storage-delete','diagnostics','rejoin']) {
    assert.doesNotMatch(room.slice(0, room.indexOf('<details id="room-controls"')), new RegExp('id="'+id+'"'));
    assert.match(settings, new RegExp('id="'+id+'"'));
  }
  assert.match(room.slice(0, room.indexOf('<details id="room-controls"')), /id="moments-start"[^>]*>Share screen and sound/);
  assert.doesNotMatch(room, /id="(?:publisher-request|publisher-panel|publisher-start|publisher-stop|unified-add-tab|manual-clip-options|manual-capture-actions|rounds-start|rounds-stop|clip-record|clip-finish|clip-cancel)"/);
  assert.doesNotMatch(html, /Find a live room|Private watch rooms|>Private room</);
});

test('room presence renders a singular membership count, zero links, and an unavailable snapshot', () => {
  const {view,get} = fixture();
  view.presence(1,0);
  assert.equal(get('room-people').textContent,'1 person in the room');
  assert.equal(get('room-peer-connections').textContent,'0 peer connections from this device');
  view.presence(null,2);
  assert.equal(get('room-people').textContent,'Room count unavailable');
  assert.equal(get('room-peer-connections').textContent,'2 peer connections from this device');
});
