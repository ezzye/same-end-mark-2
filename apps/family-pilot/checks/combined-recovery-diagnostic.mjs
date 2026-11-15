// Passive, bounded diagnostic. This function is serialized into the app page;
// it must not return identifiers, invitation data, page text or media content.
export function combinedRecoverySnapshot(mark) {
 const source=Array.isArray(window.__sourceCards)?window.__sourceCards:[];
 const slice=mark?source.slice(mark.index):[];
 const count=fn=>slice.reduce((n,m)=>n+(fn(m)?1:0),0);
 const same=m=>m?.source?.member===mark?.identity?.member&&m?.source?.sourceKey===mark?.identity?.key&&m?.source?.generation===mark?.identity?.generation&&m?.payload?.sourceKey===mark?.identity?.key;
 const novel=m=>!!m?.payload?.clipId&&!mark?.known?.includes(m.payload.clipId);
 const fresh=m=>Number.isFinite(m?.payload?.issuedAtMs)&&m.payload.issuedAtMs>=mark?.at;
 const status=document.querySelector('#publisher-status')?.textContent||'';
 const statusClass=status==='Sharing paused because the room connection ended.'?'connection-ended':status==='Sharing permission expired or was withdrawn.'?'permission-ended':status?'other':'empty';
 const tracks=(window.__captured||[]).slice(0,4).map(s=>({video:s.getVideoTracks().map(t=>({state:t.readyState,muted:t.muted})).slice(0,4),audio:s.getAudioTracks().map(t=>({state:t.readyState,muted:t.muted})).slice(0,4)}));
 const visible=id=>{const e=document.getElementById(id);return e?!e.hidden&&!e.classList.contains('hidden'):null};
 const probe=window.__captureLifecycle;const sent=window.__sentCardCounts;const retained=Array.isArray(window.__sourceRetainedCards)?window.__sourceRetainedCards.length:null;
 return {sentCards:sent?{source:sent.source,retained:sent.retained}:null,retainedCards:retained,welcomeCount:Number.isSafeInteger(window.__welcomeCount)?window.__welcomeCount:null,statusClass,startVisible:visible('publisher-start'),stopVisible:visible('publisher-stop'),tracks,lifecycle:probe?{endedVideo:probe.endedVideo,endedAudio:probe.endedAudio}:null,cards:mark?{total:source.length,afterMark:slice.length,sameSource:count(same),newId:count(novel),issuedAfterMark:count(fresh),all:count(m=>same(m)&&novel(m)&&fresh(m))}:null};
}
