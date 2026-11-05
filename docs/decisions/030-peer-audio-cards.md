# ADR-030: Peer-delivered audio cards from recorded clips

Status: implemented; source and generated-media native gates passed. Deployment, physical devices and owner acceptance are separate gates.

## Experience

The sharer can include sound-only versions of new recorded clips. This choice is enabled by default and can be switched off. An eligible audio card appears in the same private stream as its parent, with its actual duration, approximate size, sharing time, availability and the sharer's caption or a separately labelled AI description of sampled speech. A listener chooses **Listen to clip** explicitly. Audio cards do not start or download automatically, and opening one does not implicitly retrieve the parent video.

The source derives the asset locally from the verified recorded clip's existing AAC-LC packets and remuxes them into an audio-only MP4. It does not capture the microphone, send the media to an AI provider, or use an HTTP media origin. It does not transcode the audio to a lower bitrate. Clips without a supported sound track, or whose extraction fails, can remain available as video without an audio card. The extractor processes one clip at a time and keeps only the newest waiting clip; the feature does not promise an audio card for every video.

## Trust and retention

The source signs a distinct audio-asset card bound to the room, source identity, parent clip ID and parent manifest hash. The asset cannot outlive its signed parent. Its descriptor identifies the audio-only AAC object and its size and hashes; it is not a transcript proof. The signature authenticates the sharer's stated binding and bytes. It does not by itself prove the sound's content or what the video depicts. The sender validates the audio-only container before publication; the receiver verifies the complete object and inspects it before playback.

At most 64 parent-bound audio metadata cards are held. Each audio asset is limited to 3 MiB. Payload bytes are held in the existing shared, bounded 64 MiB peer-engine cache, alongside other objects; this is not a whole-browser memory limit. The room's LRU policy allows both audio and video objects to be evicted under pressure. Audio has no separate persistent browser-storage copy and is not automatically regenerated after eviction. A card can remain visible without a local copy; a listener can obtain it only while a connected participant still has one. Availability messages are bounded, expiring last-known claims, not a guarantee of successful retrieval. Forwarding settings still control whether a participant serves its cached objects.

## Playback and recovery

One audio player and one video player share playback ownership. Selecting audio holds automatic video while listening. Pausing audio preserves the selected clip and offers an explicit resume; if autoplay is blocked, the user can press **Play this audio**. A manual video play choice stops audio before video takes ownership. The room can retain the selected audio intent across a same-room reconnect, while cancellation, expiry and leaving release the player and its object URL. A currently selected audio card protects its parent metadata during rollover; it does not pin the parent's video payload in the room's retained video budget.

## Evidence and limits

Focused source tests cover signed parent binding, invalid or changed metadata, bounded cache behavior, last-known availability, forwarding, cancellation, player ownership and pause/recovery logic. The packet-remux tests exercise the local audio container and timing. Fake media elements and container inspection do not establish audible playback. The final source regression run passed 897 component checks and 74 core checks; both mixed-metadata convergence gates passed. The strengthened app preference fixtures also passed all 27 checks. The nine-check native runner used genuine generated-tab capture: the viewer explicitly fetched only the audio object, decoded AAC with no video track, measured the known synthetic tone, advanced the audio element, preserved pause and exchanged playback ownership with video. A third participant, already joined, fetched the matching sound from a forwarding viewer after the source left. It does not establish joining a room after its host has left. All recorded native inputs remained unchanged and owned-browser cleanup passed. The public deployment gate is recorded separately; physical devices, physical speaker audibility, separate household networks and family acceptance remain unverified.

## Storage interaction correction, 5 November 2026

A later default-audio plus IndexedDB trial failed to create audio or pictures while video playback succeeded. A diagnostic run against the first deployed audio bundle recorded two `Another clip operation is in progress` rejections: automatic playback held the room's disk-read slot when the shared enrichment read tried to enter. These failed receipts remain separate from the initial audio-only acceptance.

Enrichment now queues behind the existing room operation, with a single bounded waiter, cancellation and context checks, and keeps the operation slot through manifest verification. The wait budget applies across repeated wake-ups. A separate native gate, `checks/audio-storage-browser.mjs`, checks actual IndexedDB bytes and current engine-cache hashes with both pictures and audio enabled. The older thirteen-check storage regression explicitly disables both derived-media producers so its total-cache-zero assertion still describes its tested configuration; it does not imply the whole cache is empty when sound or image copies are enabled. Fresh native and public results for the correction must be recorded separately.
