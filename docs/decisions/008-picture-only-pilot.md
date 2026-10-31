# 008 — Explicit picture-only capture in the pilot

Date: 31 October 2026. Status: implemented extension, local adversarial gate passed; release qualification remains separate.

This extends [ADR 007](007-family-pilot.md) under the owner's staged robustness and feature-parity programme. A browser capture with live video and no initial audio track may publish a labelled picture-only H.264/fMP4 cast. It creates no artificial sound clock or audio encoder. A selected audio track that has ended still fails; quiet audio is not reclassified as missing audio. Later additions require a new cast to change the selected profile.

The original `semk2-pilot/1` descriptor grammar already carries an explicit `video/mp4` codec declaration and does not require an AAC codec. This extension changes source capability and UI behavior, not descriptor keys, signing, object uniqueness, media transport or replay policy. The existing `muxed` identifier denotes the one MP4 container timeline, whether it contains video alone or video with audio. Independent audio objects, sequences, priorities or a second timeline require a new explicit protocol/profile decision; they must not be smuggled into this extension.

Source notices use the frozen initial track selection. Viewer notices use only accepted source-signed initialization metadata after signature, sequence, epoch and MIME-support checks. Known H.264-only declarations are labelled without shared sound, H.264/AAC declarations include a sound track, and unrecognised declarations stay unknown. These are profile declarations, separate from decoded or physically audible output.

Encoding selection and consent ownership have separate lifetimes. The app stops all initially granted, event-observed and currently present capture tracks on release, including initially granted tracks removed from the mutable returned stream. The lower-level publisher still leaves caller-owned tracks to its caller. The exact script-mutation observation limit and retained negative probe are documented in [soundless capture](../soundless-capture-2026-11-01.md).

Qualification requires actual generated browser capture, video-only MP4 inspection, native peer forwarding/rendered output, bounded healthy intervals, pause/rejoin and final drain, capture/cancellation faults and the unchanged A/V regression gates. Public-service picture-only and A/V smoke results are recorded separately. Picture-only success is never counted as A/V or physical-device sound acceptance. No CDN, HTTP programme-media origin, native client or DRM workaround is introduced.
