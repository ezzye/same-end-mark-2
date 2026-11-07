# ADR-042 — Invitations open the room, as a broadcast

Status: proposed on 7 November 2026 on branch `claude/invite-feed`. Linux cloud-workspace evidence only; macOS native browser gates, public release, physical-device and owner acceptance remain open. Numbered 042 because ADR-041 (audio-first goal pyramid) is in progress on another branch.

## Context

Most people reach sameend.com by opening a private invitation a friend sent them. Until now that link opened the full homepage (room directory, create-a-room, sharing options) with the invitation pasted into a form and the message "Press Join and watch." The owner asked that an invitation go straight to the shared feed, and that the experience feel like television: big real photographs (not generated images), a streaming-TV feel, a little social media, and a touch of BitTorrent "popcorn" (seeing the swarm of people sharing).

The goal pyramid of 7 November puts continuous live audio first, delayed clips second and pictures, transcripts and AI text third. Entry must not take bandwidth or attention away from that order.

## Decision

1. **A complete viewer invitation joins automatically, once.** When the page loads (or the hash changes) with `room`, a 43-character `join` token and a 43-character `source` key, and no `host`, the existing `joinInvitation()` runs straight away. Each link is opened automatically once per page; leaving, failing or re-rendering never re-joins by itself. Incomplete or malformed invitations keep the old behaviour (prefilled form). Host links are unaffected. The logic is `src/invite-entry.ts`.
2. **Sound still needs a gesture.** Browsers block sound without a user gesture, so an auto-opened room starts muted, exactly as a joined room does today; the stream's existing Enable sound control turns it on. If joining fails, "Try again with sound" retries with the gesture, so sound starts on success.
3. **Tuning-in screen.** While joining, a full-screen "tuning in" view replaces the homepage: a real floodlit-stadium photograph, the Same End channel bug, and a broadcast lower third ("You're invited to watch the match together", "Tuning in to the group…"). It disappears as soon as the room is open. On failure it stays, says why (the existing error text) and offers Try again or Go to Same End; the homepage below remains available.
4. **On-air panel.** For viewers in a match room, the existing programme panel (live-sound state and Back to live) moves to the top of the watch stage and is drawn as a programme monitor over a real supporters photograph. Its badge says LIVE SOUND, turns red and shows level bars only while the live sound element is actually playing (`programme.state.owner === 'live'`, not paused, `readyState >= 3`), and says EARLIER CLIP when an earlier clip owns playback. Wording inside the panel is unchanged.
5. **Swarm strip.** Under the scoreboard, a row of dots pops in for each other person in the room; dots for people this device is directly connected to are lit. The text says "N others in the room · connected to M directly". It counts membership and direct peer links only and says nothing about media delivery, decode or playback.
6. **Glossy media and supporter badges.** Pictures and clips get larger radii, depth and a light sheen, and run edge to edge on phones. Chat lines get a round badge with the sender's initial and a colour chosen from their shown name (presentational; your own messages are outlined).
7. **Photos are application assets, pinned like the fonts.** Three Unsplash photographs (Unsplash License; credits in `apps/family-pilot/assets/photos/CREDITS.md`) are cropped to 3:2 and stored as WebP at 960 and 1600 pixels: 192 KB for the three phone-sized files. They are pinned by size and SHA-256 in `photo-assets.mjs`, copied by `build.mjs`, served only at those paths by `server.mjs`, the AWS handler and the Pages preparer (`PAGE_ASSETS` = fonts + photos), included in the control deploy ZIP, and verified by `checks/release-browser.mjs`. Phones load only the 960-pixel files; wide screens load 1600. They are CSS backgrounds, so they load only when the tuning-in screen or on-air panel is shown. No room media is served over HTTP.

## Consequences

- Viewers no longer see the room directory or creation controls on the way in; they can still reach them via Go to Same End or after leaving.
- Browser checks that open an invitation URL directly and then press Join must expect the automatic join instead. Checks that open `/` and paste the invitation are unchanged. Browser-check request allowlists now accept `PAGE_ASSETS`.
- The ordering of the stream (newest at the top, a stable top viewing area, "N new · Back to latest") belongs to ADR-041 and is not changed here.

## Verification (Linux cloud workspace, 7 November 2026)

- `tsc --noEmit` and `npm run build` pass.
- `npm test`: 198 of 201. The three failures (static preparer and static adapter tests) need the local transcription model binary, which is absent here; unmodified `main` fails the same three (190 of 193).
- New checks: `checks/invite-entry.test.mjs` (complete-invitation rule, once-per-link, swarm wording, supporter badges) and `checks/photo-assets.test.mjs` (pins, credits, size budget, AWS and local routes, nothing else under `/photos`).
- The real app ran in test mode in Chrome: a 390-pixel phone opened a fresh invitation and reached the room's chat without pressing Join; the tuning-in screen (held by a blocked WebSocket) and a failed invitation were captured on phone and at 1280 pixels; the viewer requested only `/`, `/app.js`, the fonts, `/api/directory`, `/api/config` and the 960-pixel photos.
- Not run here: the macOS native browser gates, physical phones, screen readers, live sound playing (no shared tab audio in this workspace), public deployment.
