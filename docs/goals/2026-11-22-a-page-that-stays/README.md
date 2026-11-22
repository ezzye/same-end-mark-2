# Goal · A page that stays

22 November 2026. Owner decisions. This goal takes precedence over [live rooms](../2026-11-21-live-rooms/README.md) and changes it only where stated below.

## The aim

A room is its owner's page. It lives on the owner's own computer, peer to peer, and it stays. It is built from the tabs the owner has streamed into it: a maths film one night, a match the next, each leaving its photos, clips, words and cards in one feed. Over time the owner prunes it, so what remains reflects them. Family and friends open it in a browser.

## What the owner decided

1. **A desktop app is allowed, for owners.** Viewers stay browser-only. `AGENTS.md` now says so.
2. **Rooms last indefinitely.** This replaces "a room expires within 24 hours" and "Same End has no room archive" in the live rooms goal.
3. **Posts do not last by default.** The owner removes what they do not want, keeps what they do, and a disk budget clears the oldest unkept posts to make way for new ones.
4. **A room can be rebuilt securely from what is on the owner's computer**, checked against keys and hashes, with the coordinator or a tracker holding only small public facts.
5. **The feed is tighter.** Less air between posts.

Unchanged from live rooms: programme media travels only between peers; rooms are open for convenience among people who know each other; only the owner's chat steers the writing; the feed never explains its machinery; the clean-code rules.

## How a room stays the same room

- **Identity is a key.** A room already has an Ed25519 source key, and the owner's browser profile already holds the private half without being able to export it (`owner-room-store.ts`). That key is the room. Whoever can sign with it owns the page.
- **The page has a signed list.** One small manifest names every post on the page by id, kind and content hash, carries a revision number, and is signed by the room key. Posts and media are already signed and hash-checked one by one; the manifest adds what is on the page now, and in what order.
- **Pruning is a new revision.** Removing a post writes the next manifest without it. Peers that hold the old post drop it when they see the higher revision. Nothing needs a central delete.
- **The coordinator keeps three facts per room:** the room id, the public key, and the newest manifest revision with its hash. That is enough to list the room on Home, to let the owner back in by signing a challenge instead of holding an unexpired token, and to stop anyone, including a stale copy on a second laptop, presenting an older page as current.
- **Rebuilding.** On start the keeper reads its disk, checks every post against the manifest and the key, asks the coordinator for the newest revision, and serves. If the coordinator has lost the room, the owner registers it again by signing with the same key. If the disk is lost, the room is gone unless a second machine of the owner's holds a copy; that is the price of the edge and should be said plainly on the page that turns keeping on.

New lasting pages derive their room ID from the public key. Ordinary live-room links keep their original admission and expiry rules.

## Grooming

- **Remove** on every post in the owner's own page: clips, photos, transcripts, cards, the Editor's posts, anyone's chat.
- **Keep** pins a post so the budget never takes it.
- **Remove this session** clears everything from one streamed tab at once.
- **Disk budget**, set by the owner, shown as used and free. Oldest unkept media goes first; words go last because they are tiny.
- Each streamed tab is a **session** with a plain heading from what the owner called it in chat.

## Implementation and acceptance

Guests open the page in a browser. Both Share a tab and Start a room create a lasting page when the coordinator supports it. The owner can return to it or choose another saved room directly on Home using the same browser profile. Previously issued 24-hour room links keep their original identity and expiry. Chrome handles tab capture and sound. The optional desktop keeper can join the page from its private link and keep serving after the capture browser closes.

The owner’s signature fixes the posts, their order, and the hashes of their files. Network admission renews separately. Keep, Unkeep, Remove post and Remove session publish a new signed revision. The starting device budget is 5 GB. Peers that have enabled forwarding may send the latest verified version to admitted visitors while the owner is away. At least one reachable device must hold the selected content. A page's owner key stays in the browser profile that created it.

A generated video with sound reached a new browser from the Mac keeper after Chrome closed and the keeper restarted. The host had never played the video. The new browser also recovered the photo, and removing it on the owner’s page removed the keeper’s copy. The opt-in browser-storage, grant and membership regressions are recorded in [the authority checks](../../verification/persistent-page-authority-20261122.md). Ordinary chat, guest admission and private file sharing have their own acceptance checks.

The keeper build produces a macOS arm64 DMG and a Windows x64 installer. Public desktop distribution requires the publisher's signing credentials. Installers built solely for qualification do not establish a signed consumer release. See the release evidence for the platforms and versions actually exercised.
