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

Pending the explicitly authorised merge and deployment. Record the exact merged source, static publishing commit, Pages result and actual public checks here after publication. The hosting repository is `ezzye/same-end`, branch `mark2-live`; application source remains in `ezzye/same-end-mark-2`. No backend deployment is required for this static presentation release. Retain the existing fingerprinted JavaScript and pinned speech/font/photo assets, preserve CSP/control origins and update the manifest’s HTML hash and size atomically with `index.html`.

## Rollback

Publish a new non-force commit restoring the previous `index.html` and manifest entries on `mark2-live`, retaining all fingerprinted app files and domain configuration. A successful source merge alone is not proof of public deployment.
