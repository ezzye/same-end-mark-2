// Shared explicit timestamps, paced generation, and bounded local test bridge.
import {projectReportedMarker,reportedVideoInterval,subtractIntervals,evaluateMarkerGates} from './native-marker-observer';
import {mapGeneratedMp4} from './experimental-mp4-map';
import {inspectTiming} from './experimental-mp4-timing';
import {ExperimentalAudioRemux} from '../../src/experimental-audio';
import {Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioSampleSource, AudioSample} from 'mediabunny';
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const join=(a:Uint8Array,b:Uint8Array)=>{const out=new Uint8Array(a.length+b.length);out.set(a);out.set(b,a.length);return out;};
(window as any).runPacedProof=async(mode:'normal'|'no-new-audio'|'wrong-frequency'='normal')=>{
  if(!['normal','no-new-audio','wrong-frequency'].includes(mode))throw Error('Unknown diagnostic mode');
  const rate=48000, maxDuration=mode==='normal'?23:12, aux=new ExperimentalAudioRemux();
  const canvas=document.createElement('canvas');canvas.width=64;canvas.height=64;const ctx=canvas.getContext('2d')!;
  let firstVideoPacket:{timestamp:number;duration:number}|undefined;
  const video=new CanvasSource(canvas,{codec:'avc',bitrate:200000,keyFrameInterval:.5,onEncodedPacket:p=>{firstVideoPacket ??= {timestamp:p.timestamp,duration:p.duration};}});
  let cancelled=false;
  const selectedPackets:{timestamp:number;duration:number}[]=[];
  let config:AudioDecoderConfig|undefined, firstAudioPacket:{timestamp:number;duration:number}|undefined, challenge:{frequency:number; selectedAt:number;firstSampleAt?:number;firstSourceTime?:number}|undefined;
  const audio=new AudioSampleSource({codec:'aac',bitrate:64000,onEncodedPacket:(p,m)=>{if(cancelled)return;firstAudioPacket ??= {timestamp:p.timestamp,duration:p.duration};if([2,18,challenge?.firstSourceTime].some(t=>t!==undefined && Math.abs(p.timestamp-t)<.07))selectedPackets.push({timestamp:p.timestamp,duration:p.duration});if(m?.decoderConfig)config=m.decoderConfig;if(!aux.tap(p,m))throw Error('aux tap rejected');}});
  let ftyp:Uint8Array|undefined,moof:Uint8Array|undefined;const primary:{kind:'init'|'media';bytes:Uint8Array;at:number}[]=[];let total=0;
  const put=(kind:'init'|'media',bytes:Uint8Array)=>{if(cancelled)return;total+=bytes.length;if(total>16*1024*1024)throw Error('fixture primary byte limit');primary.push({kind,bytes,at:performance.now()});};
  const format=new Mp4OutputFormat({fastStart:'fragmented',minimumFragmentDuration:.5,onFtyp:b=>ftyp=b.slice(),onMoov:b=>{if(!ftyp)throw Error('missing ftyp');put('init',join(ftyp,b));},onMoof:b=>moof=b.slice(),onMdat:b=>{if(!moof)throw Error('missing moof');put('media',join(moof,b));moof=undefined;}});
  const output=new Output({format,target:new BufferTarget()});output.addVideoTrack(video,{frameRate:20});output.addAudioTrack(audio);
  try { await aux.start(); if(aux.status().state!=='running')throw Error('Auxiliary start failed'); await output.start(); }
  catch(error) { aux.cancel(); let timer:ReturnType<typeof setTimeout>|undefined; try { await Promise.race([output.cancel(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('startup cancellation timeout')),3000);})]); } catch(cleanupError) { throw new AggregateError([error,cleanupError],'Source startup and cleanup failed'); } finally { clearTimeout(timer); } throw error; }
  let producerError:unknown, generatedFrames=0, producerDone=false,producerSucceeded=false;
  const start=performance.now();
  const producer=(async()=>{try{for(let frame=0;frame<maxDuration*20 && !cancelled;frame++){
    const delay=start+frame*50-performance.now();if(delay>0)await sleep(delay);
    const t=frame/20;ctx.fillStyle=(t===2||t===18)?'white':'black';ctx.fillRect(0,0,64,64);for(let bit=0;bit<10;bit++){ctx.fillStyle=(frame&(1<<bit))?'white':'black';ctx.fillRect(bit*6,56,6,8);}
    await video.add(t,.05,{keyFrame:frame%10===0});if(cancelled)break;const data=new Float32Array(2400);
    for(let j=0;j<data.length;j++){const st=t+j/rate;let f=0;if((st>=2&&st<2.3)||(st>=18&&st<18.3))f=1000;
      if(challenge && challenge.firstSourceTime===undefined){challenge.firstSourceTime=st;challenge.firstSampleAt=performance.now();}
      if(challenge?.firstSourceTime!==undefined && st>=challenge.firstSourceTime && st<challenge.firstSourceTime+.8)f=mode==='wrong-frequency'?challenge.frequency+600:challenge.frequency;
      if(f)data[j]=.4*Math.sin(2*Math.PI*f*st);
    }
    const sample=new AudioSample({data,format:'f32',numberOfChannels:1,sampleRate:rate,timestamp:t});try{await audio.add(sample);}finally{sample.close();}generatedFrames=frame+1;
  }if(cancelled)await output.cancel();else{await output.finalize();await aux.finish();producerSucceeded=true;}}catch(e){producerError=e;}finally{producerDone=true;}})();
  let receiver:any, ai=0,vi=0,holding=false,holdAt=0, releasedAt=0,exhaustedAt=0,challengeToneAt=0,challengeDb=-Infinity,wrongToneAt=0,wrongToneDb=-Infinity;
  const events:any[]=[], tones:any[]=[], toneTransitions:any[]=[], audioArrivals:any[]=[];
  const partial:any={mode,events,tones,toneTransitions,audioArrivals};(window as any).pacedPartial=partial;
  let currentAudioObjects:{kind:'init'|'media';bytes:Uint8Array}[]=[],timelineOffset:number|undefined;let toneActive=false,lastToneNegative:any;let started=false,seekedAt=0,recovery:any;
  try{
    while ((!config || !primary.length) && !producerDone) await sleep(25);
    if(!config || !primary.length)throw Error('source init missing');
    const actual=config as AudioDecoderConfig,desc=actual.description;if(!desc||actual.codec!=='mp4a.40.2')throw Error('bad AAC config');
    const asc=ArrayBuffer.isView(desc)?new Uint8Array(desc.buffer,desc.byteOffset,desc.byteLength):new Uint8Array(desc);
    if(asc.length<2 || asc[0]>>3!==2 || (((asc[0]&7)<<1)|(asc[1]>>7))!==3 || ((asc[1]>>3)&15)!==1 || actual.sampleRate!==rate || actual.numberOfChannels!==1)throw Error('unexpected actual AAC config');
    const videoMime=await output.getMimeType(), frame=(document.querySelector('iframe') as HTMLIFrameElement).contentWindow as any;
    receiver=await frame.createPacedReceiver(`audio/mp4; codecs="${actual.codec}"`,videoMime);
    const calibration=await receiver.calibrate();receiver.startClockSampling();
    let lastAudioPoll=0, lastSample=0, maxTonePollGap=0, lastObjectCount=0, finalSnapshot=false, pauseAt=0, pauseIndex=0, pauseStart:any, pauseEnd:any;
    while(true){
      let now=performance.now();
      if(now-start>35000)throw Error('paced fixture deadline');
      // 23 seconds and four snapshots/second maximum; getObjects copies retained output (16 MiB cap).
      if(now-lastAudioPoll>=250){lastAudioPoll=now;const objects=aux.getObjects();currentAudioObjects=objects;lastObjectCount=objects.length;if(producerDone)finalSnapshot=true;while(ai<objects.length && !(mode==='no-new-audio' && challenge && !releasedAt)){const o=objects[ai++];await receiver.appendAudio(o.kind,o.bytes);audioArrivals.push({at:performance.now(),index:ai-1,bytes:o.bytes.length});}}
      while(!holding && vi<primary.length){await receiver.appendVideo(primary[vi++].bytes);}
      now=performance.now();
      if(timelineOffset===undefined && ai>=2 && vi>=2 && firstAudioPacket && firstVideoPacket){
        const am=mapGeneratedMp4(currentAudioObjects),vm=mapGeneratedMp4(primary.slice(0,vi));
        const at=am.tracks.find(t=>t.type==='soun'),vt=vm.tracks.find(t=>t.type==='vide');if(!at?.first||!vt?.first)throw Error('Initial track timing unavailable');
        const ao=at.editMediaTime/at.timescale-(-Math.min(firstAudioPacket.timestamp,0));
        const vo=vt.editMediaTime/vt.timescale-(-Math.min(firstVideoPacket.timestamp,0));
        if(Math.abs(at.first.nativeTime-(firstAudioPacket.timestamp-ao))>2/at.timescale || Math.abs(vt.first.nativeTime-(firstVideoPacket.timestamp-vo))>2/vt.timescale)throw Error('Packet/fragment mapping disagrees');
        timelineOffset=ao-vo;receiver.setVideoSourceOffset(vo);events.push({type:'mapping-ready',audioOffset:ao,videoOffset:vo});
      }
      let s=receiver.stats();now=performance.now();
      if(!started && ai>2 && vi>2){await receiver.play();started=true;s=receiver.stats();if(timelineOffset!==undefined && Math.abs(s.audio.currentTime+timelineOffset-s.video.time)>.02){const result=await receiver.primeVideoToAudio(timelineOffset,.2);events.push({type:'startup-align',aligned:true,result,before:s,s:receiver.stats()});}s=receiver.stats();now=performance.now();events.push({type:'started',s});}
      if(started && !holdAt && s.video.time>=3){holding=true;holdAt=now;events.push({type:'hold',s,generatedFrames});}
      if(holding && !exhaustedAt && now-holdAt>=1000 && performance.timeOrigin+now-s.video.latestFrameAbsolute>600 && s.video.buffered.some((r:number[])=>s.video.time>=r[1]-.12)){
        exhaustedAt=now;const choices=[1700,1900,2100,2300];challenge={frequency:choices[crypto.getRandomValues(new Uint32Array(1))[0]%choices.length],selectedAt:now};events.push({type:'exhausted-challenge',s,challenge:{...challenge},generatedFrames});
      }
      if(now-lastSample>=20){const readStart=performance.now();if(lastSample)maxTonePollGap=Math.max(maxTonePollGap,readStart-lastSample);lastSample=readStart;const reference=receiver.tone(1000);const readEnd=performance.now();const point={at:performance.timeOrigin+readEnd,readStart:performance.timeOrigin+readStart,db:reference,audioTime:receiver.stats().audio.currentTime};if(reference>-55){tones.push(point);if(!toneActive)toneTransitions.push({lastNegative:lastToneNegative,firstPositive:point});toneActive=true;}else{lastToneNegative=point;toneActive=false;}const targetSpectrum=challenge?receiver.spectrum(challenge.frequency):undefined,db=targetSpectrum?.targetDb??-Infinity;
        if(mode==='wrong-frequency' && holding && challenge?.firstSampleAt && !wrongToneAt && audioArrivals.some(x=>x.at>challenge!.firstSampleAt!) && performance.timeOrigin+now-s.video.latestFrameAbsolute>600){const wrong=receiver.spectrum(challenge.frequency+600);if(wrong.targetDb> -60 && wrong.marginDb>=15){wrongToneAt=performance.now();wrongToneDb=wrong.targetDb;events.push({type:'wrong-tone',s:receiver.stats(),db:wrong.targetDb,spectrum:wrong,generatedFrames});}}
        if(holding && !releasedAt && challenge && !challengeToneAt && challenge.firstSampleAt && audioArrivals.some(x=>x.at>challenge!.firstSampleAt!) && db>-60 && targetSpectrum.marginDb>=15 && performance.timeOrigin+now-s.video.latestFrameAbsolute>600){challengeToneAt=performance.now();challengeDb=db;events.push({type:'fresh-tone',s:receiver.stats(),db,spectrum:targetSpectrum,generatedFrames});}}
      if(holding && ((challengeToneAt && now-challengeToneAt>=20) || (mode==='no-new-audio' && challenge && now-challenge.selectedAt>=3000) || (mode==='wrong-frequency' && wrongToneAt && now-wrongToneAt>=20)) && now-holdAt>=4000){holding=false;releasedAt=performance.now();events.push({type:'release',s:receiver.stats(),generatedFrames});}
      if(releasedAt && !seekedAt && vi===primary.length && timelineOffset!==undefined && receiver.seekVideoToAudio(timelineOffset)){seekedAt=performance.now();events.push({type:'seek',s:receiver.stats()});}
      if(seekedAt && !recovery && s.video.frames>(events.find(x=>x.type==='seek')?.s.video.frames||0))recovery={at:now,s};
      if(recovery && !pauseAt && s.audio.currentTime>=10){receiver.pause();pauseAt=now;pauseIndex=ai;pauseStart=receiver.stats();events.push({type:'pause',s:pauseStart});}
      if(pauseAt && !pauseEnd && now-pauseAt>=1500){pauseEnd=receiver.stats();events.push({type:'pause-end',s:pauseEnd,arrivals:ai-pauseIndex});await receiver.play();const resumed=receiver.stats();if(timelineOffset!==undefined && Math.abs(resumed.audio.currentTime+timelineOffset-resumed.video.time)>.02){const result=await receiver.primeVideoToAudio(timelineOffset,.2);events.push({type:'resume-align',aligned:true,result,before:resumed,s:receiver.stats()});}}
      Object.assign(partial,{challenge,challengeToneAt,challengeDb,wrongToneAt,wrongToneDb,holdAt,exhaustedAt,releasedAt,seekedAt,recovery,pauseStart,pauseEnd,generatedFrames,auxStatus:aux.status()});
      if(producerError)throw producerError;
      if(producerDone && finalSnapshot && aux.status().state === 'finished' && ai===lastObjectCount && vi===primary.length)break;
      await sleep(20);
    }
    await sleep(500);
    const audioMapping=mapGeneratedMp4(aux.getObjects()),primaryMapping=mapGeneratedMp4(primary);
    const audioTrack=audioMapping.tracks.find(t=>t.type==='soun'), videoTrack=primaryMapping.tracks.find(t=>t.type==='vide');
    if(!audioTrack||!videoTrack||!firstAudioPacket||!firstVideoPacket)throw Error('Missing source timing evidence');
    const offset=(track:typeof audioTrack,first:{timestamp:number})=>{const normalizingShift=-Math.min(first.timestamp,0),editSeconds=track.editMediaTime/track.timescale;return {normalizingShift,editSeconds,sourceMinusMovie:editSeconds-normalizingShift};};
    const sourceOffsets={audio:offset(audioTrack,firstAudioPacket),video:offset(videoTrack,firstVideoPacket)};
    const markerMapping=[2,18].filter(t=>t<maxDuration).map(t=>{const sample=audioTrack.aroundMarkers.find(x=>x.marker===t)?.sample;const packet=selectedPackets.find(p=>p.timestamp<=t && p.timestamp+p.duration>t);return {sourceTime:t,sample,packet,offset:sourceOffsets.audio.sourceMinusMovie};});
    if(markerMapping.some(x=>!x.sample||!x.packet||Math.abs(x.sample.nativeTime-(x.packet.timestamp-x.offset))>2/audioTrack.timescale))throw Error('AAC marker sample/packet mapping disagrees');
    const challengeMovieTime=challenge?.firstSourceTime===undefined?undefined:challenge.firstSourceTime-sourceOffsets.audio.sourceMinusMovie;
    const challengeFragment=challengeMovieTime===undefined?undefined:audioTrack.fragments.find(f=>f.first.nativeTime<=challengeMovieTime && f.last && f.last.nativeTime+f.last.duration/audioTrack.timescale>challengeMovieTime);
    const challengeArrival=challengeFragment && audioArrivals.find(x=>x.index===challengeFragment.index);
    const worklet=receiver.markerEvidence(),final=receiver.stats();
    const projected=(worklet.observer?.events||[]).map((event:any)=>({event,...projectReportedMarker(event,worklet.clockAnchors)}));
    const markerIntervals=[2,18].map(sourceTime=>{
      const expectedFrameIndex=Math.round(sourceTime*20);
      const matching=final.flashes.filter((f:any)=>f.frameIndex===expectedFrameIndex && f.confident && f.associationError===0);
      if(matching.length!==1)return {sourceTime,reason:'Missing or ambiguous verified flash'};
      const flash=matching[0],video=reportedVideoInterval({presentationTime:flash.presentation-worklet.realmTimeOrigin,expectedDisplayTime:flash.expected-worklet.realmTimeOrigin,frameIndex:flash.frameIndex,expectedFrameIndex,pixelConfidence:flash.confident});
      const candidates=projected.filter((x:any)=>x.interval && Math.abs((x.interval.lo+x.interval.hi)/2-(flash.expected-worklet.realmTimeOrigin))<500);
      if(candidates.length!==1)return {sourceTime,video,reason:'Missing or ambiguous bracketing audio marker'};
      const audio=candidates[0].interval;return {sourceTime,video,audio,event:candidates[0].event,offset:subtractIntervals(audio,video)};
    });
    const gate=worklet.observer?.overflow || worklet.errors.length ? {status:'inconclusive',reason:'Observer overflow or clock error'} : evaluateMarkerGates(markerIntervals[0]?.offset,markerIntervals[1]?.offset);
    const markerGate={...gate,definition:'Audio output-clock reported anchor envelope versus rVFC presentation/expected-display proxy; not physical output',markerIntervals,projected};
    const drain=await receiver.drain();
    const freshness={challengeMovieTime,fragment:challengeFragment,arrival:challengeArrival,selectedAt:challenge?.selectedAt,firstSampleAt:challenge?.firstSampleAt,observedAt:challengeToneAt};
    Object.assign(partial,{freshness,markerGate,calibration,worklet:receiver.markerEvidence(),final:receiver.stats(),mapping:{audio:audioMapping,primary:primaryMapping,firstAudioPacket,firstVideoPacket,selectedPackets,sourceOffsets,markerMapping}});
    if(mode==='normal' && (!challenge?.firstSampleAt || !challengeFragment || !challengeArrival || challengeArrival.at<=challenge.firstSampleAt || challengeArrival.at<=challenge.selectedAt || !challengeToneAt || challengeToneAt<=challengeArrival.at || challengeToneAt>=releasedAt))throw Error('Fresh challenge fragment chain not established');
    if(mode!=='normal' && challengeToneAt)throw Error('Freshness negative unexpectedly detected challenge');
    if(mode==='wrong-frequency' && (!wrongToneAt || wrongToneDb<=-60 || !challengeArrival || challengeArrival.at>=wrongToneAt || wrongToneAt>=releasedAt))throw Error('Wrong-frequency control not established');
    return {scope:'LOCAL test bridge; no peer transport; marker/mapping gates not yet evaluated',mode,freshness,drain,challengePolicy:{thresholdDb:-60,minimumSpectralMarginDb:15,excludedNeighborBins:4},alignmentPolicy:{thresholdSeconds:.02,maxStartupOrResumeJumpSeconds:.2},actual:{codec:actual.codec,rate:actual.sampleRate,channels:actual.numberOfChannels,asc:[...asc],videoMime},events,challenge,challengeToneAt,challengeDb,wrongToneAt,wrongToneDb,holdAt,exhaustedAt,releasedAt,seekedAt,recovery,pauseStart,pauseEnd,tones,toneTransitions,final:receiver.stats(),primaryObjects:primary.length,primaryBytes:total,audioArrivals,auxStatus:aux.status(),decoderAbsent:receiver.decoderAbsent,generatedFrames,maxTonePollGap,calibration,playHistory:receiver.playHistory(),worklet,markerGate,timing:{audio:inspectTiming(aux.getObjects()),primary:inspectTiming(primary)},mapping:{audio:audioMapping,primary:primaryMapping,firstAudioPacket,firstVideoPacket,selectedPackets,sourceOffsets,markerMapping}};
  }finally{
    const errors:string[]=[]; const bounded=async(label:string,fn:()=>unknown)=>{let timer:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),3000);})]);}catch(e){errors.push(label+': '+String(e));}finally{clearTimeout(timer);}};
    if(!producerSucceeded){cancelled=true;aux.cancel();await bounded('source cancellation',()=>output.cancel());}
    await bounded('source settlement',()=>producer);if(receiver)await bounded('receiver close',()=>receiver.close());
    if(aux.status().state==='running')aux.cancel();if(errors.length)throw Error('Fixture cleanup: '+errors.join(', '));
  }
};
