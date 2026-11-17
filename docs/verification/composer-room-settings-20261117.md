# Conversation remains reachable beside Room settings

Date: 17 November 2026. Scope: frontend layout and local two-peer text rooms.

## Problem and change

On baseline `be02f149`, the exact workflow Chrome 157.0.8103.38 desktop peer check failed at `empty-desktop-host-rail-end`: name, message and Post were offscreen while the long Room settings panel was in view. The phone-width text case passed. This did not establish a playback, transport or long-feed reading failure.

The static template now nests Room settings at the end of the stream. This extends the existing sticky composer's containing area while retaining one mounted composer, ordinary document scrolling and unchanged control identities. Settings use the narrower stream column on desktop. A 12-pixel native focus-scroll margin keeps a keyboard-focused setting clear of viewport edges.

## Evidence

Private operator evidence is retained outside Git under `work/composer-visibility-n17` in the operator workspace. No invitations, private addresses or raw diagnostic reports are committed.

- `baseline/peers.json`: original desktop failure reproduced, phone case passed, inputs unchanged and zero remaining observed browser processes.
- `candidate/peers.json`: static nesting passes both original peer cases, with a new visible, unobstructed Leave-room check at the rail end.
- `settings/peers.json`: an extra test selected a homepage-listing form unavailable in the local coordinator. The harness was corrected to use the actual visible match-note setting; this is not described as a product failure.
- `settings2/peers.json`: the note, composer and incoming posts remain usable at 920×700, 390×500 and 1280×900. This preliminary run positioned the note explicitly and is not keyboard-navigation evidence.
- `keyboard/peers.json`: ordinary Tab navigation exposed a partly clipped textarea bottom at 390×500.
- `keyboard2/peers.json`: the focus-scroll margin fixes that failure. A trusted click on Title followed by Tab reaches Note. The whole field and composer are visible; incoming P2P chat preserves field focus, value, selection and position within two pixels at all three sizes. The existing desktop/phone reader, composer draft, Latest, responsive resize and two-way chat assertions also pass. Inputs unchanged; cleanup passed with zero remaining observed processes.
- Generated component checks cover reader anchoring, playing/paused picture, audio controls, delivery notes, responsive resizing, large text/short viewports and the phone-width Play hit target. These are generated browser components, not screen capture, physical audibility or P2P programme media.

An independent design/usability critic inspected the static move and screenshots at the desktop rail end, 920×700 and 390×500. No blocking issue was found. On the short phone-sized screen the persistent composer occupies about 140 pixels; the exercised note remains readable and usable. The final native Tab check addresses the initial review's artificial-positioning limitation. The critic subsequently reviewed the scoped focus margin and revised Tab check without finding a blocker.

An initial full-suite run had three missing-ASR-model fixture failures in the fresh worktree and one asynchronous signing test that expected a response after a fixed 10-millisecond delay. The pinned model was supplied from the existing local verified cache. The signing test passed in isolation; no production signing policy or assertion was relaxed. That initial run is preserved as `unit.log`.

## Limits and release status

No physical phone, 5G, screen capture, full-event or real mobile software-keyboard qualification was performed in this increment. The owner's capture/phone hold remains in force. Broader social-feed acceptance stays open. An older separate newest-first browser fixture already differs from current production markup; this increment uses the current persistent-composer component and actual-app peer checks and does not claim that old fixture passed.

Final type-check/build and document validation passed; the complete automated suite passed 2,195/2,195 with no skipped checks. `final-browser/report.json` passed all 11 browser cases against the final page and the existing released app hash `689a0edee747b4c53ad466ba85f1b343f4131c473dcc4c4525c0696c98390f8b`, with unchanged inputs, normal owned-browser exit and zero remaining processes. Reusing the verified dependency cache makes the emitted app bytes identical to the current release; this increment changes only HTML and its manifest. The dependency lock is identical.

Released through PR #395, source merge `784b32fcc45994bb814fabda11257daa6aa2ae8a`; Pages commit `e6685707ad3345b3e627db8c6600fb05063df5dd` on the authorized `mark2-live` branch. Only `index.html` and `manifest.json` changed. After an initial propagation mismatch, all 38 public assets matched their hashes and MIME types; the existing app and coordinator capabilities remained available.

The exact published page was then exercised in two isolated Chrome 157 contexts. Homepage startup, joining via a private room link, two-way peer chat and the desktop composer beside the settings rail passed. Name/message/Post and Leave room were visible and non-overlapping; cleanup passed. This is local browser-context evidence, not a physical phone or separate-network result. No active test room/browser was left by the check. The AWS coordinator and AI providers require no change for this layout-only release.
