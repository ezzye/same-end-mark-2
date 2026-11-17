import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const b=await build({entryPoints:['src/ad-break.ts'],bundle:true,format:'esm',platform:'node',write:false});const {adCueScore,createAdBreak}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'));

test('commentary scores nothing; advertising phrases score',()=>{
 for(const line of ['And it is a goal for the home side, a header at the far post.','He goes down in the area and the referee points to the spot.','A big right hand and he is down, the referee starts the count.','Welcome back to the second half, the visitors get us under way.','That is the best chance of the half and the keeper saves it.','The partnership between the two centre halves has been excellent tonight.'])assert.equal(adCueScore(line),0,line);
 assert(adCueScore('Terms and conditions apply. Eighteen plus only, be gamble aware.')>=3);
 assert(adCueScore('Switch today and get superfast broadband from just 25 pounds a month.')>=3);
 assert(adCueScore('Search Harlow Motors online. Representative APR 9.9 percent, subject to status.')>=3);
 assert.equal(adCueScore('Tonight in association with Halden Tyres.'),2,'a sponsor read alone is a sign, not a break');
 assert.equal(adCueScore(''),0);assert.equal(adCueScore(undefined),0);assert.equal(adCueScore('x'.repeat(3000)),0);
});
test('a break starts on accumulated cues, and ends after quiet',()=>{
 const ads=createAdBreak();let t=0;
 assert.equal(ads.observe('Shot comes in, saved by the keeper.',t),false);
 assert.equal(ads.observe('Tonight in association with Halden Tyres.',t+=5000),false,'one sponsor read does not start a break');
 assert.equal(ads.observe('The second half is under way.',t+=20000),false);
 assert.equal(ads.observe('New from Marlow: the sofa sale now on, half price, free delivery.',t+=50000),true);
 assert.equal(ads.active(t+30000),true);assert.equal(ads.observe('Order now at marlow dot com.',t+=30000),true,'a further cue extends the break');
 assert.equal(ads.observe('And we are back under way here.',t+=30000),true,'still inside the hold');
 assert.equal(ads.active(t+16000),false,'45 seconds after the last cue the break is over');
 assert.deepEqual(ads.stats(),{active:false,breaks:1});
 const spaced=createAdBreak();spaced.observe('Sponsored by Halden.',0);assert.equal(spaced.observe('Proud sponsors of the league.',90000),false,'old cues fall out of the window');
 ads.reset();assert.equal(ads.active(t),false);assert.equal(ads.observe('x',NaN),false);
});
test('source-time ad intervals survive quiet and delayed transcripts, and reset with the source',()=>{
 const ads=createAdBreak();
 ads.observe('Sponsored by Halden.',10000,{startMs:8000,endMs:9000,nowMs:10000});
 ads.observe('Order now, free delivery.',12000,{startMs:10000,endMs:11000,nowMs:12000});
 assert(ads.overlaps(8000,9000));assert(ads.overlaps(50000,55000));assert(!ads.overlaps(56000,57000));
 assert.equal(ads.active(60000),false);assert(ads.overlaps(10000,12000));
 ads.observe('Terms and conditions apply.',120000,{startMs:60000,endMs:61000,nowMs:120000});
 assert.equal(ads.active(120000),false,'late ad text does not restart a stale break');assert(ads.overlaps(60000,61000));
 ads.reset();assert(!ads.overlaps(8000,9000));
});
