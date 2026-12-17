# ADR-147 · Another recording of the play

17 December 2026. This extends [the action before the score change](143-match-action-and-background-entry.md) and [the checks on the finish](146-keeping-the-finish.md).

## What happened

Two laptops saw the goal in the match. On two long runs the host could not verify a clip for the third goal. On a shorter run the same goal was playable from a saved post after sharing stopped. Shifting a valid recording to a later position did not reproduce the failure. A broken picture timestamp during the shot did. We do not have the original rejected packets, so their cause remains open.

A second problem appeared with a delayed scoreboard. The numeric reader could post a celebration while the score vote was still looking for the shot. The same event could then have two videos with only one showing the goal.

## Where to start

For a confirmed score change with football score tracking on, try to retain 29 seconds before the first changed reading with four more seconds of approach and two after the change. This leaves room for fragment alignment. Keep the earlier selection rules if there is no continuous safe window for that move. Do not wait for extra footage to try the longer rewind. Continue to require both observed scores for a numeric caption. Check later votes against the footage actually posted, the transition and the time of the play.

## A second chance to save a goal

A host sharing a tab can already have two encoders. One records clips and the other supplies the room picture. Measure the second encoder’s own media origin when it starts. The normal recording still gets the first attempt. Prefer trimming a known bad edge when that preserves the action. A timing fault inside the move warrants trying the room picture immediately. This does not start an encoder or ask a peer for a copy.

Only use fragments the host still holds from this selection and signed stream. Check the generation and codec identity before reading and again before publication. Translate the play using both clock bounds. Require continuity, respect advert exclusions, protect the whole interval and keep up to four seconds on each side that the original cut provided. A cache read cannot extend a fragment’s lifetime or change delivery order. The two encodings stay separate. A replacement has no position or audio alignment on the rejected recording.

The controller can try at most three exports including the first. Start a retry within 15 seconds and require the job to remain current within 30 seconds. Retain the 3 MiB input, 39-second selection, 40-second export and 6 MiB retained payload limits. The last figure excludes the encoder, the existing live cache and temporary work inside the remuxer. One published video uses one allowance. A rejected export uses none.

If both pictures fail, leave the live stream alone and explain the check to the host without showing private diagnostic text. The limited, labelled picture-only recovery from ADR-146 remains available for a proven sound timing problem. A rejected picture cannot be passed off as a sound error.

## Names in the report

A player can supply a cross without scoring. Check individual scoring and personal-statistic claims in the title and text. A separate, cited, unambiguous finish can support a name. A question, an offside call or a shared surname cannot establish the scorer on its own.

See the [recording comparison and viewer checks](../verification/live-goal-copy-20261217.md).
