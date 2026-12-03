import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import Module from 'node:module';

const built=await build({stdin:{contents:"export {ringNeighbours} from './src/stream-links'",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module(process.cwd()+'/stream-links-test.cjs');mod.filename=mod.id;mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(built.outputFiles[0].text,mod.filename);
const {ringNeighbours}=mod.exports;

test('ring neighbours agree with each other, stay within the limit and keep the sharer',()=>{
  const ids=['host','a','b','c','d','e','f','g','h','i'],isHost=id=>id==='host';
  const of=(selfId,limit=4)=>ringNeighbours({selfId,peers:ids.filter(id=>id!==selfId),limit,isHost,keepHost:selfId!=='host'});
  for(const id of ids){
    assert.equal(of(id).length,4);
    assert(!of(id).includes(id));
    if(id!=='host')assert(of(id).includes('host'),id+' keeps the sharer');
  }
  // Without the sharer's place being forced, neighbours are mutual.
  const plain=selfId=>ringNeighbours({selfId,peers:ids.filter(id=>id!==selfId),limit:4,isHost,keepHost:false});
  for(const id of ids)for(const other of plain(id))assert(plain(other).includes(id),`${id} and ${other}`);
  assert.deepEqual(ringNeighbours({selfId:'a',peers:['b'],limit:6,isHost,keepHost:true}),['b']);
  assert.deepEqual(ringNeighbours({selfId:'a',peers:[],limit:6,isHost,keepHost:true}),[]);
});
