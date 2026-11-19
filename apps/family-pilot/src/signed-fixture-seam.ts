import {ROOM_LIFETIME_MS} from '../room-lifetime.mjs';
import type {ClipCard} from './clip-contract';
import type {TranscriptEntry} from './transcript-room';
import type {ProgrammeSubjectKind,PositionInput,ProgrammePosition} from './programme-position';

/** Private test-mode harness; normal controllers retain signing and validation. */
export function createSignedFixtureSeam(deps:{allowed:()=>boolean;session:()=>number;clip:(id:string)=>ClipCard|undefined;transcript:(id:string)=>TranscriptEntry|undefined;publishTranscript:(text:string,start:number,end:number,current:()=>boolean)=>Promise<TranscriptEntry|undefined>;publishPosition:(kind:ProgrammeSubjectKind,id:string,input:PositionInput,current:()=>boolean)=>Promise<ProgrammePosition|undefined>}){
 let generation=-1;const clips=new Set<string>(),transcripts=new Set<string>();
 function current(){const n=deps.session();if(n!==generation){generation=n;clips.clear();transcripts.clear()}if(!deps.allowed())throw Error('Signed fixture unavailable');return n}
 function valid(n:number){return deps.session()===n&&deps.allowed()}
 return {
  rememberClip(card:ClipCard|undefined,n:number){if(card&&valid(n)&&generation===n&&clips.size<16)clips.add(card.clipId)},
  async publishTranscript(text:string,startMs:number,endMs:number){const n=current();if(transcripts.size>=16||typeof text!=='string'||!text.trim()||text.length>500||!Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||startMs<0||endMs<=startMs||endMs-startMs>10000)throw Error('Invalid transcript fixture');const entry=await deps.publishTranscript(text,startMs,endMs,()=>valid(n));if(entry&&valid(n))transcripts.add(entry.id);return entry},
  async publishPosition(kind:ProgrammeSubjectKind,id:string,recordingId:string,startMs:number,endMs:number){const n=current();if(!['clip','transcript'].includes(kind)||typeof id!=='string'||!(/^[A-Za-z0-9_-]{43}$/).test(recordingId)||!Number.isSafeInteger(startMs)||!Number.isSafeInteger(endMs)||startMs<0||endMs<=startMs||endMs>ROOM_LIFETIME_MS||!(kind==='clip'?clips.has(id)&&deps.clip(id):transcripts.has(id)&&deps.transcript(id)))throw Error('Invalid fixture position');return deps.publishPosition(kind,id,{recordingId,startMs,endMs,precision:'exact',uncertaintyMs:0},()=>valid(n))},
  beginClip(){return current()},
 };
}
