import {expandAudioRenditionDescriptor} from './live-audio-rendition-contract';
import type {AudioRenditionHead} from './live-audio-rendition-contract';
import type {LiveAudioHead} from './live-audio-contract';
import type {AudioTimebase} from './audio-mp4-timing';
import type {ObjectDescriptorV2} from './contracts-v2';
/** Internal media view only. The caller must authenticate and validate the original head before adapting it. */
export type VerifiedAudioView={recordingId:string;epochId:string;profile:'legacy'|'aac96'|'aac48mono';map:AudioTimebase;init:ObjectDescriptorV2;media:ObjectDescriptorV2[];state:'running'|'ended'|'error';expiresAtMs:number};
export function verifiedLegacyAudioView(h:LiveAudioHead):VerifiedAudioView {return {recordingId:h.epochId,epochId:h.epochId,profile:'legacy',map:{...h.map},init:{...h.init},media:h.media.map(d=>({...d})),state:h.state,expiresAtMs:h.expiresAtMs};}
export function verifiedRenditionAudioView(h:AudioRenditionHead):VerifiedAudioView {return {recordingId:h.recordingId,epochId:h.epochId,profile:h.profile,map:{...h.map},init:expandAudioRenditionDescriptor(h.init,'init',h.profile,h.map),media:h.media.map(d=>expandAudioRenditionDescriptor(d,'media',h.profile,h.map)),state:h.state,expiresAtMs:h.expiresAtMs};}
/** MP4 presentation-time interpretation, subject to native browser verification; not decoded-PCM evidence. */
export function sourceTimeFromPresentation(seconds:number,m:AudioTimebase):number{const v=seconds+m.firstCommonTicks/m.commonTimescale+(m.editMediaTimeTicks-m.firstPtsTicks)/m.timescale;if(!Number.isFinite(v))throw Error('Invalid source time');return v;}
export function presentationTimeFromSource(seconds:number,m:AudioTimebase):number{const v=seconds-m.firstCommonTicks/m.commonTimescale-(m.editMediaTimeTicks-m.firstPtsTicks)/m.timescale;if(!Number.isFinite(v))throw Error('Invalid presentation time');return v;}
