# ADR-148 · Keeping the play when the scoreboard flickers

17 December 2026. Extends [the scoreboard watch](131-commentary-goal-reading.md), [the small scoreboard](144-background-host-and-score-panels.md) and [the second recording](147-another-recording-of-the-play.md).

## When three votes can still lose a goal

An alternating set of readings can settle a new score even though the most recent old score came after the first vote for the new one. Previously both sides of the change were then given the same time. The recorder rejected this empty interval. The watch had already advanced its baseline, so later correct readings could not recover the clip.

Keep the three votes out of five, but bracket the change with the last unchanged picture and the first supporting picture after it. Use these same ordered observations to check for an advancing clock on either side of a forward seek. A single return to the old score within ten seconds of a possible one-goal change invites a quick follow-up.

For a mixed vote spanning at most 18 seconds between its first supporting frame and the new bracket, use that first frame to search for the earlier camera cut. Without stronger evidence, aim ten seconds before the first vote, keeping an allowance for the reaction. An independently located goal call still takes priority. Do not rewind the search to a stale vote from another passage. The original limits on recording time, bytes, checks, advertising, duplicates and publication all remain in force.

## Recognition and evidence

When a total is too far off centre to isolate, retry its shape in a slightly wider cell on the same side of the midpoint. Require clear margins and the same independent match against the digit shapes. Both totals must still agree with a complete, high-confidence reading. No new image is captured, no second vote is awarded and nothing about a shape vote is turned into a score report.

The host can see how many scoreboard suggestions were made and how many the recorder accepted for checking. These counts belong to the current programme source. The only evidence of successful publication is the corresponding post. To confirm its contents, play it and check the approach, the shot and the reaction.

## Post details on a busy browser

The local post limit spans rooms. At the limit, a new insertion can reclaim expired post details from a room that will never be reopened. Verify the old card's signature, binding, version and expiry before removing it, inside the same transaction as the new write. Preserve other rooms' live posts, unrecognised data and separate media stores. Keep both the 64-post room limit and the 256-post device limit. Tell the host when this limit prevented a write.

The [test notes](../verification/intermittent-score-video-20261217.md) distinguish these local reproductions from an observed miss on two computers.

## Keep sub-frame timing in the recording

In a later incident the host announced a potential goal and rejected both copies of the play. The original fragments were unavailable, so the precise cause of that failure remains unknown. In a controlled replay a half-frame offset between sound and picture exposed a rounding problem. The recording sampled at 25 frames per second also stored times in whole frame ticks. A tiny shift across a rounding boundary could make intact footage appear discontinuous.

Keep the sampling timer. For the separate recording of a continuously shared tab, use the muxer's fine clock and prepare the encoder with the corresponding settings. Leave the separate live path, native frame sampling, file playback and draft path alone. Continue to reject an invalid timeline. Distinguish a gap or overlap from a reversal, a long frame and an issue with the last boundary when the host sees a refusal. Describe the second attempt independently.

## A save and a goal are separate claims

In the same match a post described an equaliser over a save and corner. Require an affirmative result in the cited passage and its signed context before publishing a football equaliser. The live desk needs evidence from the current play. Give the writer one chance to report what did happen. Withhold a repeated unsupported claim, including an urgent one. Preserve the independent video of the save.

A rebound can provide a fresh call after a save. A question about the rebound is insufficient. Respect an unresolved flag in the preceding commentary window. Allow a clear cited ruling or a fresh attack outside that window. Keep the full signed utterance for a clip caption that implies the teams are level. These English cues can still miss unusual phrasing. A suggested clip is always distinct from a confirmed result.
