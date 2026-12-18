# ADR-150 · A sample room before anyone arrives

18 December 2026. First implemented locally for review. The subsequent release request includes this change and [public listing search](151-listed-room-search.md).

The [Wattens replay](153-last-kick-at-wattens.md) supersedes the fictional default below. Existing illustrated challenge links still open their original play.

## Decision

Home offers a football moment even when nobody is hosting. Pressing **Play sample room** runs a fictional penalty in the browser. The two cameras share a single trajectory. The goal-line replay holds at the bounce, when the whole ball is behind the line. Picking a verdict is optional. The scripted chat is labelled as a sample. Messages and reactions last only in the local view. No public event, other spectator or real match is implied.

The sample does not create a room, collect media, request a device permission, start a stream, send chat or record participation. Ordinary Home discovery still runs. A deliberate challenge handoff constructs a clean www.sameend.com root URL with only **#call=goal** or **#call=out**. It carries the sender’s verdict without identifying the sender. The receiving UI reveals it after the replay. A fragment can be read and edited, so a call is neither secret nor authenticated. It grants no authority. An invitation, target or hosting credential must never be copied into the challenge. Room links keep their normal entry path.

The sample hands off to the existing room name field. Starting a room still needs an explicit press. Existing privacy defaults, irreversible permissions, follower access, public listing and media delivery rules stay in force. Visitors who have participated see the directory ahead of the sample. An optional email link uses the configured contact address only after real participation, with a fixed subject and no room data. No new telemetry is collected.

## Where the words went

Explore is a separate illustrated page in the existing site-page shell. Hosting settings holds the access choices and the source options appear with a name or on the Room tab. The directory keeps its refresh announcement for assistive technology. The player’s peer count and Bunny controls move to Connection and transfers. Privacy, first-use data notices, failure states, recovery and abuse reporting remain accessible.

## Verification and limits

Run the normal build and Node suite with the pinned transcription model, then run `node checks/sample-room-browser.mjs` from the family pilot. Set `SAMPLE_WEBKIT` to a compatible Playwright WebKit launcher for the second engine. Also check app tabs, personal invitations, approvals, follow removal, listed room naming and camera sharing. These are local synthetic checks. They cannot establish physical-device acceptance, user acquisition or demand. The sample and invitation entry remain under the application’s search exclusion. Only the separate public listing surface changes under ADR-151.
