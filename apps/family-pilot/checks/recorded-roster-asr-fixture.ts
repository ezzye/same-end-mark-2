import {ASR_RUNTIME} from '../asr-assets.mjs';
import type {ProgrammeReference} from '../src/programme-listing';
import {programmeSpeechHints} from '../src/programme-speech-hints';
import {createSharedSpeechWorker, type SpeechResult} from '../src/shared-speech-worker';
import {speechWindowSilent} from '../src/speech-silence';

type Chunk = {startSample:number; endSample:number; sha256:string};
type Passage = {id:string; startMs:number; endMs:number; pcmFile:string; pcmSha256:string; chunks:Chunk[]};
type Manifest = {listing:ProgrammeReference; cases:Passage[]};
type Sent = {id:number; hints?:readonly string[]; digest:Promise<string>; hintTokens?:number};
const digest = async (bytes:ArrayBuffer) => Array.from(
  new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  value => value.toString(16).padStart(2, '0'),
).join('');
const read = async (path:string) => {
  const response = await fetch(path);
  if (!response.ok) throw Error('Private fixture read failed.');
  return response.arrayBuffer();
};

async function run(manifest:Manifest, arms:('baseline'|'hinted')[]) {
  const model = new Uint8Array(await read('/model'));
  const hints = programmeSpeechHints(manifest.listing);
  if (!hints.length) throw Error('The production programme has no speech hints.');
  const original = globalThis.Worker;
  const workers:{sent:Sent[]; terminated:boolean}[] = [];
  globalThis.Worker = class extends original {
    readonly observation = {sent:[] as Sent[], terminated:false};
    constructor(url:string|URL, options?:WorkerOptions) {
      if (new URL(url, location.href).pathname !== ASR_RUNTIME.worker) throw Error('Unexpected local worker.');
      super(url, options);
      workers.push(this.observation);
      this.addEventListener('message', event => {
        const result = event.data;
        if (result?.type !== 'result') return;
        const sent = this.observation.sent.find(job => job.id === result.id);
        if (sent) sent.hintTokens = result.hintTokens;
      });
    }
    override postMessage(message:any, transferOrOptions?:any) {
      if (message.type === 'chunk') {
        this.observation.sent.push({id:message.id, hints:message.hints, digest:digest(message.pcm)});
      }
      super.postMessage(message, transferOrOptions);
    }
    override terminate() {
      this.observation.terminated = true;
      super.terminate();
    }
  };

  try {
    const inputs = await Promise.all(manifest.cases.map(async passage => {
      const bytes = await read('/pcm/' + passage.id);
      if (await digest(bytes) !== passage.pcmSha256) throw Error('PCM identity changed in browser.');
      return {passage, source:new Float32Array(bytes)};
    }));
    const results = [];
    for (const arm of arms) {
      const lease = createSharedSpeechWorker(model).acquire('live');
      try {
        await lease.ready;
        const observation = workers.at(-1)!;
        const cases = [];
        for (const {passage, source} of inputs) {
          const outcomes = [];
          for (const chunk of passage.chunks) {
            const pcm = source.slice(chunk.startSample, chunk.endSample);
            if (await digest(pcm.buffer) !== chunk.sha256) throw Error('Frozen chunk identity changed.');
            if (speechWindowSilent(pcm)) {
              outcomes.push({...chunk, silent:true, segments:[], hintTokens:0});
              continue;
            }
            const start = performance.now();
            const decoded = await new Promise<SpeechResult>((result, error) => {
              lease.submit(pcm, {result, error}, arm === 'hinted' ? hints : undefined);
            });
            const sent = observation.sent.at(-1)!;
            if (await sent.digest !== chunk.sha256) throw Error('Submitted chunk identity changed.');
            if (JSON.stringify(sent.hints ?? []) !== JSON.stringify(arm === 'hinted' ? hints : [])) {
              throw Error('Worker did not get the expected lexical hints.');
            }
            const offset = passage.startMs + chunk.startSample/16;
            const segments = decoded.segments.map(segment => ({
              text:segment.text,
              startMs:Math.round(offset + segment.startMs),
              endMs:Math.round(offset + segment.endMs),
            }));
            outcomes.push({...chunk, silent:false, segments, omittedSegments:decoded.omittedSegments,
              adjustedSegments:decoded.adjustedSegments, hintTokens:sent.hintTokens ?? 0, elapsedMs:performance.now()-start});
          }
          cases.push({id:passage.id, chunks:outcomes});
        }
        results.push({arm, cases});
      } finally {
        lease.release();
      }
    }
    return {hints, results, workers:workers.map(worker => ({terminated:worker.terminated, jobs:worker.sent.length}))};
  } finally {
    globalThis.Worker = original;
  }
}

Object.assign(globalThis, {recordedRosterAsr:{run}});
