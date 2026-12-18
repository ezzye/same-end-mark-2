# Listed room search and first visits

18 December 2026 · [Search decision](../decisions/151-listed-room-search.md) · [First visit](../decisions/150-first-visit.md) · [Edge experiment](../edge-room-keeping.md)

## Local browser checks

The tests use disposable local coordinators and synthetic room names, posts and media. No public listing is needed to run them.

| Check under `apps/family-pilot/checks` | Evidence |
| --- | --- |
| `room-search-browser.mjs` | Passed in Chrome, WebKit and Firefox. A profile owning a private room finds only the listed room. Four widths from 320 to 1280 px. Title, host and description match across case and accents. The request sends no search term, cookie, candidate ID or referrer. |
| Same search check | A stranger and the private owner get the same generic result on the public detail route for the private ID. Mixed parameters and authority fragments yield no card. Unlisting removes the title, canonical link and result after refresh. A failed read clears the list. Markup renders as text. |
| `new-room-defaults-browser.mjs`, `room-name-browser.mjs` | Private creation, separate consent to list, no direct credential on the listing, title, emblem, opted-in small public photo and withdrawal passed in Chrome. |
| `invited-follow-browser.mjs`, `follow-question-browser.mjs`, `follow-browser.mjs` | Separate browser profiles, follow acceptance and removal, a private invitation, an owner away, a later unlisted room and follow questions exercised in Chrome. |
| `approval-entry-browser.mjs`, `approval-post-browser.mjs` | A contested personal invitation admits one browser. Other invitations work independently. An owner-post invitation and member referral follow different approval paths. Accepted readers can chat. |
| `sample-room-browser.mjs`, `app-tabs-browser.mjs` | First visit, local sample, challenge with no room credential, invited entry priority, tabs, private creation and feedback after participation. |
| `camera-share-browser.mjs` | Chrome with synthetic camera, microphone and generated local video. Camera choice, stop and switching, desktop sources and video-file start passed. |
| `edge-profile-browser.mjs` | Real headless Chrome processes with temporary profiles. A signed reference and an authorised holder survived separate restart checks with a synthetic text post. No keeper was installed. |

A first packaging check still expected the previous asset count. The updated checks pin the four additional files and the directory alias. An early browser assertion also caught a relative canonical address. The release candidate uses an absolute address. An early proof experiment tried the coordinator record, which carries a hash and revision. The working probe gets the signed proof from the owner and compares it with that record.

## Repeat or release

From a clean build with the pinned transcription model run `npm run check`, `npm test` and the browser scripts above. For the optional camera file path, supply `CAMERA_SHARE_VIDEO` with a generated H.264/AAC file. Use local writable report paths for checks which require them. The [Mac qualification procedure](../mac-release-checks.md) separately covers each exact GitHub revision. Public verification must compare the deployed manifest, HTML, script, robots file and sitemap with the staged bytes and check the ordinary invitation path. Keep any actual invitation, key, room identifier and private diagnostic out of the repository.

These local results do not establish physical phone acceptance, indexing by any particular search engine, overnight availability, network capacity or user adoption. See the GitHub release for deployment evidence.
