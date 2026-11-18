# Writing a caption for a shared highlight

## What a member could share

Two Chrome peers exchanged a generated video in a local room. The host recorded a generated moving picture and entered the exact caption format an automatic sound cue produces. The app signed and transferred the clip through its ordinary media path. This tested the receiver’s Share behaviour on a known input. The Share dialog on the receiving peer offered “Recorded moment · about 2026-11-17T12:00:00Z · Audio suggests a possible moment” as its editable caption. Preparing and copying it sent the same text to the clipboard with the sharer's credit and room link. The text described how a recording started and gave the reader no account of the action.

With the change, the same clip opens Share with an empty Caption field. Preparing without words focuses that field and asks the member to describe the moment. The verifier checked that this requests neither a room link nor file bytes. Once the member entered a caption, the preview and copy contained their words, the existing media credit and one link to the selected post. The clip downloaded as an MP4. Its bytes matched the file passed to the intercepted native sharing API. This did not send anything to a social service.

Three further two-peer browser cases exercised a human caption, a signed score change and an automatic clip with a sharer's note. Each kept its readable text. The note-only clip could be shared immediately. In the metadata-only case the receiver registered no playback before the deliberate Play and then presented 21 frames in the measured sample. These runs used generated footage on one Mac. The physical-phone speaker check belongs to the [retained football highlight](retained-highlight-cellular-20261118.md).

The selection uses the existing recogniser for known automatic caption formats. An intentionally typed caption identical to that format has the same representation. Ordinary manual captions, including sentences beginning with “Recorded moment”, keep their words. The origin line follows [the room writing decision](../decisions/069-the-rooms-writing-without-labels.md). If an optional clip caption arrives or is withdrawn, preparation checks its source again and preserves the member's draft.

## Public room check

[PR 460](https://github.com/ezzye/same-end-mark-2/pull/460) merged as `45dcdf3dbcd1f6f40a6118643ff2b1d5950076a5`. The [published frontend](https://github.com/ezzye/same-end/commit/fcf9a636db827850efffb9bd19f309ff868ba6e9) served the expected 39 assets and retained the previous app bundle. The coordinator capabilities were read back. This change needed only the frontend.

Two Chrome contexts on one Mac joined a fresh unlisted room on the released app. The host recorded the generated moving picture with the cue-shaped caption. A receiver with source permission opened Share. The initial empty field received focus after Prepare, with the instruction visible. The receiver supplied a description and the app offered the exact copy payload, a working 125,202-byte MP4 download and one link to the selected highlight. The final text weighed 127 of 280 characters on the public URL. The loopback test had shown 375 because its local address was counted differently. The test intercepted the clipboard API and forced the browser’s download fallback. Nobody posted to a social site.

Preparing and downloading made zero player start calls. After one deliberate Play the clip presented 22 frames in 0.58 seconds. The link was revoked, both participants left and the room remained unlisted. This production check used a synthetic picture and a deliberately supplied automatic-format caption. Physical 5G playback and the owner’s speaker confirmation are documented separately.

## Speech recognition comparison

We also tried moving the two ten-second speech samples around their midpoint to quieter boundaries, by up to 1.5 seconds in either direction. The baseline and candidate used the same shipped tiny English recogniser, PCM source and production caption selector. Twenty-two offline proof objects verified against the supplied sample times and rejected a one-millisecond endpoint change. The part of the saved Spain–England footage used to reproduce the earlier browser caption was reconstructed with estimated capture timing.

On that passage the baseline changed a record of scoring in seven consecutive away games into “scoring 7 straightaway”. The shifted pair lost the record and produced “The first in the plan.” A second excerpt of the same goal produced garbled wording where the baseline had offered none. The four other excerpts had no room for the tested shift and gave identical results. Only one distinct event was long enough to exercise the change.

An independent Editor read the two sets blind against existing event references. Neither gave a reliable account of the goal. This was a reading assessment. Nobody listened to or watched these comparative recognition outputs. The sampling change was rejected. The next recognition comparison needs independent longer passages on which the alternatives can actually differ.

## A larger English recogniser on the same audio

A second comparison used the fixed sample boundaries in all six cases. The 12 PCM inputs matched byte for byte. The locally retained base.en q5_1 weights used the same WASM inference engine as the shipped tiny.en q5_1 weights. Both sets of output went through the same caption selection rules. The alternative was evaluated offline. Its output did not enter a room.

The blind Editor could recognise the keeper’s save more clearly with base.en. On the earlier England goal, its “score in 7 straight away” still lost the word “games”, leaving the statistic incomplete. Both models omitted the goal in the overlapping second excerpt. On the advert excerpt base.en produced recognisable commercial copy that would pass the isolated caption selector. Tiny.en had supplied no caption there. This comparison did not exercise the separate programme-level ad suppression flow.

| Fixed-sample trial | tiny.en | base.en |
| --- | ---: | ---: |
| Median inference per submitted window | 4.50 s | 10.37 s |
| Total inference over 12 windows | 58.67 s | 143.18 s |
| Longest window inference | 8.86 s | 28.04 s |

The measurements came from sequential Node runs on this Mac. They describe local inference cost. End-to-end browser latency and whole-match quality still need their own trials. No model or sampling change was released.
