/** Default host sound follows a trusted sharing request only after a live audio
 * track is actually selected. An explicit sound choice always wins. */
export function createHostSoundIntent(){
 let chosen=false,pending=false;
 return {
  request(trusted:boolean,paused:boolean){pending=trusted&&!chosen&&!paused;return pending},
  selected(hasAudio:boolean,paused:boolean){const enable=pending&&hasAudio&&!chosen&&!paused;pending=false;return enable},
  choose(){chosen=true;pending=false},
  cancel(){pending=false},
  reset(){chosen=false;pending=false},
 };
}
/** Local host heads are accepted only from this room's own current capture. */
export function isOwnHostAudioHead(role:string|undefined,head:{epochId?:unknown}|null|undefined,captureId:string|undefined){
 return role==='host'&&typeof captureId==='string'&&captureId.length>0&&head?.epochId===captureId;
}

/** Used on the source's local signed legacy-head callback. */
export function forwardOwnHostAudioHead<H extends {epochId:string},R extends {sourceCaptureId():string|undefined}>(role:string|undefined,head:H,room:R,accept:(head:H,room:R)=>void){
 if(!isOwnHostAudioHead(role,head,room.sourceCaptureId()))return false;
 accept(head,room);return true;
}

/** A muted host must not advance an unheard source before sound is enabled. */
export function hostLiveStartReady(role:string|undefined,soundEnabled:boolean,ready:boolean|undefined){
 return role==='host'&&!soundEnabled?false:ready;
}

/** Only a confirmed browser-tab capture supports local monitoring. Screen and
 * window audio may contain this page's own output and create feedback. */
export function hostMonitorSupported(stream:MediaStream){
 try{return stream.getVideoTracks()[0]?.getSettings().displaySurface==='browser'}catch{return false}
}
