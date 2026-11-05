# ADR-033: Longer regular match moments

Status: implemented and locally verified; publication and family acceptance are separate evidence.

## Decision

The owner reported that video, audio and text cards needed more context, more pictures and an editorial director. This first slice changes only regular video and its audio version. The regular recording target is now thirty seconds, replacing the ten-second target in ADR-028/029. It does not introduce a second viewing mode.

The continuous selector requires a contiguous window of roughly thirty seconds. A fallback recording uses the same target. Actual exported duration remains independently checked; a shorter completed result is labelled partial. A first complete clip will ordinarily require around thirty to forty seconds plus transfer time. This is an estimate, not a startup guarantee. A speech-event candidate may contain partial earlier footage.

The sixty-second baseline cadence, six publication attempts per rolling five minutes, forty-second event maximum, three-MiB continuous selection/export bounds and six-MiB logical draft retention remain. The fallback draft also enforces the three-MiB limit with manifest headroom before accepting another fragment. These limits do not measure total browser memory. Audio extraction retains the parent's available audio span; silence is preserved rather than filled.

An incomplete recording continues waiting. A size or continuity refusal produces a deduplicated explanation and retries as new footage arrives. It does not bypass byte limits or fabricate missing footage to meet the duration target. Viewer bandwidth admission, manual choice, pause intent, P2P delivery and optional storage are unchanged.

## Verification

The focused checks include the production thirty-second selector and fallback, gaps, oversized input, actual export limits, partial output, cancellation, a held publication during fallback and logical retention. Older short-schedule controller simulations are explicitly labelled; they are not production-duration evidence. A real synthetic thirty-second AVC/AAC remux and matching audio extraction passed. The shared component suite includes the production-duration regressions: 1,114 component and 74 service checks passed.

One owned-browser test used a generated tab with sound, real capture, P2P, local speech recognition and a deterministic local text provider. All thirteen checks passed with no errors and verified cleanup. It observed a 30.022-second declared clip, 30.042-second decoded video at 640 by 360, and a matching 30.001-second audio asset. The same visible unmuted player advanced with changing pixels beyond twenty-four seconds. Trusted-sound waveform evidence was observed separately; continuous speaker audibility is not established. All 1,994 frozen inputs were unchanged during that run. This decision and its index entry were added afterward as documentation only.

This does not qualify a full match, older devices, separate family networks, live DeepSeek quality or the owner's football experience. The earlier long-session resource failure remains failed. More images, longer transcript/commentary presentation and coordinated editorial direction remain separate work.
