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

test('one menu and one button share what the browser can, worded for the source (ADR-134, ADR-135)', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  const phone = {tab:false, camera:true, file:true, current:'camera', selected:'camera', flip:true};
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:phone});
  assert.equal(get('moments-start').hidden, false);
  assert.equal(get('moments-start').disabled, false);
  assert.equal(get('moments-start').textContent, 'Share', 'beside a menu the button needs only its verb');
  assert.equal(get('camera-choice').hidden, false, 'the camera menu shows while Camera is picked');
  assert.equal(get('source-controls').parentElement, get('source-controls-home'));
  assert.equal(get('capture-change').hidden, true);
  assert.equal(get('camera-flip').hidden, true);

  view.hostCapture({host:true, active:false, picker:false, unavailable:true, source:{...phone, selected:'file'}});
  assert.equal(get('camera-choice').hidden, true, 'no camera menu while a file is picked');
  assert.equal(get('moments-start').disabled, true, 'waits for earlier capture cleanup');

  const only = {tab:false, camera:true, file:false, current:'camera', selected:'camera'};
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:only});
  assert.equal(get('moments-start').textContent, 'Share a camera', 'with one source and no menu the button names it');
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:{tab:false, camera:false, file:false, current:'display'}});
  assert.equal(get('moments-start').hidden, true, 'nothing to share, nothing offered');

  view.hostCapture({host:true, active:true, picker:true, unavailable:true, source:phone});
  assert.equal(get('capture-bar-label').textContent, 'Allow the camera to share');
  assert.equal(get('moments-start').hidden, true, 'nothing to switch while the picker is open');
  assert.equal(get('capture-change').hidden, true);

  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'video', source:phone});
  assert.equal(get('capture-ended-message').textContent, 'Camera sharing ended. Your room is still open.');
  assert.equal(get('capture-reselect').textContent, 'Share the camera again');
  assert.equal(get('moments-start').hidden, false, 'another source can be chosen after one ends');
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'video', source:{...phone, current:'file'}});
  assert.equal(get('capture-ended-message').textContent, 'The video finished. Your room is still open.');
  assert.equal(get('capture-reselect').textContent, 'Choose a video file');
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, ended:'video', source:{tab:true, camera:true, current:'display'}});
  assert.equal(get('capture-ended-message').textContent, 'Browser sharing ended. Your room is still open.');
  assert.equal(get('capture-reselect').textContent, 'Choose tab again');
});

test('while sharing, the source can be changed from the sharing bar without leaving the room (ADR-135)', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  const camera = {tab:false, camera:true, file:true, current:'camera', selected:'camera', flip:true};
  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:camera});
  assert.equal(get('capture-bar-label').textContent, 'Sharing your camera');
  assert.equal(get('camera-flip').hidden, false);
  assert.equal(get('capture-change').hidden, false);
  assert.equal(get('source-controls').parentElement, get('capture-change-slot'), 'the same controls move into the bar');
  assert.equal(hidden('capture-change-slot'), true, 'closed until Change is pressed');
  assert.equal(get('moments-start').disabled, false, 'a switch does not wait for capture cleanup');
  assert.equal(get('moments-start').textContent, 'Switch camera');

  view.toggleChange();
  assert.equal(hidden('capture-change-slot'), false);
  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:{...camera, selected:'file'}});
  assert.equal(hidden('capture-change-slot'), false, 'stays open across redraws');
  assert.equal(get('moments-start').textContent, 'Switch');
  assert.equal(get('camera-choice').hidden, true);

  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:{...camera, selected:'file', switching:true}});
  assert.equal(get('moments-start').textContent, 'Switching…');
  for (const id of ['moments-start', 'capture-change', 'camera-flip', 'source-choice']) assert.equal(get(id).disabled, true, id);

  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:{...camera, current:'file', selected:'file', flip:true}});
  assert.equal(get('capture-bar-label').textContent, 'Playing your video to the room');
  assert.equal(get('camera-flip').hidden, true, 'no flip unless a camera is shared');
  assert.equal(get('moments-start').textContent, 'Play another');
  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:{...camera, flip:false}});
  assert.equal(get('camera-flip').hidden, true, 'no flip with one camera');

  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:camera});
  assert.equal(get('source-controls').parentElement, get('source-controls-home'), 'back beside the room once sharing stops');
  assert.equal(hidden('capture-change-slot'), true);
  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:camera});
  assert.equal(hidden('capture-change-slot'), true, 'Change starts closed for the next share');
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

