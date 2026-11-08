# ADR-042 — Invitations open the room, as a broadcast

Status: source merged in PR #113; final-source checks and native gates passed their recorded scopes. AWS and Pages deployment, public static readback and the scoped public browser run and independent public review passed. Physical devices and owner acceptance remain open. The supplied `claude/invite-feed` commit `6193031` was rebased onto `20599c9`; earlier Linux evidence and failed attempts are retained below.

## Context

Most people reach sameend.com by opening a private invitation a friend sent them. Until now that link opened the full homepage (room directory, create-a-room, sharing options) with the invitation pasted into a form and the message "Press Join and watch." The owner asked that an invitation go straight to the shared feed, and that the experience feel like television: big real photographs (not generated images), a streaming-TV feel, a little social media, and a touch of BitTorrent "popcorn" (seeing the swarm of people sharing).

The goal pyramid of 7 November puts continuous live audio first, delayed clips second and pictures, transcripts and AI text third. Entry must not take bandwidth or attention away from that order.

## Decision

1. **A complete viewer invitation joins automatically, once.** When the page loads (or the hash changes) with `room`, a 43-character `join` token and a 43-character `source` key, and no `host`, the existing `joinInvitation()` runs straight away. Each link is opened automatically once per page; leaving, failing or re-rendering never re-joins by itself. Incomplete or malformed invitations keep the old behaviour (prefilled form). Host links are unaffected. The logic is `src/invite-entry.ts`.
2. **Sound still needs a gesture.** Browsers block sound without a user gesture, so an auto-opened room starts muted, exactly as a joined room does today; the stream's existing Enable sound control turns it on. If joining fails, "Try again with sound" retries with the gesture, so sound starts on success.
3. **Tuning-in screen.** While joining, a full-screen "tuning in" view replaces the homepage: a real floodlit-stadium photograph, the Same End channel bug, and a broadcast lower third ("You're invited to watch the match together", "Tuning in to the group…"). It disappears as soon as the room is open. A Cancel button and Escape exit a pending join. While tuning, the panel is a focused dialog and underlying controls are inert. On failure it stays, says why (the existing error text) and offers Try again or Go to Same End; the homepage below remains available. Successful joining through either the automatic or manual path clears the entry screen. Focus returns to an enabled visible control; cancellation waits for the pending action to settle before restoring Join.
4. **On-air panel.** For viewers in a match room, the existing programme panel (live-sound state and Back to live) moves to the top of the watch stage and is drawn as a programme monitor over a real supporters photograph. Its neutral badge says SHARED SOUND. It changes to LIVE SOUND with a red background and decorative bars only after the current unmuted live sound element has advanced, with native readiness, running source state and no stall. Pause, waiting, mute, seeking and source replacement reset this presentation evidence. An explicitly selected, advancing sound excerpt says EARLIER AUDIO. Earlier video remains muted and does not own the soundtrack, preserving ADR-041; its source-time labels and the existing programme wording explain the earlier pictures. Wording inside the panel is unchanged.
5. **Swarm strip.** Under the scoreboard, a row of dots pops in for each other person in the room; dots for connected peer links are lit. The text says "N others in the room · connected to M peers". It counts membership and connected peer links only and says nothing about media delivery, decode, playback or whether the network route is direct or TURN-assisted.
6. **Glossy media and supporter badges.** Pictures and clips get larger radii, depth and a light sheen, and run edge to edge on phones. Chat lines get a round badge with the sender's initial and a colour chosen from their shown name (presentational; your own messages are outlined).
7. **Photos are application assets, pinned like the fonts.** Three Unsplash photographs (Unsplash License; credits in `apps/family-pilot/assets/photos/CREDITS.md`) are cropped to 3:2 and stored as WebP at 960 and 1600 pixels: 192 KB for the three phone-sized files. They are pinned by size and SHA-256 in `photo-assets.mjs`, copied by `build.mjs`, served only at those paths by `server.mjs`, the AWS handler and the Pages preparer (`PAGE_ASSETS` = fonts + photos), included in the control deploy ZIP, and verified by `checks/release-browser.mjs`. Phones load only the 960-pixel files; wide screens load 1600. They are CSS backgrounds, so they load only when the tuning-in screen or on-air panel is shown. They are labelled as atmosphere photographs, rather than images of the current match. No room media is served over HTTP.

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

