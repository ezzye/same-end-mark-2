const GENERIC='Posts appear below. Choose Play when a video or audio post is ready.';
/** The parked player can carry a room-wide prompt into a particular card. */
export function updateMountedWatchStatus(status:HTMLElement,playback:HTMLElement,social:boolean){
 status.hidden=social&&status.textContent===GENERIC&&!!playback.closest?.('li[data-entry-type="clip"]');
}