test('with the desk, tiles in the bar take the place of Change and the menu while something is shared (ADR-136)', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  const camera = {tab:true, camera:true, file:true, current:'camera', selected:'camera', flip:true};
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:camera, desk:true});
  assert.equal(hidden('host-desk'), true, 'no desk until something is shared');
  assert.equal(get('source-controls').hidden, false, 'the menu and its button start a share as before');
  assert.equal(get('moments-start').hidden, false);

  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:camera, desk:true});
  assert.equal(hidden('host-desk'), false);
  assert.equal(get('capture-change').hidden, true, 'no Change: every source is already a tile');
  assert.equal(hidden('capture-change-slot'), true);
  assert.equal(get('source-controls').hidden, true);
  assert.equal(get('source-controls').parentElement, get('source-controls-home'), 'the menu stays where it starts a share');
  assert.equal(get('camera-flip').hidden, false, 'a phone keeps its one-press flip');
  view.toggleChange();
  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:camera, desk:true});
  assert.equal(hidden('capture-change-slot'), true, 'the slot never opens beside the desk');

  view.hostCapture({host:true, active:true, picker:true, unavailable:true, source:camera, desk:true});
  assert.equal(hidden('host-desk'), true, 'not while the browser is asking what to share');

  // Between the old share stopping and the new one starting, the desk stays so the row does not jump.
  view.hostCapture({host:true, active:false, picker:false, unavailable:true, source:{...camera, switching:true}, desk:true});
  assert.equal(hidden('host-desk'), false);
  assert.equal(hidden('story-capture-bar'), false);
  assert.equal(get('source-controls').hidden, true);

  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:camera, desk:true});
  assert.equal(hidden('host-desk'), true);
  assert.equal(get('source-controls').hidden, false, 'back to the menu once sharing stops');
});

test('a guest waiting on the desk shows the bar even when the host shares nothing, and it is not red (ADR-137)', () => {
  const {view, get, hidden} = fixture();
  view.enter('host', true);
  const laptop = {tab:true, camera:true, file:true, current:'display', selected:'display'};
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:laptop, desk:true, guests:0});
  assert.equal(hidden('story-capture-bar'), true);

  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:laptop, desk:true, guests:1});
  assert.equal(hidden('story-capture-bar'), false);
  assert.equal(get('capture-bar-label').textContent, 'Nothing on air');
  assert.equal(get('story-capture-bar').classList.contains('desk-waiting'), true);
  assert.equal(hidden('host-desk'), false);
  assert.equal(get('moments-stop-global').hidden, true, 'nothing to stop');
  assert.equal(get('source-controls').hidden, false, 'the host can still start a share of their own');
  assert.equal(get('moments-start').hidden, false);

  view.hostCapture({host:true, active:true, picker:false, unavailable:true, source:{...laptop, current:'guest'}, desk:true, guests:1});
  assert.equal(get('capture-bar-label').textContent, 'A guest is on air');
  assert.equal(get('story-capture-bar').classList.contains('desk-waiting'), false);
  assert.equal(get('moments-stop-global').hidden, false);
  assert.equal(get('camera-flip').hidden, true, 'the host cannot flip a guest’s camera');

  // A viewer never sees the bar, whatever the count says, and without the desk the count changes nothing.
  view.hostCapture({host:false, active:false, picker:false, unavailable:false, source:laptop, desk:true, guests:2});
  assert.equal(hidden('story-capture-bar'), true);
  view.hostCapture({host:true, active:false, picker:false, unavailable:false, source:laptop, guests:2});
  assert.equal(hidden('story-capture-bar'), true);
});
