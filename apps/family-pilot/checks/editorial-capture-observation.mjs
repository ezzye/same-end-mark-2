// Runs in the host page; returns only bounded categories/booleans, never handle,
// raw track label, origin or track/device identifiers.
export function observeEditorialCapture({handle,title,origin}) {
 const probe=globalThis.editorialProbe,records=Array.isArray(probe?.capture)?probe.capture:[],record=records[0],stream=record?.stream;
 const audio=stream?.getAudioTracks?.()||[],video=stream?.getVideoTracks?.()||[],track=video[0];
 const state=v=>v==='live'||v==='ended'?v:'unknown';let surface='unknown',api=false,present=false,matched=false,originMatched=false,handleError=false,titleMatched=false;
 try{const raw=track?.getSettings?.()?.displaySurface;if(['browser','window','monitor'].includes(raw))surface=raw}catch{}
 try{api=typeof track?.getCaptureHandle==='function';if(api){const v=track.getCaptureHandle();present=!!v;matched=typeof v?.handle==='string'&&v.handle===handle;originMatched=typeof v?.origin==='string'&&v.origin===origin}}catch{handleError=true}
 try{titleMatched=typeof track?.label==='string'&&track.label.includes(title)}catch{}
 return {captureCount:Math.min(records.length,64),audioCount:Math.min(audio.length,64),videoCount:Math.min(video.length,64),audioStates:audio.slice(0,4).map(t=>state(t.readyState)),videoStates:video.slice(0,4).map(t=>state(t.readyState)),surface,handleApi:api,handlePresent:present,handleMatched:matched,originMatched,handleError,titleMatched,hostSecureContext:globalThis.isSecureContext===true};
}
