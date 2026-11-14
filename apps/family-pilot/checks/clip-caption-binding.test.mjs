import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({entryPoints:['src/clip-caption-binding.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {boundClipCaption,cardCaptionKey,captionBindingKey}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'));
test('same clip ID from different sources retains each authenticated caption under its full binding',()=>{
 const card={clipId:'same',roomId:'room',sourceKey:'one',manifest:{sha256:'hash'},durationMs:2000};
 const a={clipId:'same',roomId:'room',sourceKey:'one',manifestSha256:'hash',durationMs:2000,signature:'signed',text:'First',evidence:[{}]};
 const b={...a,sourceKey:'two',text:'Second'},other={...card,sourceKey:'two'};
 const entries=new Map([a,b].map(e=>[captionBindingKey(e),e]));
 assert.equal(boundClipCaption(card,entries.get(cardCaptionKey(card))),a);assert.equal(boundClipCaption(other,entries.get(cardCaptionKey(other))),b);
 assert.equal(boundClipCaption(card,b),undefined);assert.equal(boundClipCaption({...card,manifest:{sha256:'changed'}},a),undefined);
});
