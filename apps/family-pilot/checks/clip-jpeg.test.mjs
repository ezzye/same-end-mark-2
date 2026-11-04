import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const bundle=await build({entryPoints:['src/clip-jpeg.ts'],bundle:true,format:'esm',write:false});
const {validateClipJpeg}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
// Synthetic marker envelope only: these tests do not establish JPEG pixel decodability.
export function jpeg(w=32,h=18){
 const segment=(m,data)=>[255,m,(data.length+2)>>8,(data.length+2)&255,...data];
 const table=[0,1,...Array(15).fill(0),0];
 return Uint8Array.from([255,216,...segment(0xdb,[0,...Array(64).fill(1)]),...segment(0xc4,[...table,...[16,...table.slice(1)]]),...segment(0xc0,[8,h>>8,h&255,w>>8,w&255,1,1,17,0]),...segment(0xda,[1,1,0,0,63,0]),5,255,0,4,255,217]);
}
test('accepts a bounded baseline envelope and expected dimensions',()=>{assert.deepEqual(validateClipJpeg(jpeg(),{width:32,height:18}),{width:32,height:18});assert.throws(()=>validateClipJpeg(jpeg(),{width:31,height:18}))});
test('rejects malformed or dangerous envelopes before image decode',()=>{
 const ok=jpeg(), cases=[Uint8Array.of(71,73,70),ok.slice(0,-1),Uint8Array.from([...ok,0]),Uint8Array.from([...ok,...ok]),jpeg(641,1),jpeg(1,361),new Uint8Array(49153)];
 const badLength=ok.slice();badLength[4]=255;badLength[5]=255;cases.push(badLength);
 const progressive=ok.slice();progressive[progressive.indexOf(0xc0)]=0xc2;cases.push(progressive);
 const noTables=Uint8Array.from([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,218,0,8,1,1,0,0,63,0,1,255,217]);cases.push(noTables);
 for(const bytes of cases)assert.throws(()=>validateClipJpeg(bytes));
});
