# Reading a shared post while replying in iPhone Safari

On 17 November 2026 two independent Mac Chrome room participants exchanged 18 fictional posts. A third participant opened the ninth post from its ordinary sharing link in iPhone Safari. One account supplied the posts, one verified the room feed and one composed a reply. The trial used the native software keyboard and private, unlisted rooms. No public social post was sent.

## Problem observed on the public site

The public script `app-e5e69b8a256727f5.js` was in use. On the 26.5 simulator the receiver typed a 14-character reply and moved the insertion point after its fifth character. A finger swipe left the selected card partly visible above the keyboard. A distinct new post then arrived from the host. Its row measured 119 CSS pixels tall. The selected card moved from 257 to 595 pixels from the top. The reported visual viewport height stayed at 377 pixels, its vertical offset changed from 337 to approximately zero, and the document scroll position changed from 502 to 283 pixels. Native screenshots confirmed that the reader lost sight of the selected post. The focused draft and insertion point survived. Tapping Post delivered the exact reply to the Mac.

Early setup attempts did not exercise this behaviour. Empty-message validation and the public room-creation cooldown were observed while preparing a scrollable fixture. The successful trial used the regular room and post-sharing controls after the cooldown. An initial hardware-style typing action hid the keyboard and was discarded. Native taps and a visibly open keyboard were required for the comparison.

## Change and matched candidate

After a card is prepended, Same End measures how much the reading anchor moved. For a document-scrolled timeline it now adds that displacement to the page position recorded before the update and asks for the resulting absolute position. The existing guard checks for intervening user scroll. Nested timelines continue to compensate on their own scroll surface.

On the candidate, the 26.5 receiver again typed the same reply, placed the caret at index 5 and scrolled with the full software keyboard open. When the new post arrived the ninth card remained at 264 CSS pixels. The measured document scroll position advanced from 495 to 614 pixels, matching the new row's height. The keyboard stayed open and the input and Post button remained available. The before and after native screenshots showed the same words at the same height.

One candidate run ended at the host browser's system-memory guard before an incoming post could be tested. Its browser and sampler were cleaned up. On the retry, a first swipe left the reading card outside the visible area. The receiver scrolled the card into view before signalling the host, then compared the same card across the real arrival.

The independent usability reviewer compared the 26.5 native screenshots and measurements. The input and Post button were hit-testable and the selection remained at index 5. Deliberately dismissing the keyboard changed the viewport from 377 to 714 pixels and moved the card up 60 pixels while it remained visible. The draft survived dismissal, and the Mac host rendered the exact reply after the native Post tap.

The focused unit test models one explanation for the Safari behaviour. The native observations establish the visible failure and the result of the repair. They do not establish the browser's internal scrolling implementation.

## Second Safari runtime

A fresh room on iOS 27.0 received the host's new message while the native keyboard was open. The focused draft and caret survived the incoming post and the draft survived intentional keyboard dismissal. The Mac received the exact reply after Post. Swiping with the keyboard open did not leave a reading card in view before that arrival, so this trial did not establish 27.0 reading-position stability.

A prior 27.0 setup lost its Mac host while the resource sampler timed out. The 26.5 observations and peer receipt had already been recorded in that room. All its observed browser processes subsequently exited, but its resource audit remains failed. The successful 27.0 two-way exchange used a separate room after the simulator was booted.

The 27.0 room closed cleanly and passed its resource audit. The first full unit run found 11 failing tests whose fake windows lacked the absolute scrolling method. Adding that method to the test windows preserved their original assertions. Type checking, the build, all 2,000 standard unit tests and all 76 directory tests passed before release.

## Public release

[PR #357](https://github.com/ezzye/same-end-mark-2/pull/357) merged as `5898c218`. The Pages release was `77b8e07`, serving `/app-36300d325b3e51e8.js` on [Same End](https://www.sameend.com/). All 38 public files matched the staged manifest. The earlier script remained available for cached pages. Public room creation and the existing commentary configuration were checked. This release changed the frontend only.

On the released site the Safari 26.5 receiver again opened the specific post, typed its reply, moved the caret and scrolled into the visible feed with the native keyboard open. On arrival the selected card held at 264 CSS pixels. The keyboard stayed open, the selection stayed at index 5, and the input and Post button were hit-testable. On dismissal the card remained visible at 204 pixels. The separate Mac Chrome host received the exact posted reply.

On the released site the Safari 27.0 receiver first scrolled down the feed with the keyboard closed. The viewer then tapped the pinned composer, typed a distinctive reply and placed the caret inside it. When the host sent a new post, the thirteenth card moved from 173.22 to 173.27 CSS pixels (under 0.05 pixels). The software keyboard remained open at 384 pixels of visible page height. Paired native screenshots showed the same words at the same position, with the same draft and insertion point. The input and Post button remained hit-testable. After the viewer closed the keyboard, the card was visible at 113.27 pixels and the draft was intact. Tapping Post delivered the exact reply to the Mac.

Both public test hosts and their setup participants closed and passed their resource audits. The two temporary simulators were removed. The Pixel was connected on cellular but locked during this release check. These short Safari simulator trials do not qualify a physical iPhone, other system versions, a carrier route, or a whole evening with friends. The three-event acceptance goal remains open.
