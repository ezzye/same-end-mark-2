# Keeping key clips on the sharing laptop

On 16 November 2026 we compared the existing host with a candidate that keeps a completed clip longer when a standing Editor post marks the matching passage as important. The preference applies to the clip and its smaller video copy on the primary sharer. It stays within the existing room lifetime, memory, storage and card limits. Current playback and transfers retain their existing protection. When every eligible clip has equal priority, older clips can still make way for new ones.

## Browser comparison

The check uses generated H.264 video, a signed fictional transcript, a signed Editor post and signed clip times. The production matcher decides which clip qualifies. In a controlled Chrome page two WebRTC peers exchange the clip using the normal object protocol. No external provider was called.

- The original implementation displaced the earlier important clip in the initial card-churn check. A second comparison on the original implementation failed earlier when a new signed clip position could not be saved after 64 cards. The independent review identified that the persistent post index had stopped making room.
- The first candidate run of the signed fixture rejected malformed sample editorial input. The fixture was corrected to use the production contract before the baseline and candidate were compared.
- After 64 routine cards, one important clip and 66 further routine cards, the candidate retained 64 cards and 4,002,560 bytes on disk. The key clip and the latest routine material survived reopening the store. The key clip restored its signed 10–12 second position. A fresh peer fetched 61,746 bytes and the selected video decoded 11 frames at 320 × 180. All owned browser resources closed.
- Separate unit checks apply eviction pressure at the memory and disk byte limits, withdraw the preference, preserve in-use media and cover atomic replacement of a displaced saved post. A failed replacement keeps the prior saved post and its context.
- The optional persistence of the clip bytes depends on browser storage. The preference depends on available signed editorial evidence. Reopening and playing remembered bytes was exercised. Maintaining the same editorial prioritisation through another round of evictions after a full host restart remains open.

## Repeat

Use the owned-browser runner in `apps/family-pilot/checks/preferred-retention-native-browser.mjs` with the generated media checked in alongside it. Record the fixture and resource reports separately. The change does not select new camera cuts, change the programme timeline, or measure real-event editorial accuracy. Physical production checks are recorded separately from the controlled comparison.
