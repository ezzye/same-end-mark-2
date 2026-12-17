import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const built=await build({stdin:{contents:"export {createClipContextMoments} from './src/clip-context-moments';export {matchClipLabel} from './src/clip-presentation';export {remuxClipWindow} from './src/clip-window-source';export {planBaselineWindow} from './src/clip-window-plan';export {extractClipAudioAsset,inspectClipAudioAsset} from './src/clip-audio-asset-source';export {sourceWindowContains} from './src/clip-window-coverage';",resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'esm',write:false});
const {createClipContextMoments,matchClipLabel,remuxClipWindow,planBaselineWindow,extractClipAudioAsset,inspectClipAudioAsset,sourceWindowContains}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].contents).toString('base64'));
function fixture(sampleRate=48000,durationSeconds=8){const dir=mkdtempSync(join(tmpdir(),'clip-window-'));try{const path=join(dir,'in.mp4');execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=160x90:rate=10','-f','lavfi','-i',`sine=frequency=440:sample_rate=${sampleRate}`,'-t',String(durationSeconds),'-c:v','libx264','-pix_fmt','yuv420p','-g','20','-bf','0','-c:a','aac','-movflags','empty_moov+default_base_moof+frag_keyframe','-y',path]);const bytes=readFileSync(path),boxes=[];for(let p=0;p<bytes.length;){const size=bytes.readUInt32BE(p),type=bytes.toString('ascii',p+4,p+8);assert(size>=8);boxes.push({type,bytes:bytes.subarray(p,p+size)});p+=size}const init=Buffer.concat(boxes.filter(x=>x.type==='ftyp'||x.type==='moov').map(x=>x.bytes));const fragments=[];for(let i=0;i<boxes.length;i++)if(boxes[i].type==='moof'){assert.equal(boxes[i+1].type,'mdat');fragments.push(Buffer.concat([boxes[i].bytes,boxes[i+1].bytes]))}assert(fragments.length>=3);const base={track:'muxed',mime:'video/mp4; codecs="avc1.64000a, mp4a.40.2"',codecConfigId:'same'};return [{...base,kind:'init',sequence:0,mediaStartMs:0,durationMs:0,bytes:new Uint8Array(init)},...fragments.map((b,i)=>({...base,kind:'media',sequence:i+1,mediaStartMs:i*2000,durationMs:2000,bytes:new Uint8Array(b)}))]}finally{rmSync(dir,{recursive:true,force:true})}}
test('copies real continuous audio and video fragments from a nonzero source origin',async()=>{const f=fixture(),result=await remuxClipWindow([f[0],...f.slice(2,4)],new AbortController().signal);assert(result.sourceStartMs>1000);assert(result.durationMs>3000);assert.equal(result.objects[0].kind,'init');assert(result.objects.length>=2);assert.equal(result.objects[1].sequence,1)});
test('actual remux packet bounds qualify an interior cue without inventing missing edge coverage',async()=>{
 const f=fixture(),result=await remuxClipWindow([f[0],...f.slice(2,4)],new AbortController().signal),actual={startMs:result.sourceStartMs,endMs:result.sourceEndMs};
 assert(sourceWindowContains(actual,{startMs:3000,endMs:5000}));
 assert(sourceWindowContains(actual,{startMs:actual.startMs-5,endMs:actual.endMs+5}));
 assert.equal(sourceWindowContains(actual,{startMs:actual.startMs-6,endMs:actual.endMs}),false);
 assert.equal(sourceWindowContains(actual,{startMs:actual.startMs,endMs:actual.endMs+6}),false);
});
test('rejects nonconsecutive inputs and cancellation',async()=>{const f=fixture();await assert.rejects(remuxClipWindow([f[0],f[1],f[3]],new AbortController().signal),/consecutive/);const c=new AbortController();c.abort();await assert.rejects(remuxClipWindow(f,c.signal),{name:'AbortError'})});

test('rejects invented absolute start and final duration', async () => {
  const f = fixture();
  const selected = [f[0], f[1], f[2]];
  const shifted = selected.map((o, i) => i ? {...o, mediaStartMs: o.mediaStartMs + 500} : o);
  await assert.rejects(remuxClipWindow(shifted, new AbortController().signal), /start does not match/);
  const extended = selected.map((o, i) => i === 2 ? {...o, durationMs: o.durationMs + 500} : o);
  await assert.rejects(remuxClipWindow(extended, new AbortController().signal), /end does not match/);
});

function changeTrackDecodeTime(fragment, delta, trackId=2) {
  const result = Buffer.from(fragment);
  function walk(start, end, selected = false) {
    for (let p = start; p < end;) {
      const n = result.readUInt32BE(p), type = result.toString('ascii', p + 4, p + 8);
      if (type === 'traf') {
        const id = result.readUInt32BE(p + 8 + 12);
        walk(p + 8, p + n, id === trackId);
      } else if (type === 'moof') walk(p + 8, p + n);
      else if (type === 'tfdt' && selected) {
        const version = result[p + 8];
        if (version === 1) result.writeBigUInt64BE(result.readBigUInt64BE(p + 12) + BigInt(delta), p + 12);
        else result.writeUInt32BE(result.readUInt32BE(p + 12) + delta, p + 12);
      }
      p += n;
    }
  }
  walk(0, result.length);
  return new Uint8Array(result);
}

test('rejects gaps and overlaps at the AAC fragment boundary', async () => {
  const f = fixture();
  for (const delta of [3000, -3000]) {
    const altered = [f[0], f[1], {...f[2], bytes: changeTrackDecodeTime(f[2].bytes, delta)}];
    await assert.rejects(remuxClipWindow(altered, new AbortController().signal), /Gap or overlap|Unsupported packet timing/);
  }
});

function withEdit(init, duration, mediaTime) {
  const edit = Buffer.alloc(36);
  edit.writeUInt32BE(36, 0); edit.write('edts', 4);
  edit.writeUInt32BE(28, 8); edit.write('elst', 12);
  edit.writeUInt32BE(1, 20); edit.writeUInt32BE(duration, 24);
  edit.writeInt32BE(mediaTime, 28); edit.writeInt16BE(1, 32);
  const bytes = Buffer.from(init.bytes), moov = bytes.indexOf('moov') - 4;
  const oldSize = bytes.readUInt32BE(moov);
  bytes.writeUInt32BE(oldSize + edit.length, moov);
  return {...init, bytes: new Uint8Array(Buffer.concat([bytes, edit]))};
}

test('rejects finite and empty-only edit lists before demuxing', async () => {
  const f = fixture();
  for (const [duration, time] of [[1000, 0], [0, -1]]) {
    await assert.rejects(remuxClipWindow([withEdit(f[0], duration, time), f[1]], new AbortController().signal), /edit list/);
  }
});

test('rejects over-limit input and mismatched codec metadata', async () => {
  const f = fixture();
  const huge = {...f[1], bytes: new Uint8Array(3 * 1024 * 1024)};
  await assert.rejects(remuxClipWindow([f[0], huge], new AbortController().signal), /Invalid clip window/);
  await assert.rejects(remuxClipWindow([f[0], {...f[1], codecConfigId: 'different'}], new AbortController().signal), /Invalid clip window/);
});

test('rejects a MIME codec declaration that does not match the actual stream', async () => {
  const f = fixture();
  const objects = [f[0], f[1]].map(o => ({...o, mime: 'video/mp4; codecs="avc1.42001e, mp4a.40.2"'}));
  await assert.rejects(remuxClipWindow(objects, new AbortController().signal), /MIME does not match/);
});

function addAudioEdit(init, mediaTime, duplicate=false, trackKind='soun') {
  const input=Buffer.from(init.bytes);
  const children=(start,end)=>{const found=[];for(let p=start;p<end;){const size=input.readUInt32BE(p);found.push({at:p,end:p+size,type:input.toString('ascii',p+4,p+8)});p+=size}return found};
  const moov=children(0,input.length).find(x=>x.type==='moov');
  const tracks=children(moov.at+8,moov.end).filter(x=>x.type==='trak');
  const audio=tracks.find(track=>{const mdia=children(track.at+8,track.end).find(x=>x.type==='mdia');const hdlr=children(mdia.at+8,mdia.end).find(x=>x.type==='hdlr');return input.toString('ascii',hdlr.at+16,hdlr.at+20)===trackKind});
  assert(audio);
  const edit=Buffer.alloc(36);edit.writeUInt32BE(36,0);edit.write('edts',4);edit.writeUInt32BE(28,8);edit.write('elst',12);edit.writeUInt32BE(1,20);edit.writeUInt32BE(0,24);edit.writeInt32BE(mediaTime,28);edit.writeInt16BE(1,32);
  const inserted=duplicate?Buffer.concat([edit,edit]):edit;
  input.writeUInt32BE(input.readUInt32BE(moov.at)+inserted.length,moov.at);
  input.writeUInt32BE(input.readUInt32BE(audio.at)+inserted.length,audio.at);
  return {...init,bytes:new Uint8Array(Buffer.concat([input.subarray(0,audio.end),inserted,input.subarray(audio.end)]))};
}

test('AAC 2112-sample priming uses raw track time for metadata and shared presentation origin',async()=>{
  const f=fixture(44100);const result=await remuxClipWindow([addAudioEdit(f[0],2112),f[1],f[2]],new AbortController().signal);
  assert(result.sourceStartMs<0);assert(result.sourceStartMs>=-49);assert.equal(result.objects[1].mediaStartMs,0);
});

test('rejects malformed negative and duplicate per-track edits',async()=>{
  const f=fixture(44100);
  await assert.rejects(remuxClipWindow([addAudioEdit(f[0],-2),f[1]],new AbortController().signal),/edit list/);
  await assert.rejects(remuxClipWindow([addAudioEdit(f[0],2112,true),f[1]],new AbortController().signal),/Multiple edit lists/);
});


test('rejects a nonzero video edit that would shift the cue clock',async()=>{
  const f=fixture(44100);
  await assert.rejects(remuxClipWindow([addAudioEdit(f[0],2112,false,'vide'),f[1]],new AbortController().signal),/Unsupported video edit offset/);
});

test('thirty-second selected parent remuxes real packets and produces full verified audio asset',async()=>{
 const objects=fixture(48000,32),plan=planBaselineWindow(objects,true);assert.equal(plan.state,'ready');assert.equal(plan.coverage,'complete');const out=await remuxClipWindow(plan.objects,new AbortController().signal);assert(out.durationMs>=29900&&out.durationMs<=32000);const parts=out.objects.map(o=>o.bytes),totalBytes=parts.reduce((n,b)=>n+b.length,0);assert(totalBytes<=3*1024*1024-65536);
 const parent={expiresAtMs:Date.now()+60000,durationMs:out.durationMs,objectCount:parts.length,totalBytes};const audio=await extractClipAudioAsset(parent,parts,new AbortController().signal);assert(audio);assert(audio.durationMs>=29500&&audio.durationMs<=parent.durationMs+250);const verified=await inspectClipAudioAsset(audio.bytes,parent.durationMs,new AbortController().signal);assert.equal(verified.durationMs,audio.durationMs);
});

test('a goal with a gap in the sound can keep its checked picture, with no sound bytes',async()=>{
 const f=fixture(48000,16),c=new AbortController();
 const damaged=f.map((v,i)=>i===4?{...v,bytes:changeTrackDecodeTime(v.bytes,2400)}:v);
 const refusal=await remuxClipWindow(damaged,c.signal).catch(e=>e);
 assert.equal(refusal.track,'audio');
 assert.match(refusal.message,/Gap or overlap/);
 const silent=await remuxClipWindow(damaged,c.signal,refusal);
 assert.equal(silent.pictureOnly,true);
 assert.ok(silent.durationMs>15_000&&silent.sourceStartMs<100&&silent.sourceEndMs>15_000);
 assert.ok(silent.objects.every(o=>o.mime==='video/mp4; codecs="avc1.64000a"'));
 const confirmed=await remuxClipWindow(silent.objects,c.signal);
 assert.ok(Math.abs(confirmed.durationMs-silent.durationMs)<5);
 await assert.rejects(remuxClipWindow(f,c.signal,refusal),/same window/);
 await assert.rejects(remuxClipWindow(damaged,c.signal,new Error('audio')),/same window/);
 await assert.rejects(remuxClipWindow(damaged,c.signal),/Gap or overlap/);
 c.abort();
 await assert.rejects(remuxClipWindow(damaged,c.signal,refusal),{name:'AbortError'});
});

test('rejecting audio never waives a wrong fragment time or damaged picture',async()=>{
 const f=fixture(48000,16),s=new AbortController().signal;
 const media=f.map((v,i)=>i===4?{...v,bytes:changeTrackDecodeTime(v.bytes,-2400)}:v);
 const shifted=media.map((v,i)=>i?{...v,mediaStartMs:v.mediaStartMs+1_000}:v);
 const refusal=await remuxClipWindow(shifted,s).catch(e=>e);
 assert.equal(refusal.track,'audio');
 await assert.rejects(remuxClipWindow(shifted,s,refusal),/start does not match/);
 const changed=media.map((v,i)=>i===3?{...v,bytes:changeTrackDecodeTime(v.bytes,1200,1)}:v);
 const wrong=await remuxClipWindow(changed,s).catch(e=>e);
 assert.equal(wrong.track,'video');
 await assert.rejects(remuxClipWindow(changed,s,wrong),/same window/);
});

test('the goal selector keeps a real encoded play through a bad edge or damaged audio, never a broken picture',async()=>{
 class Track extends EventTarget{
  readyState='live';
  constructor(kind){super();this.kind=kind}
  stop(){this.readyState='ended'}
 }
 class Stream extends EventTarget{
  tracks=[new Track('video'),new Track('audio')];
  getTracks(){return this.tracks}
  getVideoTracks(){return this.tracks.slice(0,1)}
  getAudioTracks(){return this.tracks.slice(1)}
  clone(){return new Stream()}
 }
 const previous=globalThis.MediaStream,source=fixture(48000,46);
 globalThis.MediaStream=Stream;
 try{
  for(const [part,track,expected,live] of [[7,2,'sound'],[20,2,'sound'],[14,2,'silent'],[14,1,'reject'],
          [14,1,'sound','clean'],[14,2,'sound','clean'],[14,1,'reject','broken'],[14,2,'silent','broken']]){
   // A separate cached encoding, with a slightly different clock. Faults
   // are made only in these generated inputs and always intersect the cue.
   const liveParts=source.slice(0,23).map(({bytes,...p})=>({...p,codecConfigId:'stream',
     infoHash:String(p.sequence),sha256:'fixture',lengthBytes:bytes.length}));
   let time=0,writer,exporting=false;
   const posts=[],attempts=[],notices=[];
   const unit=createClipContextMoments({
    choose:async()=>new Stream(),captureEarliest:()=>0,now:()=>({mono:time,wall:1700000000000+time}),
    publisher:async(_,options)=>{writer=options;await writer.onObject(source[0]);return {stop:async()=>{}}},
    current:()=>true,ready:()=>true,capacity:()=>({busy:false,used:0,count:0}),
    changed:message=>notices.push(message),setTimer:()=>1,clearTimer:()=>{},
    pacing:{routine:false,openingHoldMs:0,baselineMs:60000,limit:3,windowMs:900000,keepRoomForGoals:true},
    liveGoalSource:()=>!live?undefined:{
      parts:liveParts,codecConfigId:'stream',current:()=>true,originEarliestMonoMs:110,originLatestMonoMs:200,
      read:d=>live==='broken'&&d.sequence===14?changeTrackDecodeTime(source[14].bytes,1500,1):source[d.sequence].bytes.slice()
    },
    remux:async(...args)=>{
     attempts.push(args[0]);exporting=true;
     try{return await remuxClipWindow(...args)}finally{exporting=false}
    },
    publish:async(caption,items,duration,signal,context)=>{posts.push({caption,items,context});return true}
   });
   const tick=()=>new Promise(done=>setImmediate(done));
   unit.start();
   try{
    await tick();
    for(let i=1;i<=22;i++){
     const x=source[i];time=i*2000;
     await writer.onObject(i===part?{...x,bytes:changeTrackDecodeTime(x.bytes,track===2?2400:1500,track)}:x);
    }
    assert.ok(unit.observeScoringCall(26500,{startMs:24500,endMs:28500}));
    await tick();
    for(let i=0;i<3000&&(exporting||unit.stats().publishing);i++)await new Promise(done=>setTimeout(done,2));
    assert.ok(!exporting&&attempts.length>=2&&attempts.length<=3,'attempts for fragment '+part);
    assert.equal(posts.length,expected==='reject'?0:1);
    assert.equal(unit.stats().publicationReservations,posts.length);
    if(expected==='reject'){
     assert.match(notices.join(' '),/gap or overlap in the picture/iu);
     assert.equal(notices.join(' ').includes('same problem in the live copy'),live==='broken');
    }
    if(live)assert.ok(attempts.some(a=>a.every(d=>d.codecConfigId==='stream')),'must verify the entire second copy');
    assert.ok(attempts.every(a=>a.every(d=>d.codecConfigId===a[0].codecConfigId)),'never join separate encodings');
    if(!posts.length)continue;
    const {caption,items,context}=posts[0];
    assert.equal(items[0].codecConfigId,live==='clean'?'stream':'same');
    assert.ok(context.sourceStartMs<=20500&&context.sourceEndMs>=32500);
    assert.ok(items.every(x=>x.mime.includes('mp4a')===(expected==='sound')));
    assert.equal(matchClipLabel(caption),expected==='sound'?'Possible goal':'Possible goal · No sound');
    assert.equal(!!context.pictureOnly,expected==='silent');
    if(expected==='silent')assert.equal(context.scoreCaption,undefined);
    if(part===20)assert.ok(context.sourceStartMs<12000,'tail damage must preserve the approach');
    if(part===7)assert.ok(context.sourceEndMs>39500,'early damage must preserve the reaction');
   }finally{unit.stop()}
  }
 }finally{
  if(previous===undefined)delete globalThis.MediaStream;
  else globalThis.MediaStream=previous;
 }
});
