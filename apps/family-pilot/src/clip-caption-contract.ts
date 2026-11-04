import {clipAudioPayload as payload,validateClipAudioProof as proof,validateClipCaptionInput as input} from '../clip-caption-contract.mjs';
export type ClipAudioProof={type:'clip-audio-transcript';version:'semk2-clip-audio/1';roomId:string;sourceKey:string;clipId:string;manifestSha256:string;durationMs:number;sampleStartMs:number;sampleEndMs:number;id:string;revision:number;text:string;signature:string};
export type ClipAudioBinding={clipId:string;manifestSha256:string;durationMs:number};
export const clipAudioPayload=(entry:Omit<ClipAudioProof,'signature'>):Uint8Array<ArrayBuffer>=>new Uint8Array(payload(entry));
export const validateClipAudioProof=(value:unknown,roomId:string,sourceKey:string,binding?:ClipAudioBinding):ClipAudioProof=>proof(value,roomId,sourceKey,binding) as ClipAudioProof;
export const validateClipCaptionInput=(value:unknown,roomId:string,sourceKey:string):ClipAudioProof[]=>input(value,roomId,sourceKey) as ClipAudioProof[];
