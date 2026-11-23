# ADR-098 · Short post links, and the owner's Send video

23 November 2026. Owner report after ADR-097: a shared post arrives in WhatsApp with a six-line link, and there is no easy way to send a video privately.

## Short post links

A post link from a lasting page was about 260 characters: `#page=1&room=…&source=…&join=…&mode=…&post=saved:<64>`. It is now about 110:

    https://www.sameend.com/#go=<room>.<viewer token>.<first 16 of the post reference>

- The page's public key is left out. Opening the link asks the coordinator for it with the room and token, as joining already does, and the key must hash to the room id (`openInvitedPage` already enforces this), so a wrong key cannot be slipped in.
- The viewer token stays in the fragment, which browsers do not send to servers or in referrers. Nothing new is stored anywhere.
- A post is found by the first 16 characters of its reference. That only names a post; it grants nothing.
- The long form still opens.
- The room invitation is sent in the same short form, without the post part (about 94 characters): Copy invitation, Share room, the invitation box in Room settings, a member's Copy room link, and the link a host sends in answer to a request. The app keeps the full invitation internally and in the saved owner record, and shortens it only where it leaves (`shortenPageLink`). Rooms made before lasting pages keep their long link.

WhatsApp, Messages and SMS show a link as text. They have no way to put a link behind words, so a link cannot be hidden there; it can only be short. The preview card above it is drawn by the app from that same link.

## The owner's Send video

Send video was shown to the owner but refused until "outside sharing" was switched on in Room controls, and the live card's dialog refused the same way. That switch is about letting other people take media out of the room. The owner pressing Send video on their own page is its own decision.

- On a saved post and on a live post, the owner's Send video now prepares the file without the switch. The file still leaves with no words and no link (ADR-090).
- `issueLocal(binding, own)` records the owner's own lease; a viewer's request still needs the switch, and a post that is not on the page still cannot leave.
- Pictures and sound attached to a public post still need the switch.
- Readers are unchanged: they have no Send video on a saved post.

## Verification

`checks/kept-page-share.test.mjs` (short link shape and length, no key in it, expansion, pass-through of other links, short reference finds the post, dialog accepts only the short form), `checks/export-permission-room.test.mjs` (own press without consent; viewer still refused; unpublished still refused), `checks/direct-room-app.test.mjs` (the real join function with the expansion step).

Not checked: opening a short link in a real browser against the coordinator; the Mac browser scripts, two of which were edited for the short form without being run (`kept-page-share-browser.mjs`, `kept-page-native-journey.mjs`); `app-welcome-membership.test.mjs`, which does not run in the build VM.
