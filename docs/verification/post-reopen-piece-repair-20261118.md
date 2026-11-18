# Reopening a partially downloaded highlight after the sharer leaves

A viewer closes a room halfway through getting a six-second highlight. Another room member obtains a complete copy and the original sharer leaves. The first viewer returns using the same browser profile, joins with the same private link and chooses Get. The test compares two cases: all previously saved pieces are intact, or one of those pieces has a single changed byte.

## Matched browser trial

Three independent Chromium 156 contexts on one Mac used the ordinary room, saved-post, Get and Play paths, actual WebRTC and IndexedDB. A local test coordinator admitted members and a fixture provided signed generated video with a tone. Automatic preparation was disabled to isolate the user's Get. A controlled interruption left at least two complete media pieces on the receiver's disk. The test verified their bytes against the signed manifest, closed the page and confirmed the viewer had left. On reopening, it compared the durable rows before and after changing the chosen piece and checked the remaining supplier’s actual wire traffic.

| Client and saved pieces | Result after one Get |
| --- | --- |
| Previous public version, intact | Finished from the alternate holder and played on request. |
| Previous public version, one damaged piece | Failed. The alternate held the whole clip but received no request for that object. |
| Updated client, intact | Reused all seven saved pieces in the measured object. Requested only its missing pieces. |
| Updated client, one damaged piece | Reused six good pieces (98,304 bytes). Requested damaged index 0 and absent indexes 7 through 15. The alternate supplied every requested index. |

On the updated client the viewer made zero play calls before a deliberate press of Play. In the damaged case the player opened the original 657,558 bytes, decoded 20 frames by the first playback sample and showed changing pixels over the following quarter second. Speaker output was not reviewed. The earlier setup attempts exposed an out-of-scope variable, a memory-only completion check, insufficient initial traffic in one trial and a browser launch refusal. The completed matched runs each passed their resource and cleanup checks.

## Verification and scope

Fresh authenticated object metadata supplies the piece hashes. The receiver checks its local candidates, reuses those that match and fetches missing or damaged pieces within the same request. Network pieces and the assembled object still pass the existing integrity checks. Disk and network hash operations draw from the same bounded work queue. An independent critic identified a possible late hash completion after cancellation. Separate tests now cover cancellation followed by a mismatch or digest failure while another peer is waiting.

The old client failed the focused damaged-storage regression. The updated source passed type checking, the build and all 2,283 standard checks. GitHub's hosted job could not start because of an account billing restriction. Only the frontend changed. The trial requires a complete alternate copy and a returning viewer with valid access. It does not establish recovery after loss of all copies or a damaged-storage result on a physical phone.

## Running the local check

From `apps/family-pilot`, build the application and run `node checks/post-reopen-piece-repair-browser.mjs`. Set `PILOT_BROWSER` to an installed Chrome executable, `PILOT_VERSION` to its exact version, and `PILOT_REPORT` to a new absolute filename in a private directory (mode 0700). The Mac needs FFmpeg with H.264 and AAC encoding on its path. Both storage cases run by default. The harness starts a loopback coordinator and an owned browser profile, records wire requests and verifies the played bytes.

## Public release

[PR #415](https://github.com/ezzye/same-end-mark-2/pull/415) merged at `6da2c38a8b9d`. The [Pages release](https://github.com/ezzye/same-end/commit/362254276e9ef982ab579d7292494e432dcd1111) changed the homepage, fingerprinted application and manifest. All 39 assets matched, the previous fingerprint was available and the live coordinator checks passed.

In a fresh unlisted room on the public homepage, one Mac Chrome context recorded a synthetic short clip with the manual recording controls. A second context joined through the private link, received 88,579 bytes on its object channels, remained paused until Play and then decoded 12 frames at 640 × 360. The public source used generated silence. The damaged-disk and supplier-departure tests above ran against the same application bundle on a local coordinator.

The committed local browser check was run again on the published application bytes. Both cases passed and its final resource and cleanup audit passed.

## Choosing a file after reopening

When a browser closes during a download it can retain pieces of one signed copy of a highlight. On return, Automatic and Use less data compare how many bytes each reachable, compatible copy would still need. A complete local copy can play immediately. Explicit Best available picture retains its quality preference, subject to the existing data-saver and audio constraints. The saved-byte estimate influences which file to request. Before using any saved piece, the receiver verifies it against the selected file’s current metadata. The normal bandwidth check still uses the encoded bitrate.

Four isolated Chrome contexts on one Mac exercised the following case. A host published an eight-second generated video and its browser-produced smaller copy. The receiver began getting the smaller copy, persisted three ranges totalling 34,867 bytes, and closed the page. The original host also disconnected. The receiver reopened the room in the same browser profile at 1280×850 with automatic preparation off. Two remaining peers separately offered the complete original and the complete smaller copy. The target was one deliberate Get to ready within 40 seconds, zero repeat requests for verified ranges, and deliberate Play of the exact file within 120 seconds of the initial Get. The test used real peer transfers and browser storage.

| Matched test | File played | Payload received after reopening | Get to ready |
| --- | --- | ---: | ---: |
| Public frontend `234b77a6f684f34c` | Original, 640×360 | 819,190 bytes in 53 ranges | 9.821 s |
| Candidate frontend `5e9223774fcf3132` | Smaller, 320×180 | 220,185 bytes in 17 ranges | 2.934 s |

The candidate requested exactly the missing ranges from the smaller-copy holder and made no request for the original. The played blob matched the verified 252,953-byte copy. Decoded frames advanced from 8 to 16 after Play. Payload above includes the selected manifest and media and excludes network overhead. The initial public test with only the smaller copy available also passed. An earlier two-holder setup attempt timed out before choosing a file. The matched runs disabled optional cloud preparation and passed the browser resource and cleanup checks. These trials cover full page closure with retained browser storage. Physical-device, separate-network, speaker and full-match observations require separate evidence.

[PR #437](https://github.com/ezzye/same-end-mark-2/pull/437) merged at `97327448509e`. The [Pages release](https://github.com/ezzye/same-end/commit/8b76d5203884cb4d1d193706c1114ac4f7d2b16b) updated the frontend. All 39 published assets matched the staged hashes. A fresh trial against the published site then repeated the two-holder close-and-reopen case. The viewer finished the signed smaller file in 2.847 seconds after Get, fetched exactly the 17 missing ranges, and played the matching 252,953-byte file on request. The browser resource and cleanup checks passed. The local suites passed 2,405 application and 75 directory tests. The hosted GitHub job did not start because of its account billing restriction.

## Playing the repaired file to the end

The three-peer regression now follows the repaired clip beyond its first moving frames. During the native end event it records the post identity, playback range, position and frame count before Same End clears the player. It also checks for unexpected native starts and play requests in the next three seconds.

On 18 November, both the intact-partial and damaged-partial cases passed on Mac Chromium. After the original source left, the returning viewer used one Get and one Play per case. Each played the matching 657,558-byte file in one range from 0 to 6.021 seconds, decoded 180 frames and stayed stopped for the observation period. The browser guard and cleanup passed. These two cases used generated material and a local coordinator.
