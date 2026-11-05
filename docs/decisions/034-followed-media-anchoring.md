# ADR-034: Anchor the stream while following playing media

Status: implemented with local component and full-app evidence; release receipts record deployment and public verification separately.

## Problem and decision

The first public thirty-second-clip cadence run failed after replay. The next video decoded, advanced and was unmuted, but remained above the phone-sized viewport. The original and replay reached trusted natural end events. This was a visibility failure, not evidence of a failed peer transfer or decoder.

Diagnostic runs reproduced the failure. The first trace lost the critical interval to mutation overflow; a second retained all instrumented scroll calls but did not identify a direct scroll initiator. Disabling browser anchoring on the test viewer's session panel allowed the replay and subsequent clips to stay visible. The second clip arrived about two seconds before replay ended. This supports an anchoring interaction in that setup, without establishing the exact browser mechanism or universal behavior.

Do not disable anchoring permanently. A small shared owner tracks whether either media stage is following selected, ready, playing, non-ended, non-errored media. Only then does the session panel receive the `media-following` class. The CSS rule suppresses browser anchoring while the application owns that presentation position.

The existing following rules remain authoritative. Wheel, touch, navigation keys, reading focus and unclassified scrolling can stop following. Pause, end, error, parking and clearing release ownership. Typing temporarily suspends anchoring suppression without redefining the viewer's existing follow intent. An idle audio stage cannot clear an active video owner's state. Event callbacks derive the current state instead of restoring a captured old selection. No unconditional follow reset, new viewing mode, media transport or privacy change is introduced.

## Verification and limits

The component suite passed 1,121 checks, with 74 service checks and TypeScript/build validation. The focused stage/owner tests include errors and late play events. One initial browser-fixture setup was rejected because its private output directory was not secured; that failed attempt remains separate, and the existing ownership helper was not weakened.

Fourteen native component geometry cases passed with unchanged inputs and verified cleanup. Browser-generated wheel, keyboard and jump actions, visible-reader position, focused inputs and content insertion were checked. Touch and unclassified assistive-like movement were labelled simulations. The fixture used short generated WebM and a scripted selection handoff; it is not full-app P2P evidence.

A fresh uninstrumented full-app local run passed all eight cadence, sound, replay, pause and cleanup checks with generated media and explicit transcription/AI opt-out. The next two thirty-second clips were visible, unmuted and advancing with decoded tone. A separate automatic-default run passed thirteen checks with real local speech recognition, transcript and media cards, deterministic fixture commentary, one capture and no early model preparation. Its 30.044-second clip had a matching 30.024-second audio asset and changing visible pixels beyond twenty-four seconds. These runs retained 1,999 frozen inputs; this decision and index entry were added afterward as documentation only.

The failed original public run and both inconclusive diagnostic traces remain failed. The successful anchoring intervention remains diagnostic, not a relabelled release pass. Fresh public verification, physical devices and assistive technology remain separate. Full-match resource stability, live DeepSeek quality and transcript accuracy are not established here. More pictures, longer text cards and editorial direction remain separate work.

Reader navigation temporarily narrows native anchoring to the visible reading card by excluding siblings along its path to the session panel. This lets the browser preserve the card through later reflows even if the composer remains focused. Editing or focusing again, Latest, and clearing the timeline release the reader preference. This separate class does not change the media-following owners; either reason can suppress native anchoring.