## Earlier integration checks

The integration keeps the supplied visual design and fixes issues found by a separate adversarial design/usability critic: stale or muted LIVE indication, failure-screen cleanup after manual joining, lack of an escape from tuning, keyboard focus behind the overlay, and misleading direct-route wording. The evidence-only media observer does not control playback. Existing source audio and muted-video ownership remain separate.

The candidate adds `invite-entry-browser.mjs` for automatic joining, tuning, Cancel/Escape, focus and inert restoration, unknown-room errors, a temporary WebSocket transport close followed by a valid retry, native sound and the on-air marker, and legacy invitation focus. Generated motion and a 440 Hz tone are test fixtures; decoded samples do not constitute physical listening. A dispatched waiting-event probe is a synthetic state check, not a network-stall test.

Startup and capability gates now use the pinned owned browser. The other short native gates share a resource guard, with paired memory observations, bounded resource stops, retained original browser cleanup and private sidecar evidence. A lifecycle fence prevents late context or cleanup acquisitions from silently escaping qualification. Their source/fault checks remain separate from actual macOS execution.

Early local checks exposed outdated static-asset counts and minimal non-UI test DOMs; the allowlist now derives from the pinned page/ASR registries and verifies the exact output directory. Isolated membership/playback fixtures stub the entry view boundary; the native entry gate must exercise the real view. An initial type error and failed checks are retained privately. No exception is being treated as an accepted pass.

## Integration and public evidence

Final source `63ed38c568a5076dc97df578c4a3db44f8f49315`, tree `3ae109f588308db18489314986662895f5b42e0b`, produced app SHA-256 `84d4326652ebe741d8d25e49aefee0c3fbefbf6369501afbd35359178637a79f`. Full20 passed 1,798 tests across 208 reported files and froze 2,208 inputs. All twelve final-source native gates passed their recorded checks and the strict evidence collector reports readiness; independent final qualification was approved in private evidence. The shared-link result came from native20, card-stream from native20r1, and the other ten from native20r2; all bind the same final source and full20.

The card check uses a neutral 135-second window and separately reports its stronger 55-second milestone. It requires a new signed card and fresh source after recapture, zero trusted viewer input after recapture, moving muted video and sampled concurrent 660 Hz live PCM. The original qualified18 strict-55 failure and the separate 59.695-second diagnostic are retained. These results do not guarantee continuous playback or independently verify fresh remote object bytes.

The separately named bounded shared-link scarcity and recovery scenario classifies audio-only queued drops and unknown native bytes in defined windows. Historic native observations are labelled and measured separately; they do not prove delivery, cause, freshness, zero loss or general quality. Earlier failed native attempts remain failures.

The match-score fixture is supplied/generated context, not evidence that the application recognized a goal. AI replies in this scope are mocked, not a provider-acceptance result. Private public-smoke v4 review and 72 Node plus 32 Python offline mocks passed; PR #113 merged as `db4191ecbd68353fa2de9b1383d5bbce7ab28571` with the same tree. AWS and Pages deployment, public static readback and the scoped public browser run and independent public review passed. See the [release ledger](../invite-feed-release-2026-11-08.md). Physical listening, phones, touch, zoom, screen readers, separate networks and owner acceptance remain open. Room media remains peer-to-peer; directory entry retains host approval.

## Shared homepage and host design — 8 November 2026

PR #117 reuses these pinned real photographs on the homepage, directory atmosphere cards and host monitor, alongside the existing tuning-in and viewer panels. The earlier statement that photos load only for tuning-in/on-air panels describes the previous layout: the homepage now loads its hero photo and lazy decorative tiles too. The two tile photographs use their 960-pixel variants; the CSS hero still selects by viewport width. Photographs are explicitly labelled as atmosphere, never private-room previews. The released complete-invitation automatic-entry rule, Cancel/retry/focus behaviour and sound gesture remain unchanged. See [the site-wide release record](../sitewide-design-release-2026-11-08.md).
