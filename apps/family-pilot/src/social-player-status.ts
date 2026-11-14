const GENERIC='Posts appear below. Choose Play when a video or audio post is ready.';
const SUPERSEDED_BY_RECOVERY_CUE=new Set([GENERIC,'Reconnected. Choose a post to play.','Playback paused on this device.','Clip paused. Press Play this clip to continue.']);
/** The parked player can carry a room-wide prompt into a particular card. */
export function updateMountedWatchStatus(status:HTMLElement,playback:HTMLElement,social:boolean,recoveryCue=false){
 const mounted=social&&!!playback.closest?.('li[data-entry-type="clip"]');
 status.hidden=mounted&&(status.textContent===GENERIC||recoveryCue&&SUPERSEDED_BY_RECOVERY_CUE.has(status.textContent??''));
}
