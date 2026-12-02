# ADR-127 · Private by default, unlocked by an undertaking, and the stream first

1 December 2026. Owner decisions of the same date. This changes [ADR-088](088-room-presence-and-admission.md) and [ADR-126](126-streaming-mode.md) only where it says so. Follow ([ADR-118](118-follow.md), [ADR-119](119-sealed-requests.md), [ADR-122](122-rooms-for-followers.md)) is unchanged for every room.

## What the owner asked for

Make Same End more private, and put streaming video first: other features are secondary and give way to keep the stream working.

| | A new room (private) | After the undertaking (unlocked) |
|---|---|---|
| Device slots | 4: the owner and 3 others | Up to 8: the owner and 7 others |
| The owner's invitation | Works | Works |
| Download of a post's picture, sound or video | Hidden | Shown |
| Share, member links and post links | Hidden | Shown |
| The room list on Home | Never | The owner may list it |
| Following | Unchanged | Unchanged |

The undertaking is ticked when setting up a room. There is one:

1. "I own this content and so can share it freely."

## Decision

### The coordinator decides the level

- A room record gains `undertakings: {ownContent: true, atMs}` when its owner gives the undertaking. Nothing else unlocks a room. `roomUnlocked`, `roomSlots` and `roomFullForViewer` in `infra/room-directory.mjs` are the only places that read it. Both coordinators use them.
- The owner's browser sends the directory action `undertakings` with `ownContent: true` and the host token, straight after the room starts and before any listing. A lasting page keeps the undertaking with its listing state between visits (`infra/page-directory-state.mjs`), and the local coordinator keeps it in its snapshot.
- **Slots.** A follower device is refused with `room-full` when the room already has three (private) or seven (unlocked). One slot is always the owner's, present or away. A returning browser session replaces itself and takes no extra slot. The hosted coordinator checks when it issues a ticket and again, against the room record, when the socket connects, so two tickets for one free slot admit one device. This replaces "no limit" in ADR-088 and ADR-126. Membership paging stays as it is.
- **Listing.** `listing` with `listed: true` is refused without the undertaking. A listing saved before this release is not shown on Home, takes no requests from strangers and has no cover until its owner gives the undertaking. Hiding a listing always works.
- **Member and post links.** `direct-create` and `direct-enable` are refused in a private room, and an earlier member or post link cannot admit a stranger while the room is private. Earlier public approvals and saved public sessions also require an unlocked room. The owner's invitation and current private follower grants continue to work. `direct-status` reports `enabled`, `unlocked` and `slots`. Unlocking turns links on unless the owner had turned them off.
- **Members are told.** The welcome and the membership refresh carry `roomAccess: {unlocked, slots}` beside the room title. `/api/config` carries `roomUndertakings: 1`.
- The undertaking is not withdrawn. An owner who wants less turns off the listing, the links or sharing outside the room, as before.

### The browser hides what a private room does not offer

- **Setting up.** The start panel and the lasting-page form show "A new room is private" with the undertaking. Until it is ticked, "List this room" and "Allow room members to share…" are off and cannot be turned on. Listing is no longer ticked for the owner: it is a second, separate choice.
- **In a private room** `body.room-private` hides every Share, Send video and post-link button (`[data-action^="share-"]`, `[data-action="send-video"]`), which is where every download sits. The handlers refuse as well, the owner's browser gives no consent for sharing outside the room, and a member's Copy room link and Share room are not offered. The owner's own invitation is unchanged.
- **Unlocking later.** Room settings → Room access shows "This room is private" with the same undertaking and an Unlock button. People already in the room see sharing after they next reconnect; the coordinator and the owner's browser enforce the level at once.
- **Rollout.** A browser that sees no `roomUndertakings` in the config behaves as before, so the coordinator is deployed first. A cached older page with the new coordinator gets a private room: its listing is refused and its links report "disabled by the host".

### The stream first

ADR-126 already makes automatic copies of posts wait while the live picture is working for a viewer. It released them when the picture was set aside for arriving too slowly, or the page went out of sight. That is when the room has least upload to spare, and a viewer fetching post video then takes it from the sharer and from the viewers passing the picture on.

- `liveHoldsPostVideo` in `src/stream-readiness.ts`: while a live picture is running in the room and the viewer has not turned it off, automatic copies of posts' **video** wait, including for a Room Keeper with full copies enabled and when the picture is too slow here or the page is out of sight. A viewer can still explicitly play or keep a particular post. This narrows the owner's decision in ADR-126 that automatic posts stop waiting for a page out of sight: words, pictures and sound still stop waiting; video does not.
- A viewer who paused the picture, or whose device cannot play it, is released as before. Words, pictures, sound and any post the viewer chooses to play are not held by this rule.
- `posts.holdAutomaticVideoWhileLive` in `streaming-config.json` turns it off. A config without the setting keeps the stream first.

## What this does not do

- The undertaking is a statement by the owner. The site cannot see what is shared and does not check it.
- Hiding Share and download does not stop a screenshot or a recording. About already says so.
- It does not change who a follower is, what a follower sees on Home, or how a follower asks to enter. A follower who is let in still needs a free slot.
- The stream rule has not been measured. It follows from the upload measurements in ADR-126 and needs a `npm run lab:stream` comparison with the setting on and off before its benefit is claimed.

## Verification

- `checks/private-rooms.test.mjs`: on the hosted adapter and the local coordinator, four and eight slots, the owner's slot, a returning session, two tickets for one slot, refusal of listing and links, the exact undertaking, older listings and links staying shut, and what members are told.
- `checks/room-access.test.mjs`: the owner's settings: private without the undertaking, the undertaking recorded before a listing, an unconfirmed undertaking, unlocking from settings, and an older coordinator.
- `checks/streaming-units.test.mjs`: the stream rule and its setting.
- Coordinator checks written before this decision (`room-directory`, `aws-control`, `control`, `persistent-page-coordinator`, `local-room-restart`, `tracker-recovery-r115`, `report`) call `roomPolicyForChecks` to run with every room unlocked, so they still cover listing, links and large memberships. The coordinators never call it.
- `checks/private-room-browser.mjs`: an ordinary owner invitation, four and eight device slots, refusal of the next device at both limits, guest sharing access, two-way chat, reuse of a free slot and separate listing consent. The production check can also use an attached Android Chrome guest.
- `checks/kept-page-share-browser.mjs`: private saved-post sharing and download guards, unlocked share controls and byte-verified JPEG/MP4 downloads.
- Before deploying, qualify the reviewed PR head and the merged commit. Publish the verified coordinator code before Pages, then check the live manifest, admission and playback.

## Changed by ADR-128

2 December 2026. [ADR-128](128-entry-by-approval.md) makes the sharer's invitation work once, and a listing or a member's link lead to Ask to follow. Everything here stands, including that a room is listed only after the undertaking.

The same day's [streaming bandwidth decision](126-streaming-mode.md#sharing-bandwidth-with-room-objects-2-december-2026) supersedes the full-broadcast hold on automatic video copies. The room gives live video first use of the link and resumes object transfers during the broadcast when capacity permits.
