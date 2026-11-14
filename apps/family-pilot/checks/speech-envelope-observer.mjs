// Observation only; app admission and signature verification remain authoritative.
export function canonicalSpeechEnvelope(m){
 if(!m||typeof m!=='object'||!m.source||!m.payload)return null;
 if(['source-clip/1','source-retained/1'].includes(m.type)&&m.payload.type==='clip-card')return {kind:'parent',path:m.type,source:m.source,payload:m.payload};
 if(['source-caption/1','source-retained-caption/1'].includes(m.type)&&m.payload.type==='clip-audio-transcript')return {kind:'recognition',path:m.type,source:m.source,payload:m.payload};
 return null;
}
