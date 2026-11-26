import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const {outputFiles}=await build({entryPoints:['src/room-name.ts'],bundle:true,format:'esm',write:false});
const {checkRoomName,isPlaceholderName,readRoomTitle,roomEmblem}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));

test('a room cannot be made without a name, or with one Same End used to make up',()=>{
 assert.match(checkRoomName('').problem,/Give your room a name/);
 assert.match(checkRoomName('   ').problem,/Give your room a name/);
 for(const made of ['Room · Nov 26, 14:37','My page','live room','Room','…','\u200b'])assert.match(checkRoomName(made).problem,/says what the room is for/,made);
});

test('a name is tidied and kept to 80 characters',()=>{
 assert.deepEqual(checkRoomName('  Spain   v  England '),{name:'Spain v England'});
 assert.equal(checkRoomName('x'.repeat(120)).name.length,80);
});

test('the old date names are recognised so their owners are asked for a real one',()=>{
 assert.equal(isPlaceholderName('Room · Nov 26, 2:37 PM'),true);
 assert.equal(isPlaceholderName(undefined),true);
 assert.equal(isPlaceholderName('Friday film night'),false);
 assert.equal(isPlaceholderName('Roomies watch the derby'),false);
});

test('the card shows what the room is for',()=>{
 const kinds=Object.fromEntries([
  ['Spain v England','match'],['Arsenal vs Spurs','match'],['FA Cup final','match'],
  ['Joshua v Usyk fight night','fight'],['Monaco Grand Prix','race'],
  ['Friday film night','film'],['Will Trent season 3','tv'],['Eurovision party','music'],
  ['Book club catch-up','talk'],['Zelda playthrough','game'],
 ].map(([title,kind])=>[title,roomEmblem(title).kind]));
 for(const [title,kind] of Object.entries(kinds))assert.equal(kind,{
  'Spain v England':'match','Arsenal vs Spurs':'match','FA Cup final':'match','Joshua v Usyk fight night':'fight','Monaco Grand Prix':'race',
  'Friday film night':'film','Will Trent season 3':'tv','Eurovision party':'music','Book club catch-up':'talk','Zelda playthrough':'game'}[title],title);
 assert.deepEqual(roomEmblem('Grandma’s birthday'),{kind:'name',symbol:'G'});
 assert.deepEqual(roomEmblem('  élan'),{kind:'name',symbol:'É'});
});


test('only a meaningful name with a valid revision is applied from room metadata',()=>{
 assert.deepEqual(readRoomTitle({name:'Film night',revision:0}),{name:'Film night',revision:0});
 for(const title of [null,{},'Film night',{name:'Live room',revision:1},{name:'Film night',revision:-1},{name:'Film night',revision:'0'}])
  assert.equal(readRoomTitle(title),undefined);
});
