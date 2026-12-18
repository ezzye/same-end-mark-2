# ADR-128 · Public discovery and private invitations

2 December 2026. This changes the public entry policy in [ADR-063](063-listed-rooms-open-directly.md). The rights undertaking and device limits follow [ADR-127](127-private-by-default.md). Owner-approved follows use [ADR-118](118-follow.md), [sealed requests](119-sealed-requests.md) and [private follower handles](122-rooms-for-followers.md).

**18 December update.** [ADR-151](151-listed-room-search.md) makes listed rooms searchable on a separate public page. Admission and unlisted access keep the rules below.

**15 December update.** [ADR-142](142-personal-invitations.md) adds a persistent follow to a personal invitation, preserves entry-only post links and lets the host ask a question before reviewing other requests.

## Decision

A public listing allows people to discover a room. Admission to its stream, posts and chat requires an invitation from the sharer or a follow the sharer has accepted. A room starts private and unlisted, with four device slots including the sharer. Giving the rights undertaking unlocks eight slots and makes listing optional.

| What a visitor opens | How the visitor enters |
|---|---|
| The public room list or a URL naming a listed room | Ask to follow. The sharer accepts the request. |
| A room or post link issued by a member | The linked card offers Ask to follow, including for an unlisted room. |
| One of the sharer’s room invitations | The first browser to redeem this particular link enters. The same browser can return. |
| A post shared by the sharer | One browser enters the room, with the same return right as a room invitation. |
| A room belonging to a sharer who already accepted the follower | The follower can enter with one action while the sharer is present. |
| A lasting page kept online by another device | An accepted follower can enter while the sharer is away and the sharer’s published follower handle remains current. |

### Inviting friends separately

**Copy room link** and **Share room** each hand over one invitation. Use the controls again for the next person. Several issued links can be outstanding together and recipients can use them in any order. Sending the same invitation to a group admits the first browser to use it. Device capacity still controls how many can be present together.

The sharer also issues a one-use invitation when sharing a post. Posting that link to several social networks still offers a single admission. A member’s post link carries the room card and follows the approval route.

The coordinator stores a hash of each invitation. Preflight can explain the link’s state. Successful admission binds the invitation to the returning browser in the room transaction. A full room leaves the link available for a later attempt. The local coordinator persists claims in its snapshot and a lasting page carries them across room epochs. A browser that joins without a recoverable session identity spends its invitation. Clearing site data or switching to another browser requires another invitation or an accepted follow.

A room can hold up to 64 outstanding invitations and 200 invitation records including the initial link. At the outstanding limit the sharer can use a link already prepared or wait for a recipient to join. At the record limit, people can ask to follow. Issuing a new invitation preserves links already distributed and their browser return rights.

### Following

A listed room publishes a card with the sharer’s signed identity and no entry token. Member links can show the card for an unlisted room. Requests are sealed to the sharer. The coordinator verifies the sharer’s acceptance before granting a new request. The receipt is bound to the requesting browser, so a follower can return while someone opening a copy of that receipt needs their own admission. A legacy room missing a signed sharer identity needs the owner to reopen it or issue an invitation. Revoking member links withdraws approvals derived from that link generation.

On a lasting page with a connected keeper, the absent owner’s published follower handle proves earlier approval. It expires at the end of the day following publication. The owner’s browser republishes when it returns and can withdraw a removed follower’s handle. While that publication is outstanding the old handle can still work. A day room needs the sharer present for a new follow admission.

Removing a follower is saved on the owner’s browser first. If the owner has a room open, that browser promptly sends the revised follower handles and reports the change as pending until that room’s coordinator acknowledges it. Failed or interrupted updates are retried while the room is open and when the owner returns. A confirmed update removes the follower’s automatic return authority for that room; it does not disconnect an already authenticated participant or revoke separately issued invitations. Other kept rooms update when their owner reopens them. If the owner closes or stays offline before a room acknowledges the update, a keeper may continue accepting the old handle until that room is updated or the published handle expires. The pending notice stays on the browser where the removal was made; clearing browser data can remove that notice.

### Implementation and rollout

Local and AWS room admission use the same credential classification and invitation policy. The browser invitation controller serializes handoffs and discards stale results on room switches. The coordinator advertises `approvalEntry: 1`. Deploy it before publishing the browser bundle. Cached clients can no longer open public rooms directly. Older invitations that were shared with several browsers now admit only their first new claimant, subject to existing session migration.

The focused contract tests are in `checks/approval-entry.test.mjs`. Browser coverage includes `approval-entry-browser.mjs` for independent invitations and return visits, `approval-post-browser.mjs` for the two kinds of post links, and `join-requests-browser.mjs` for follow decisions and a kept page. The release evidence records the browser versions, exact builds and measured outcomes.
