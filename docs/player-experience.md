# Playback and recovery experience

The UI must communicate the state the player can demonstrate, using plain language. R024–R028 and E002–E005 prohibit inferring a picture from audio reserve, a network connection or a clock. Do not place a large introduction or waiting card over verified moving video.

| Demonstrated condition | Primary message and behavior |
|---|---|
| Authorized, no current source | “Waiting for the host to start sharing.” Keep room/chat available. |
| Fetching useful media | “Preparing picture: 2.0 of 4.0 seconds ready.” Show audio separately if different; do not claim a time estimate without measured progress. |
| Connected but no useful video | “Connected. Waiting for picture data.” Show a compact current reason and a bounded retry status. |
| Video verified but decoder not ready | “Preparing video playback.” A decoder failure exposes the failure rather than pretending the network is still buffering. |
| Audio progresses, video absent | “Audio is playing. Recovering the picture.” Label the displayed reserve as audio reserve. |
| Picture renders, sound blocked | Keep picture visible and offer one clear “Tap for sound” action; muted/gesture-required is separate from audio failure. |
| Route recovering, buffer remains | Keep playing. A compact non-blocking status may say “Reconnecting”; show actual video and audio reserve when requested. |
| Buffer exhausted | “Playback interrupted. Reconnecting.” Preserve play intent, actual position, epoch and cache; report a reason if the path cannot work. |
| User paused | “Paused.” Recovery must not resume playback or force a jump. If content expired, offer an explicit return-to-live action. |
| No approved route or unsupported browser | Say what cannot work and why. No app/receiver prompt or weaker media fallback. |

Progress uses observed verified media. A countdown for an explicitly selected watch-together start is legitimate; ordinary buffer preparation is not a fixed wall-clock countdown. A fill-time estimate requires current useful rate, its age and uncertainty. When data is not arriving, show waiting/retrying rather than counting to a start that cannot occur. Show current live lag separately from buffer depth and the target; neither is proven by a timer alone.

The first frame and sound have priority over optional guides. Put help below or outside the picture; collapse it when output becomes available. Diagnostics provide a safe summary of membership, source, selected route, video/audio state, intent and reason, with opt-in measurement export. “Connected” is a lower-level detail. Unknown metrics stay unknown; no measurement collection produces a disabled unexplained button. Explain where errors occur beside the action, particularly joining and manual file import if that optional feature is ever approved.

Sharing and joining should use one authenticated room lifecycle. Manual invitation/reply files are deferred from the baseline because parallel room/file lifecycles caused confusing stale-state failures in Mark 1 (E008). Do not restore them as a recovery shortcut without a separate design and tests. A private room link conveys admission authority only through the specified capability flow; diagnostics and chat never expose its secret.
