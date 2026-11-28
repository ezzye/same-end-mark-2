import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';

const bundled = await build({entryPoints:['src/home-people.ts'], bundle:true, format:'esm', write:false, platform:'neutral'});
const {roomState, roomOrder, roomStateCopy, homePeople, homePeopleCopy, createHomePeople} =
  await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));

test('a room is Live now, Earlier or Away', () => {
  assert.equal(roomState({}), 'live');
  assert.equal(roomState({held:true}), 'earlier');
  assert.equal(roomState({availability:'waiting-for-share'}), 'live', 'the owner is present but has not started sharing');
  assert.equal(roomState({availability:'host-away'}), 'away');
  assert.equal(roomState({availability:'host-away', held:true}), 'away');
  assert.equal(roomState({held:'yes'}), 'live', 'only the coordinator\'s own true marks a held room');
  assert.deepEqual(roomStateCopy, {live:'Live now', earlier:'Earlier', away:'Away'});
});

test('rooms from people you follow come first, then by state', () => {
  const rooms = [
    {id:'stranger live', followed:false}, {id:'friend away', followed:true, availability:'host-away'},
    {id:'stranger earlier', followed:false, held:true}, {id:'friend live', followed:true}, {id:'friend earlier', followed:true, held:true},
  ];
  assert.deepEqual(rooms.sort((a,b) => roomOrder(a,a.followed)-roomOrder(b,b.followed)).map(room => room.id),
    ['friend live', 'friend earlier', 'friend away', 'stranger live', 'stranger earlier']);
});

test('the people row lists everyone you follow, those with a room first', () => {
  const key = letter => letter.repeat(42)+'A';
  const following = [{key:key('c'), nickname:'Cy'}, {key:key('a'), nickname:'Ada'}, {key:key('b'), nickname:'Bo'}];
  const people = homePeople(following, [
    {roomId:'r1', owner:key('b'), state:'away'}, {roomId:'r2', owner:key('b'), state:'live'},
    {roomId:'r3', owner:key('c'), state:'earlier'}, {roomId:'r4', owner:undefined, state:'live'}, {roomId:'r5', owner:key('z'), state:'live'},
  ]);
  assert.deepEqual(people, [
    {key:key('b'), nickname:'Bo', state:'live', roomId:'r2'},
    {key:key('c'), nickname:'Cy', state:'earlier', roomId:'r3'},
    {key:key('a'), nickname:'Ada'},
  ]);
  assert.deepEqual(homePeople([], [{roomId:'r', owner:key('a'), state:'live'}]), []);
});

test('each person is a button that says in words whether they have a room', () => {
  const made = [];
  globalThis.document = {createElement(tag) {
    const node = {tag, dataset:{}, attributes:{}, children:[], setAttribute(name,value){this.attributes[name]=value;}, append(...nodes){this.children.push(...nodes);}};
    made.push(node);
    return node;
  }};
  const row = {hidden:true, children:[], replaceChildren(...nodes){this.children=nodes;}};
  const picked = [];
  const draw = createHomePeople(row, person => picked.push(person.nickname));
  draw([]);
  assert.equal(row.hidden, true);
  draw([{key:'k1', nickname:'Bo', state:'live', roomId:'r2'}, {key:'k2', nickname:'', }]);
  assert.equal(row.hidden, false);
  const [bo, unnamed] = row.children;
  assert.equal(bo.tag, 'button');
  assert.equal(bo.attributes['data-state'], 'live');
  assert.equal(bo.attributes['aria-label'], 'Bo: Live now');
  assert.equal(bo.children[0].textContent, 'B');
  assert.equal(bo.children[0].attributes['aria-hidden'], 'true');
  assert.equal(unnamed.attributes['data-state'], undefined);
  assert.equal(unnamed.attributes['aria-label'], homePeopleCopy.about('Someone'));
  bo.onclick();
  assert.deepEqual(picked, ['Bo']);
  const count = made.length;
  draw([{key:'k1', nickname:'Bo', state:'live', roomId:'r2'}, {key:'k2', nickname:''}]);
  assert.equal(made.length, count, 'an unchanged row is left alone, so focus stays put');
  delete globalThis.document;
});
