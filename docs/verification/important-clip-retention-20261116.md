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

## Public release and physical phone

Source PR [#338](https://github.com/ezzye/same-end-mark-2/pull/338), merged source `f8c0f621`, website commit `388c8689`. The app at www.sameend.com had SHA-256 `9bd2db7b0e22c13a74616eefa794a45d7fdd01a41e4842cddaf61038cba636a2`. Public readback matched all 38 assets, the previous versioned app and the coordinator capabilities. The source release passed 1,840 application and 76 directory checks.

A Mac running Chrome shared a generated moving picture and tone. A physical Pixel 10 Pro XL opened the normal public homepage, tapped the temporary listing, connected to the peer and chose Play when the clip appeared. Regular Chrome on the phone fetched the released app. Wi-Fi was off, the validated cellular route had no device-to-Mac reverse tunnel and the radio reported 5G non-standalone before and after playback. On the first check the phone decoded 12 frames at 640 × 360 and advanced 0.321 seconds. The temporary listing, capture, owned browser and test tab were cleaned up, and the prior phone preference and debugging forward configuration were restored.

A second attempt confirmed the app hash on the Mac and Pixel. It stopped before Play when the Mac test monitor could not obtain a paired process observation. Its last successful sample reported normal pressure and about 1.27 GB of summed process charges. The utility recorded incomplete measurements, so this attempt provides no sustained-playback result. The phone tab and debug forwarding were restored and a fresh directory read found no matching temporary listing.

In a third trial the phone joined and the clip became ready. After Get, the phone had not started playing by itself. The same guard stopped the run during the Play step. Both stopped runs recorded an owned updater-associated subprocess in zombie state. The preceding successful samples reported normal system memory pressure. The guard closed the owned browser and sampler, the Pixel preference and USB forwarding were restored and a fresh homepage directory read found neither temporary listing.

We then switched the Mac host to its previously qualified Chrome for Testing 156.0.8078.4, using the same resource monitor and regular Chrome on the Pixel. The guard passed its checks. On the first attempt the coordinator declined room creation. No phone tab or listing was created. That attempt omitted the status code. The coordinator implementation allows three public rooms per originating address per ten minutes, which fits the three preceding creations. The follow-up recorded HTTP status and waited for the normal window to reopen.

The first scheduled retry started from the report folder. The monitor required the application folder to verify its own inputs and exited before starting a browser or creating a room. We corrected the working directory and kept the same guard. The final run received HTTP 201. Both the Mac and the Pixel loaded the verified production app. No video started before Play. After the Pixel tapped Get and Play, it advanced 5.091 seconds into a 9.242-second generated clip, decoding 155 video frames at 640 × 360 and 20,535 bytes of audio. It was on validated 5G non-standalone before and after. The guard passed, the host capture stopped, and all seven cleanup checks passed, including removal of the public listing.

The controlled retention comparison exercises the 64-card condition. The physical production trial exercises delivery and playback of a fresh ordinary clip. The physical test used manual clip recording and disabled transcription and commentary on its generated tone. No listener confirmed speaker output. The [earlier 100-minute trial](mac-pixel-natural-renewal-20261116.md) used automatic transcription, DeepSeek and scoreboard reading and checked fresh posts and video after renewal on the preceding frontend.
