import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const built=await build({entryPoints:['src/public-narrative.ts'],bundle:true,format:'esm',platform:'node',write:false});
const {readableNarrative,commentaryPublishable}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
test('complete paragraphs and an immediate goal call can appear',()=>{
 for(const text of ['The home side wins the ball. A cross reaches the far post.','Goal!','GOAL!','The referee awards a free kick. The players prepare for the restart.','When the ball came back, the defender cleared it. The players moved forward.','The ball reaches St. James. The crowd begins to cheer.'])assert.equal(readableNarrative(text),true,text);
});
test('sparse, unfinished and recognition-damaged copy stays in source',()=>{
 for(const text of ['A cross from the right.','The home side wins the ball. And the','The ball. A shot.','The ball from the right. A cross into the box.','When the ball came back. The players moved forward.','The home side wins the ball. And the cross.','The home side wins the ball. The the the shot is blocked.','[NOISE] The side wins the ball. A shot is blocked.','No goal!','Goal! The ball.','The side wins the ball. A shot is blocked.\n\nAnother attack follows.'])assert.equal(readableNarrative(text),false,text);
});

test('a one-sentence correction can be published but a bare goal call still needs an unequivocal source',()=>{
 const correction={kind:'correction',edited:false,withdrawn:false,text:'It was Rice, not Kane.',evidence:[]};
 assert.equal(commentaryPublishable(correction,'current'),true);
 assert.equal(commentaryPublishable(correction,'stale'),false);
 assert.equal(commentaryPublishable({...correction,withdrawn:true},'current'),false);
 const claim={...correction,text:'Goal!'};
 assert.equal(commentaryPublishable(claim,'current'),false);
 const proof=text=>[{quote:'Goal!',transcript:{text}}];
 assert.equal(commentaryPublishable({...claim,evidence:proof('Goal! The decision is under review.')},'current'),false);
 assert.equal(commentaryPublishable({...claim,evidence:proof('Goal!')},'current'),true);
});
