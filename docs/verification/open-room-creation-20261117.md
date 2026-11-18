# Ordinary room creation

The old public coordinator allowed three creations per address in ten minutes and 100 public creations across the site per UTC day. Its daily record reached exactly 100 on 17 November. Removing those counters unblocked both homepage creation paths. Historical counter rows can expire naturally.

New rooms use an independently allocated 128-bit identifier and a conditional write. No global room slot or frequency counter participates in ordinary creation. The original prefixed invitations still resolve to their existing records and the private description-pilot slots remain separate. The eight-person participant limit applies within each room.

The directory uses a keys-only index for newly listed rooms. It rechecks each room against the current record before returning any listing or invitation. The old slots remain visible to existing hosts who chose to list. New listings may take time to appear. Individual room links continue to work during that interval. An unlisted room is absent from the public index. The index contains room references only.

Stage the index on the existing table, wait for its ACTIVE status, give the coordinator permission to query that index and install the Editor that accepts both room ID formats, then switch room creation. After standalone IDs exist, a rollback must retain read support for both ID formats. Verify ordinary homepage creation and an opt-in listing and withdrawal on the deployed coordinator. Payload size, real database capacity and the number of people in a single room are separate from creation quotas.

## Observed release checks

PR #408 removed the two time-based public creation counters. With the previous UTC-day counter still at 100, both ordinary homepage actions returned HTTP 201 and opened private, unlisted host rooms. Mac Chrome's Share a tab check used a generated canvas capture at the browser picker boundary. The initial run could not change a collapsed option, and a later click timed out before its result was recorded. Each action subsequently passed. The daily count remained at 100 after the successful admissions. All 2,263 local checks passed on the packaged assets.

PR #409 removed the ordinary room slot pool. All 2,270 local checks passed, including 105 same-day creations and 40 concurrent started rooms. The cloud-hosted GitHub runner did not start due to its account billing restriction. The public website manifest matched the locally prepared build, and all 38 advertised assets matched their published digests.

The production table's listing index became active before the updated Editor was installed. The room-creation switch followed. Both deployed Lambda packages matched the candidate's SHA-256 and the stack's existing physical identities were preserved. Production source was `3f6fc92a2d1e`, and the Pages assets still matched `8ff5d88b7308`.

A private link was collected from a running host on the old version before cutover. Its holder joined after cutover and received a welcome. A new-format room started unlisted. After the real host listed it, a visitor discovered the entry and received a welcome using its listing link. Withdrawing the listing removed it from discovery and invalidated that link for further admissions. The temporary listing was removed and the test credentials discarded.

In a second live unlisted room, two independent Chrome contexts on a Mac used the released website and coordinator. The host fixture signed and published a generated five-second clip. The viewer used Get and Play, decoded moving video and audio, and verified the exact media bytes. Both dashboards received the moving-picture result. Playback had not started before the viewer pressed Play. The test browser and viewer context closed cleanly. This was a same-Mac test. The separate physical Pixel attempt stopped at the locked-screen check.

A separate authenticated request with signed, fictional commentary in a new-format room received a nonempty response from DeepSeek. That check covers room lookup and access to the Editor. The [real football editorial review](decisive-football-editor-20261117.md) separately addresses the quality of the writing.

## New ordinary-room IDs on a physical Pixel

A Mac started an unlisted room using the deployed coordinator after PR #409. With Wi-Fi switched off, a physical Pixel opened the verified production homepage on 5G, pasted the invitation and joined. Its Chrome viewer requested a generated five-second clip and tapped Play. The receiver verified all 605,367 bytes. Playback advanced from 0.32 to 1.33 seconds, the frame count rose from 11 to 34 and decoded audio bytes rose from 10,331 to 21,963 while unmuted. Both peers recorded moving picture and the viewer did not autoplay. The test tab and its ADB forward were removed and the network check still showed cellular at the end. This run establishes deliberate playback and audio decoding for this clip and connection. It does not establish audible speaker output, native tab capture, playback to the end or match-long stability.

The first browser launch used a mismatched executable version and stopped before the room test. A run with the pinned executable then timed out after the phone touched Join. The successful diagnostic run waited for the button handler and recorded trusted touch events. The control was enabled when measured, so the earlier timeout has no confirmed cause.

At 01:45 UTC on 18 November, four consecutive requests from the same Mac network created four unlisted rooms using the production homepage's coordinator and room profile. All four returned HTTP 201. This exercised the public creation endpoint. The two homepage button checks are recorded above.

At 05:29 UTC on 18 November, a fresh production check from one network started four distinct rooms consecutively with the normal homepage room profile. Each returned HTTP 201, and all four were absent from the public directory. Independent review confirmed the current ordinary coordinator bypasses the historical creation counters and slot pool.

At 07:02 UTC on 18 November, **Share a tab** and **Start without a tab** each created a private, unlisted room on the public site (HTTP 201). Each ran in a fresh Mac Chrome profile against Pages release `040cd55e`. The tab-sharing check used a generated picture. For the room started without a tab, a separate browser context joined with the private invitation and established a chat connection. Both runs closed cleanly. One earlier attempt stopped before creation when the Pages bundle changed during the check. A combined run opened a room and admitted the viewer, then the browser resource guard stopped the second case before its admission request.
