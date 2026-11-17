# Screen-sharing settings in a room

## What a guest saw

On the public application `/app-36300d325b3e51e8.js`, a guest opening Room could edit a source note, choose whether others could export clips, change automatic captions and retry the English speech model. Those controls were visible before requesting permission, while waiting and after the host withdrew permission. The guest could not start capture in those states. The host also saw the second sharer’s source-note form alongside the host’s own screen settings.

Two regular Chromium pages on one Mac joined an unlisted room, exchanged a message and exercised the real host approval controls. Both loaded the expected public script. An initial fixture launch used the wrong working directory; another checked the wrong script path. The corrected baseline completed with a passing resource audit.

## What changed

A guest with a browser that offers screen capture can request permission. Approval reveals the source note, export, caption and model controls for that guest's screen. “Set up screen sharing” opens the Room panel at these choices. “Share your screen” opens the browser picker. Outside sharing starts off and speech captions start on. The host keeps the primary screen settings and the controls for approving and withdrawing another member’s permission.

A viewer whose browser lacks the screen capture API can join and post without seeing a screen-sharing request or setup shortcut. An ongoing extra capture keeps its Stop control available. The existing coordinator grant and capture rules remain the authority for publishing.

## Local checks

A host, a capable viewer and another viewer with the screen capture API deliberately removed used the normal room UI. The third viewer joined and posted. The capable viewer's draft survived an incoming message and approval changes. The setup shortcut opened the settings heading without calling the picker. Starting fictional canvas capture explicitly made one capture request. Stopping it returned the controls to their ready state. The source note could be edited, captions could be switched off and outside sharing was initially off. These were generated browser inputs and a desktop browser configured to lack capture. No test sent programme data to a model or social site.

When permission was withdrawn while the source note had focus, focus moved to the visible Request button. In the trial following a capture and stop, the document shrank from 1,909 to 1,504 pixels in a 900-pixel viewport. Its old scroll position of 986 exceeded the new maximum of 604. The exact-scroll-equality check failed. The browser settled at that new maximum and the focused Request button was visible. In a separate trial the viewer kept typing in chat. The focused input stayed at 132 pixels from the top and the document stayed at scroll position 443. The aggregate checker in that trial expected focus to move to Request, but the chat input correctly kept focus.

An independent design reviewer identified the earlier shortcut's immediate capture request and the need to expose the default caption choice before starting. The revised shortcut and the deliberate Start action were checked separately.

A separate local run enabled outside sharing for a fictional canvas only and left captions off. The host then withdrew permission during capture. The generated track ended, Request appeared, Stop and the settings disappeared, and the outside-sharing checkbox cleared. It was still off when the host approved the same viewer again. The member could still send chat. No file was exported.

Type checking and the build completed. All 2,001 standard tests and all 76 directory tests passed. The focused application regressions cover the approved shortcut, source-note validation on Start, loss of an idle grant and the absence of screen capture support.

During a local coordinator interruption, the additional sharer's generated capture track remained live, its coordinator socket had closed and the Stop button remained visible. Pressing Stop ended the track. After reconnection, Stop was hidden and the capture call count remained one. The browser resource audit passed.

## Verified public release

[PR #359](https://github.com/ezzye/same-end-mark-2/pull/359) merged as `a0a642a6`. Pages release `71c6578d` served `/app-eed88334c809d761.js` at [Same End](https://www.sameend.com/). All 38 public assets matched the staged manifest, the previous app remained accessible and the existing coordinator passed its configuration and origin checks. No service deployment was needed.

The host, capable viewer and viewer with the capture API deliberately removed all loaded the new public script. A new or pending guest saw the request controls. An approved guest used the feed shortcut, saw the settings heading receive focus, edited the note and switched off captions. Export was off by default. The host's separate source settings remained available. After withdrawal the guest's source settings disappeared and focus returned to the visible Request button. The other viewer posted chat without a screen-sharing panel or shortcut. The viewer received a message and retained a draft. No public capture was requested. All three browser contexts closed, with no page errors and a passing resource audit.

This public trial used Chromium contexts on a Mac. The physical Pixel was on cellular but locked. Local generated-capture results cover stopping and withdrawal; this release check did not run a new physical-device recording or a family event.
