# Returning to a saved video post on cellular

On 18 November, the Mac opened an unlisted room on sameend.com and offered signed generated video. A physical Pixel 10 Pro XL joined on cellular. Wi-Fi was off and the selected UDP peer path matched its cellular interface. In these trials, a viewer temporarily enabled local copies in the ordinary room settings. The trials used a scoped link prepared from the post. No post was published to a social site.

The acceptance check required a complete indexed file with the expected digest, a real pause between one and three seconds, closure of the actual Chrome tab, and a fresh tab admitted to the same selected post. The returning page had to make zero native playback attempts or peer media requests before a tap during a three-second observation. One tap then had to play the exact saved file within 0.75 seconds of its bookmark and show at least five advancing frames without requesting its media from a peer.

## Single-copy control

The live frontend beginning `fa9a8570` passed with a single saved 960 × 540 medium file. The Pixel paused at 1.597 seconds and resumed at 1.606 seconds after reopening, with five advancing frames. The 924,900-byte file matched the fixture. The Mac still offered a remote tiny copy. The Pixel made zero new video range requests.

Two earlier attempts stopped in the harness, first at a premature disk assertion and then while opening a blank Chrome target. The completed run opened the regular homepage in a fresh target and navigated to the exact generated post link. Both the initial page and the new page used the production frontend.

## Two complete copies

On the same build, the Pixel saved a 320 × 180 tiny file with Less data and a 1280 × 720 original with Best picture. The original was paused at 1.772 seconds. The viewer switched to Automatic and closed the tab with both files verified in IndexedDB. Reopening selected the right signed post and waited for a tap. One tap chose the tiny file and started at 0.007 seconds, with zero peer requests. The result missed the required playback position by 1.765 seconds despite the original file and its bookmark both surviving.

An earlier attempt at this two-copy setup stopped before the first original finished downloading on cellular. During that setup there was no opportunity to test the reopen gate. The repeated run kept the same post, pause, file-identity, data-transfer and return criteria.

## Playback change and coverage

After a deliberate Play in Automatic quality, the viewer looks for the signed, complete local rendition carrying the latest applicable pause position for that post. A newer playback choice can cancel the pending Play. Choosing Best picture or Less data still uses that preference. Finishing a video retires older observed pause positions for its other sizes. The storage update preserves a sibling position that another tab has changed in the meantime.

The independent reviewer identified the multiple-size failure, a race with loading the bookmark and an already pending transfer. The revised viewer passed 250 focused viewer, playback authority, recovery and reconnect cases. The app waits up to 1.5 seconds for bookmarks to load. If storage is still unresponsive, a tap can use the ordinary rendition choice and that rendition’s position.

## Candidate on the physical Pixel

The test delivered the candidate HTML and app only inside test-owned browser tabs, while using the real coordinator and direct cellular peer path. The 212,106-byte tiny copy and the 1,841,039-byte original were both retained. Reopening the actual tab with the selected-post link in Automatic quality resumed the original at 1.547 seconds after a pause at 1.536 seconds. Three seconds before the tap had no playback calls, playback events, video range requests or media payload. One tap produced one native play call. Six distinct frame timestamps were presented and the frame counter advanced by five, with zero additional media requests or payload. The played blob matched the entire original file by SHA-256. The trial revoked the link, cleared the test's stored media and bookmark, and restored the phone and browser state.

The application passed 2,450 automated tests, the directory passed 75 tests, and the locally executed Mac browser composer suite passed all 11 cases. Source [PR #468](https://github.com/ezzye/same-end-mark-2/pull/468) merged at `4ad671e9`. Its Pages release is `fa994a05` and its application fingerprint begins `2ffcca79f254eecf`.

The first attempt with the deployed app fetched and verified the tiny copy. The selected peer-path measurement after transfer no longer showed enough bytes to prove which route carried the file. The test stopped before pausing or reopening the video. Its storage, device and browser cleanup passed.

## Public repeat

On the public site the Pixel paused the original at 1.772 seconds, closed its tab and reopened the same post. Both saved copies were present. The phone waited for a tap and then resumed the original at 1.784 seconds, within 12 milliseconds of the bookmark. The played file matched the 1,841,039-byte original. The browser presented 7 distinct frame timestamps with zero new peer video requests and zero video bytes downloaded on return.

The repeat used the deployed HTML and JavaScript on the phone. The Mac published generated assets into an unlisted test room. All 39 public assets matched the release manifest. The source and previous frontend fingerprint remained accessible. The test revoked its post link and removed its local data. This playback check sampled moving frames after deliberate Play. It did not test full-match viewing, iPhone restart or recovery from unreadable storage.
