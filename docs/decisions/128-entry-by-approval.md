# ADR-128 · Entry by approval: one-use links from the sharer, and a follow for everyone else

2 December 2026. Owner decisions of the same date. This replaces the open door in [ADR-063](063-listed-rooms-open-directly.md), keeps [ADR-127](127-private-by-default.md), and extends Follow ([ADR-118](118-follow.md), [ADR-122](122-rooms-for-followers.md)) in one place: an accepted follower entering a lasting page while its owner is away.

## What the owner decided

Same End is a social network, so a room is entered because its sharer let that person in.

1. A sharer can post a link that needs no approval. It works once. That covers the sharer's link to the room and the sharer's link to a post; both take the person to the room.
2. Every sharer can list a room on the room list, by giving the undertaking first (ADR-127). A room without it is not listed.
3. Apart from (1), every way into a room needs the sharer's approval, given by accepting a follow.
4. Someone the sharer has accepted as a follower can enter a lasting page while the sharer is away.

Two questions were put to the owner and answered:

- **Coming back.** The browser that used an invitation can reconnect, reload, and reopen the link for as long as the room lasts. The link is spent for everyone else.
- **Links made by members.** They stay. Opening one shows the room's card, where a stranger asks to follow and an accepted follower goes in with one press.

## Before this decision

On main at `522d46b9`, which was also the live site, a listed room set to "Anyone can join" published an entry token in the public room list, and that setting was the default. A stranger pressed Join room and was in. A listed lasting page stayed open that way while its owner was away, and a member or post link admitted anyone who held it.

## Decision

| Way in | What happens now |
|---|---|
| A link the sharer makes, to the room or to a post | Lets one browser in. That browser can come back. |
| The room list on Home | The card offers Ask to follow. Nobody enters until the sharer accepts. |
| A link a member makes | Shows the room's card. Its holder asks to follow from there. |
| An accepted follower, sharer present | Goes in with one press, approved by the sharer's browser, as in ADR-118. |
| An accepted follower, sharer away from a lasting page someone is keeping | Goes in with one press, on the handle the sharer published for them. |
| A request the sharer approved | Admits the person who made it. |

### One-use invitations

- The link made with a room is its first invitation. The sharer's browser asks for each further one with the directory action `invite-create`, and the coordinator keeps a hash of each in `invites` on the room record.
- An invitation is spent on the browser session that first joins with it (`viewerInviteSession` for the first, `session` on the others). `invitationAdmits` lets that session back in and refuses every other. A browser that sends no session spends the link and cannot return on it.
- The hosted coordinator spends the invitation inside the room's own write when the member authenticates, so two browsers racing on one link admit one. A lasting page keeps its invitations and who used them between visits (`infra/page-directory-state.mjs`); the local coordinator keeps them in its snapshot.
- **The sharer's post links are invitations too.** When the sharer shares a post, the link is a fresh one-use invitation in the same shape as a member's link. `direct-resolve` recognises it, opens for the first browser and for that browser again, and answers `invitation-used` to anyone else. A link posted to several sites lets in the first person to open it.
- A room keeps at most 64 unused invitations and 200 in all. Asking for another retires the oldest unused one.
- Someone who opens a spent invitation is told so (`invitation-used`). Someone with a made-up token is told nothing more than before.
- **In the browser.** The key that makes it "the same browser" is one random value per room, kept in that browser's local storage for up to thirty days (`src/invitation-session.ts`) and sent only to the coordinator when joining. Copy room link and Share room hand over the sharer's current invitation and then fetch the next, so the one on show is always unused. An invitation the page cannot vouch for, such as the one an owner returns to, is replaced before it is offered.

### Listing

- Listing needs the undertaking, as ADR-127 decided. Any sharer can give it.
- A listing never opens a room. The coordinator ignores `openDirect`, stores no consent for it, and publishes no `share` token. The three "Anyone can join / People ask me first" choices are gone from the page.

### A follower while the sharer is away

- An owner's browser already gives the coordinator a handle for each person the owner accepted (ADR-122). On a lasting page that at least one connected device is keeping, with the owner away, a request carrying one of those handles is approved at once and marked `awayGrant`. The owner publishing the handle is the acceptance.
- This holds for a page kept off Home and for a listed one. For a listed page the follower's browser sends its two current handles for that owner as `followerHandles`; a stranger's request waits for the owner as before.
- The grant lasts while the handle is in the owner's published set. An owner who removes or blocks the follower drops it at their next visit.
- The follower's browser enters by itself on `followerGrant` when it already follows that owner.

### Links made by members

- `direct-resolve`, and the page coordinator's `viewer` action, answer a valid link with `403`, `code: "approval-needed"` and a card: room id, title, sharer's nickname, headcount, and the sharer's signed identity when the room has published one. The card carries nothing that opens the room.
- The browser puts that card on Home, marked "From a link you opened". Asking sends the usual sealed request with the link, which is what lets the holder of a link ask a room that is not listed.
- Turning links off withdraws requests made, and approvals given, on the strength of a link.
- A browser session that entered on a link before this release can still resume that session.

### Rollout

`/api/config` carries `approvalEntry: 1`. A browser that does not see it keeps the earlier page behaviour, so the coordinator is deployed first. An older cached page with the new coordinator: its invitation works once, its "Anyone can join" is ignored, and a member link shows "Ask the sharer to let you in" without the card.

## What this does not do

- It does not stop a sharer posting an invitation in public. The first person to open it gets in, and only that person.
- "The same browser" is a key in local storage. Clearing site data, a private window or another browser is a different browser, and needs a new invitation or a follow.
- An approval is the sharer's browser accepting a follow. When a card has no signed identity for the sharer, the request is for that room only, as in ADR-118.
- A member's post link does not open on its post after the sharer accepts. The person arrives in the room.
- A follower can enter an away page only while the owner's handles are current: until the end of the day after the owner's browser last published them. An owner away for longer needs to return, or to have sent an invitation.
- A follower the owner removed keeps that entry until the owner's browser next publishes, or the handles expire. The owner has to be there for a removal to take effect.
- A day room, as opposed to a lasting page, still waits for its owner.
- Existing invitations to lasting pages that were sent to several people now work for the first of them to open it.

## Verification

- `checks/approval-entry.test.mjs`: on the hosted adapter, the local coordinator and the page coordinator: an invitation used once, returned to, refused to others and to a browser with no session; two browsers racing; the bound on invitations; listing refused without the undertaking and the open door ignored; request, decline, approve and enter from the list; a member link's card, asking by link, approval, and withdrawal when links are turned off; the spent-invitation message; the sharer's post link as a one-use invitation; a follower entering a kept page with the owner away, listed or not, and everyone that must not.
- `checks/private-rooms.test.mjs`: rewritten for these rules. Slots and the undertaking are checked with one invitation per guest.
- `checks/invitation-session.test.mjs`: the per-room key and the next-invitation link.
- Coordinator checks written before this decision still run with the earlier doors through `roomPolicyForChecks` (`openEntry`), which also keeps that code in `infra/room-directory.mjs`. The coordinators never set it. Those checks and that code should be retired together.
- **Not run for this change:** every browser check, which needs Chrome. None was updated. Any that joins two guests on one invitation, enters from the room list without a request, picks "Anyone can join" or "People ask me first", or enters by a member or post link will fail until it is rewritten. `join-requests-browser.mjs` had one status line updated.
- Needs the Mac qualification on the PR head, the coordinator deployed before the pages, and a check on real devices: two phones on one invitation, a reload, a listed private room, and a member link opened by a stranger and by a follower.
