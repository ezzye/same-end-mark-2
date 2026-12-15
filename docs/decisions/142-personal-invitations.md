# ADR-142 · Personal invitations and follow questions

15 December 2026. Extends [entry by approval](128-entry-by-approval.md), [private follower handles](122-rooms-for-followers.md) and [planned invitations](138-invitations-to-a-planned-room.md).

## Decision

The host can authorise a follow when inviting a person directly. This lets friends and relatives find later rooms without another message. A host who needs to check someone first can ask for a social handle or another way to recognise them, contact them independently and then decide.

| How someone arrives | Access and follow |
| --- | --- |
| Personal link from the host's room controls | One browser enters. The host’s issuing browser remembers the follower under its optional private label, with their nickname if it fits. |
| Guest link from a planned room | After admission the planner’s local guest name plays the same role. Opening a calendar or replying alone makes no follower. |
| Host shares a post | A one-browser invitation grants entry only. |
| Member shares a link, or visitor finds the room on Home | A new visitor must answer any question and wait for the owner. A correct-looking answer has no automatic effect. |
| Existing accepted follower | Can return through the existing follower path without answering again. |

Send a separate link in a private conversation. Whoever claims an unused link first can enter. A label, nickname or answer does not establish a real-world identity or ownership of a social account. The app does not look up accounts or contact anyone. Use People to remove followers or unfollow a host. Blocking prevents a verified follow from that browser key. Removing or blocking a follower does not evict an admitted browser, cancel an independent invitation or identify the same person in a fresh profile. Other kept pages can still use a published handle until the owner updates them or it expires as described in ADR-128.

## What is saved

The host records the room ID, invitation digest and optional label in the browser’s follow store at handoff. The planner registers the corresponding digests and local names before opening the guest list to a room. A typed label clears at handoff. Names in the planner’s guest list and RSVP replies keep the privacy rules of ADR-138. The coordinator sees the guest's ordinary display name, the invitation on redemption, the browser session presented for it, a sealed proof, request text and decisions. It stores verifiers for the credentials. A guest with no nickname appears as **Invited guest** if the host also left the label blank.

The host can save one question of up to 200 characters in that browser, change it for the current room and clear it with an empty save. Home and member cards can display the question. Only HTTPS links without embedded credentials become clickable. Each ordinary request keeps the question it answered with the answer in its message field. Both are readable by the coordinator. Only the signed identity proof is sealed. Avoid asking for passwords, codes or private contact details.

## Automatic decision

1. After admission the coordinator supplies the signed owner identity only for the browser session that used a qualifying invitation. The guest verifies the owner's proof before sealing a request. The signature covers the room, receipt commitment, nickname, message and invitation digest in its own domain. Converting a normal request into an invitation request would invalidate the proof.
2. The service derives the invitation digest, binds it to the returning session and permits an identical retry. Another claim against the same current invitation is refused. Its receipt never becomes an extra room credential.
3. The owner's browser opens the proof and checks the local handoff. One IndexedDB transaction checks blocks, claims the invitation for the verified key and saves the follower. A missing local handoff cannot approve a new follower. A consumed record cannot create another follower or reverse a removal. The owner signs acceptance and republishes the follower handles. Existing names are preserved.
4. The guest checks the signed acceptance before recording Following. A guest arriving on a kept page while the host is away may enter on the invitation. Their follow waits for the owner’s issuing browser to return. Pending invited requests stay with the active room across Home listing changes. The guest polls for up to ten minutes and retries the same sealed request on the next visit. Loss of browser data, room expiry or unavailable storage can prevent completion.

The room’s device limit, membership, media delivery and visibility policies are unchanged. Deploy the coordinator before the web client. Earlier tickets with no local handoff record retain their original entry rights without adding new followers.

## Acceptance checks

From `apps/family-pilot`, build with pinned dependencies and the speech model. Run `npm run check`, `npm test` and the [Mac checks](../mac-release-checks.md) for both the reviewed PR and the merge.

- `checks/invited-follow-browser.mjs` checks the optional label, absence from coordinator traffic, both saved lists, a later private room without another invitation and a stranger’s empty directory. It measures five viewport widths.
- `checks/follow-question-browser.mjs` tests required answers, a decline, unlisting mid-follow, a member referral, another guest arriving while the owner is away and the two different decisions on return.
- Use `INVITE_ENGINE=chromium`, `firefox` or `webkit` on those two scripts. For Chromium set `PILOT_BROWSER` to the test binary. Calendar, post, independent entry and held-page scripts cover their own journeys. WebKit and narrow windows are separate from Safari and physical phone acceptance.
- The follow, invitation, room directory, access, restart and AWS adapter tests exercise signed and durable state. Verify the deployed package, public asset hashes and a fresh unlisted production room independently. Use synthetic guests and keep all invitations and logs private.
