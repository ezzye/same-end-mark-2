import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertPreserved} from './available-during-repair-case.mjs';
test('repair preserves advancing audible source, selected post, draft and play count',()=>{const x={post:'p',paused:false,muted:false,time:3,draft:'unsent',calls:2,src:'blob:one',maxAudible:1,audible:1},y={...x,time:3.5};assertPreserved(x,y,'p','unsent');for(const [field,value] of Object.entries({post:'other',paused:true,muted:true,time:3,draft:'',calls:3,src:'blob:other',maxAudible:2,audible:2}))assert.throws(()=>assertPreserved(x,{...y,[field]:value},'p','unsent'))});
