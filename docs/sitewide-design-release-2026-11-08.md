# Site-wide photographic broadcast design — 8 November 2026

## Scope

PR [#117](https://github.com/ezzye/same-end-mark-2/pull/117) extends the existing room design across the homepage, creation/hosting controls and invitation form. Real pinned Unsplash photographs, a dark common palette, a large hero, three sharing steps and room cards support the primary flow: **share a tab → create an unlisted private room → copy the invitation**. Hosts can list rooms and approve requests. A complete invitation retains automatic entry into the room’s scrolling feed, with explicit sound enablement where required by the browser.

The change is static HTML/CSS and presentation copy. Existing application JavaScript, backend configuration, signed peer media, invitation permissions, consent controls, generated-card content/order and audio-first playback are unchanged. Programme media is still peer-to-peer; TURN-assisted encrypted peer links are permitted where configured, not described as direct links. This does not integrate the unpublished paced-delayed-clips candidate or qualify seamless continuous video.

## Review

- Separate design/usability critic reviewed source structure, responsive rules, invitation visibility, accessibility and consistency. Hosting-fragment navigation and a light-palette inheritance issue were fixed before submission.
- GitHub Codex review of UI commit `c26a1e8c38dc8834153f17c5976c1225b5fb2cf2` completed without findings. Final documentation updates are reviewed separately.
- The release review checks the final diff, intact control IDs, valid labels/nesting, same-origin photo/font references, CSP preservation and use of the previously released JavaScript bundle.
- Documentation updates reconcile public creation, invitation auto-entry, muted earlier video and the broader photograph use. Historical failed checks and older release scopes remain recorded.

## Local evidence and limits

- TypeScript `npm run check` and `npm run build` passed.
- 98 focused checks passed: invitation entry, capture-picker lifecycle/cancellation, card layout, readable viewport, composer reserve, moment roles, timeline and prejoin preferences.
- Unique IDs, host-control/directory nesting and invitation controls passed static checks.
- The broad suite was attempted from a path without spaces: 236/253 passed. Fourteen local HTTP/socket tests were blocked by sandbox `listen EPERM`; three release-packaging tests lacked the local speech-model parts. These are not passes.
- Chromium could not launch because the sandbox denied its Mach-port registration. The local-file browser preview was blocked by URL policy. No workaround was used. Static review does not establish browser rendering, real capture, playback, physical listening, phones, screen readers or owner acceptance.
- The offline preview embeds its fonts/photos. Save, download fallback and native-share delegation passed mocked checks; actual OS sharing/download and browser opening were not verified.

## Publication

The owner explicitly authorised documentation review, merge and deployment on 8 November. PR #117 merged as `a58e8dcd50a5e7bec0f9fa88646027f69b58c6b4`. Static publishing commit [`6f136498d5b2e7d2ba744c56497d6ec583d19c44`](https://github.com/ezzye/same-end/commit/6f136498d5b2e7d2ba744c56497d6ec583d19c44) changes only `index.html` and `manifest.json`, retaining every existing app/speech/font/photo asset. [GitHub Pages run 42490990699](https://github.com/ezzye/same-end/actions/runs/42490990699) completed successfully.

The prepared HTML is 73,526 bytes, SHA-256 `3490e1183adf37eb56bda9623134fa23c9fbebe18a73ab5c7afe2985d9897f91`. It was rendered from the merged source using the existing Pages renderer, production origins and previously released `/app-ce3e55a898ccae88.js`. The updated 26-asset manifest was read back from the publishing commit. This establishes prepared/published repository identity; it is not a fresh byte-by-byte HTTPS comparison of all 26 assets.

### Actual public browser checks, approximately 14:42–14:44 GMT

- Reloading `https://www.sameend.com/` showed the new title, photographic hero, sharing controls, steps, directory and invitation panel. The app finished startup, enabled both creation controls and reported an empty directory. No warning/error console entries were observed in the sampled homepage log.
- Desktop 1280-pixel and 390-pixel responsive views were inspected and captured. At 390 pixels the document width was exactly 390, the primary sharing button was 74 pixels tall and Join was 44 pixels tall. Both lazy atmosphere images reported successful loading. This is a resized desktop browser, not a physical-phone result.
- A fresh **unlisted** room was created without screen capture. Its invitation was opened in a second tab: the existing application automatically joined the private match room, hid the homepage, displayed the stream and established one peer/chat connection without pressing the homepage Join button.
- A synthetic release-check message sent from the isolated host appeared in the viewer’s room timeline. Both test participants left and the viewer tab was closed. No public listing was made. No real programme capture, AI-provider request, audio playback or video playback was attempted.
- Browser checks used the connected browser after publication, while local Chromium/server restrictions above remained unresolved. Capture-picker operation, constrained networks, actual sound/video playback, physical listening, screen readers and owner acceptance remain separate.

 The hosting repository is `ezzye/same-end`, branch `mark2-live`; application source remains in `ezzye/same-end-mark-2`. No backend deployment is required for this static presentation release. Retain the existing fingerprinted JavaScript and pinned speech/font/photo assets, preserve CSP/control origins and update the manifest’s HTML hash and size atomically with `index.html`.

## Rollback

Publish a new non-force commit restoring the previous `index.html` and manifest entries on `mark2-live`, retaining all fingerprinted app files and domain configuration. A successful source merge alone is not proof of public deployment.
