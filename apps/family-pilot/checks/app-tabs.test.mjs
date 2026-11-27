import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {build} from 'esbuild';

const modulePath = fileURLToPath(new URL('../src/app-tabs.ts', import.meta.url));
const {outputFiles} = await build({entryPoints:[modulePath], bundle:true, format:'esm', write:false});
const {createAppTabs, tabsCopy} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

function node(name) {
  const attributes = new Map(), listeners = new Map();
  return {
    name, children:[], parentNode:null, nextSibling:null, textContent:'', hidden:false, dataset:{}, open:false, focused:0,
    setAttribute:(key, value) => attributes.set(key, value), removeAttribute:key => attributes.delete(key),
    getAttribute:key => attributes.get(key) ?? null,
    addEventListener(type, listener) { listeners.set(type, [...(listeners.get(type) ?? []), listener]); },
    emit(type, event = {}) { for (const listener of listeners.get(type) ?? []) listener(event); },
    append(child) { child.parentNode?.remove?.(child); this.children.push(child); child.parentNode = this; },
    insertBefore(child) { this.append(child); },
    remove(child) { this.children = this.children.filter(other => other !== child); },
    focus() { this.focused++; },
    showModal() { this.open = true; },
    close() { if (!this.open) return; this.open = false; this.emit('close'); },
  };
}

function fixture({role = null, view = 'board'} = {}) {
  const state = {role, view, home:node('home'), people:node('people'), resumed:0, label:'3 people here'};
  const header = node('header'), nav = node('nav'), status = node('status'), badge = node('badge');
  const buttons = ['home', 'room', 'people'].map(tab => Object.assign(node(tab), {dataset:{tab}, closest:() => null}));
  for (const button of buttons) button.closest = () => button;
  nav.querySelectorAll = () => buttons;
  header.append(nav);
  const inRoomLabel = node('label'), requests = node('requests'), peopleHeading = node('heading');
  const hereSection = node('here'), hereList = node('list'), hereQuiet = node('quiet');
  hereList.replaceChildren = (...items) => { hereList.children = items; };
  globalThis.document = {createElement:() => node('li')};
  const tabs = createAppTabs({
    nav, status, badge, home:state.home, people:state.people, peopleHeading, inRoomLabel, requests,
    view:() => state.view, inRoom:() => !!state.role, hosting:() => state.role === 'host',
    peopleLabel:() => state.label,
    hereSection, hereList, hereQuiet, here:() => state.here ?? null, quietLabel:people => people + ' quiet',
    resumeRoom() { state.resumed++; state.home.close(); },
  });
  const press = tab => nav.emit('click', {target:buttons.find(button => button.dataset.tab === tab)});
  const marked = () => buttons.filter(button => button.getAttribute('aria-current') === 'page').map(button => button.dataset.tab);
  return {state, tabs, press, marked, header, nav, status, badge, inRoomLabel, requests, peopleHeading, hereSection, hereList, hereQuiet, peopleTab:buttons[2]};
}

test('outside a room, Home is the list of rooms and Room is where one is started', () => {
  const page = fixture({view:'board'});
  assert.deepEqual(page.marked(), ['home']);
  page.state.view = 'entry';
  page.tabs.sync();
  assert.deepEqual(page.marked(), ['room']);
  assert.equal(page.inRoomLabel.textContent, tabsCopy.nobody);
  assert.equal(page.requests.hidden, true);
});

test('a viewer moves between Room, Home and People, and the bar stays in front of each dialog', () => {
  const page = fixture({role:'viewer', view:'room'});
  assert.deepEqual(page.marked(), ['room']);
  page.state.home.showModal();
  page.tabs.sync();
  assert.deepEqual(page.marked(), ['home']);
  assert.equal(page.nav.parentNode, page.state.home);
  page.press('people');
  assert.equal(page.state.resumed, 1, 'Home closes back to the room before People opens');
  assert.equal(page.state.people.open, true);
  assert.equal(page.nav.parentNode, page.state.people);
  assert.equal(page.peopleHeading.focused, 1);
  assert.deepEqual(page.marked(), ['people']);
  assert.equal(page.inRoomLabel.textContent, '3 people here');
  assert.equal(page.requests.hidden, true, 'a viewer is not shown the owner\'s requests');
  page.press('room');
  assert.equal(page.state.people.open, false);
  assert.equal(page.nav.parentNode, page.header);
  assert.deepEqual(page.marked(), ['room']);
});

test('People stays shut if Home cannot be left yet', () => {
  const page = fixture({role:'viewer', view:'room'});
  page.state.home.showModal();
  page.tabs.sync();
  page.tabs.select('people');
  assert.equal(page.state.people.open, true);
  const stuck = fixture({role:'viewer', view:'room'});
  stuck.state.home.showModal();
  stuck.state.home.close = () => {};
  stuck.tabs.select('people');
  assert.equal(stuck.state.people.open, false);
  assert.deepEqual(stuck.marked(), ['home']);
});

test('an owner sees requests and their count on People, and is told why Home is closed', () => {
  const page = fixture({role:'host', view:'room'});
  page.tabs.waiting(2);
  assert.equal(page.badge.hidden, false);
  assert.equal(page.badge.textContent, '2');
  assert.equal(page.peopleTab.getAttribute('aria-label'), 'People, '+tabsCopy.waiting(2));
  page.press('people');
  assert.equal(page.requests.hidden, false);
  page.press('home');
  assert.equal(page.state.people.open, false);
  assert.equal(page.status.textContent, tabsCopy.hostHome);
  assert.deepEqual(page.marked(), ['room']);
  page.press('room');
  assert.equal(page.status.textContent, '');
  page.tabs.waiting(0);
  assert.equal(page.badge.hidden, true);
  assert.equal(page.peopleTab.getAttribute('aria-label'), null);
});

test('leaving the room empties People', () => {
  const page = fixture({role:'host', view:'room'});
  page.press('people');
  page.state.role = null;
  page.state.view = 'board';
  page.tabs.sync();
  assert.equal(page.requests.hidden, true);
  assert.equal(page.inRoomLabel.textContent, tabsCopy.nobody);
});

test('People lists who is here by the name they post under, and counts the rest', () => {
  const page = fixture({role:'viewer', view:'room'});
  page.state.here = {named:['Ada', 'Kit9 · room owner'], quiet:2};
  page.tabs.sync();
  assert.equal(page.hereList.children.length, 0, 'nothing is drawn while People is closed');
  page.press('people');
  assert.equal(page.hereSection.hidden, false);
  assert.deepEqual(page.hereList.children.map(item => item.textContent), ['Ada', 'Kit9 · room owner']);
  assert.equal(page.hereQuiet.textContent, '2 quiet');
  page.state.here = {named:[], quiet:0};
  page.tabs.sync();
  assert.equal(page.hereSection.hidden, true);
  assert.equal(page.hereQuiet.textContent, '');
});
