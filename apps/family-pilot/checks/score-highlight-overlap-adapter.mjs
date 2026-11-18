import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {readApplicationNotices} from '../dependency-notices.mjs';

// Build only in memory. The operator serves this to the loopback host alone.
// Hold publication readiness while feeding both inputs so that the native
// recorder can prepare both jobs and the real controller chooses the winner.
export async function buildScoreOverlapHost() {
  const app = resolve('src/app.ts');
  const notices = await readApplicationNotices();
  const result = await build({
    entryPoints: [app], bundle: true, platform: 'browser', format: 'iife',
    write: false, target: ['chrome120', 'safari17'], banner: {js: notices.join('\n')},
    plugins: [{
      name: 'private-score-overlap-host',
      setup(plugin) {
        plugin.onLoad({filter: /[/\\]app\.ts$/}, async ({path}) => {
          if (path !== app) return;
          let source = await readFile(path, 'utf8');
          const replace = (anchor, replacement) => {
            assert.equal(source.split(anchor).length, 2, 'Private adapter could not locate its application boundary');
            source = source.replace(anchor, replacement);
          };
          replace('current:storyOwnerCurrent,ready:matchCurrent,sourceChanged:',
            'current:storyOwnerCurrent,ready:()=>matchCurrent()&&!holdScoreOverlapPublication,sourceChanged:');
          replace('if(card){\n  if(provenance?.commit(card))renderTimeline();',
            `if(card){
  if(scoreOverlapStarted)scoreOverlapCommits.push({id:card.clipId,hint:context?.hint,
   signedEvent:!!context?.event,sourceStartMs:context?.sourceStartMs,sourceEndMs:context?.sourceEndMs});
  if(provenance?.commit(card))renderTimeline();`);
          source += `
let holdScoreOverlapPublication=false,scoreOverlapStarted=false;
const scoreOverlapCommits=[];
const scoreOverlapHost={
  retainedThrough:()=>moments.inspect().latestMs,
  offer(frames,changeMonoMs){
    if(scoreOverlapStarted||!scoreCueEnabled()||!transcriptSource||!activeRecordingId)
      throw Error('Controlled overlap inputs require one active football recording');
    const recording=recordingClocks.get(activeRecordingId);
    const startedAt=transcriptSource.startedAt;
    if(!recording||recording.sourceMonoMs!==startedAt||frames.length!==4||
      frames[0].changed||frames[1].changed||!frames[2].changed||!frames[3].changed||
      !(frames[1].monoMs<changeMonoMs&&changeMonoMs<=frames[2].monoMs))
      throw Error('Controlled frames did not bracket the change in this recording');
    scoreOverlapStarted=true;holdScoreOverlapPublication=true;
    const current=()=>scoreCueEnabled()&&activeRecordingId===recording.recordingId;
    const [lastOld,firstChanged,confirmed]=frames.slice(1).map(frame=>frame.monoMs);
    const score={home:'HAL',away:'MAR',fromHome:0,fromAway:0,toHome:1,toAway:0};
    const speech={id:'controlled-goal-speech',startMs:Math.floor(changeMonoMs-startedAt-700),
      endMs:Math.ceil(changeMonoMs-startedAt+400),text:'Goal for Halifax!'};
    try{
      const scoreOffered=moments.observeScoreChange(lastOld,firstChanged,confirmed,current,score);
      moments.observeTranscript(speech);
      return {scoreOffered,pending: moments.inspect().pending,speech:{startMs:speech.startMs,endMs:speech.endMs},score,
        changeInRecording:{earliestMs:changeMonoMs-recording.originLatestMonoMs,latestMs:changeMonoMs-recording.originEarliestMonoMs}};
    }finally{
      holdScoreOverlapPublication=false;
      moments.wake();
    }
  },
  commits:()=>scoreOverlapCommits.slice(),
};
Object.defineProperty(window,'__scoreOverlapHost',{value:scoreOverlapHost});
`;
          return {contents: source, loader: 'ts', resolveDir: resolve('src')};
        });
      },
    }],
  });
  return Buffer.from(result.outputFiles[0].contents);
}
