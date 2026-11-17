# ADR-075: Saved pictures can return with a peer

Date: 17 November 2026. Status: released and verified within the evidence scope below.

Still pictures from the room owner and authorised additional publishers are saved by the existing temporary-storage default. Primary and extra pictures retain their exact signed parent and source binding. They use the existing room-owned viewing store with a separately bounded 128-image / 6 MiB global allowance, plus existing per-page admission limits. Storage remains optional and deletion invalidates pending writes and fetches. No programme media is uploaded to the coordinator.

Additional-publisher images need fresh portable admission after page closure. `publisherStillIndex:1` negotiates separately paced primary and extra digest snapshots. A digest covers the entire signed still card and is bound to an immutable committed parent and publisher grant generation. Revoked, stale, conflicting and expired commitments cannot authorise a returning copy. Older clients continue using the earlier snapshots.

A returning holder can introduce the signed parent using a verified image alone; that never asserts possession of video. It supplies `source-retained-still/1` metadata and ordinary peer object bytes. Each object-serving decision checks at least one exact currently authorised association, including shared object hashes. Availability and local usability remain separate: a valid local picture can stay usable when the peer cache cannot hold it, without announcing a supplier.

Pictures use prefixed records in the existing version-two database to avoid blocking older tabs on a schema upgrade. An older app in the same room can discard these new picture records during its old audio-store cleanup; it cannot thereby gain or change authority. Reloading all Same End tabs avoids that mixed-version limitation. Rollback does not promise preservation of newly saved pictures.

Reattachment must repopulate the new peer engine before advertising availability. Idempotent refreshes do not repeat cache writes or announcement cycles. An extra-picture capability hello is answered once, allowing a late source context to negotiate without a message loop. Retained-picture history leaves reserved queue capacity for conversation.

No playback starts on arrival, restoration or reconnection. No wording or editorial-generation policy changes are part of this release. The existing capped OpenAI caption/selection routing and prepaid DeepSeek Editor/fallback routing are preserved. Evidence and limitations are recorded in [the saved-picture verification record](../verification/returned-images-20261117.md).
