# ADR-155 · Football on TV on Home

19 December 2026 · Local pilot decision · [Feed and settings](../../apps/family-pilot/docs/football-guide.md) · [Verification](../verification/football-guide-20261219.md)

[ADR-156](156-world-football.md) adds the owner's subsequent decision to publish an independently compiled guide, with uncertain leads, occasional final scores and private suggestions.

## Finding a match

A traveller may know a team, a competition or a service they can receive. Home keeps room entry and the [sample](150-first-visit.md) near the top. **TV guide** jumps to the lower part of Home, where a seven-day football guide leads with confirmed live matches, followed by upcoming games. The visitor can read the guide before creating or joining a room.

Keep the broadcast country and the clock independent. Someone in Dublin can look up a US channel and read the kick-off in local time. Default to all countries and device time. Remember only those two preferences in the browser. Show a channel with its territory, tell the reader when more channels or countries are listed and expand the match to compare them. Keep matches without listings discoverable in **All fixtures**.

Scores are opt-in on each visit. A kick-off passing on the clock cannot establish play, a score or a result. Suppress stale live scores. Give each expanded match its sources. A listing gives no assurance of a subscription, reception or permission to share a programme.

## Separation from rooms

Fetch only a date from the public coordinator route. Keep search, country, clock and filters local. A visit never needs a provider account. The page contacts no broadcaster until the visitor follows a link. No programme media, chat, invitation, identity, room directory or private-room metadata belongs in listings.

**Use as room name** may prefill an empty name. The visitor remains in control of creation, the rights undertaking, listing, invitations and any source they choose to share. [Listed room search](151-listed-room-search.md) remains separate. An invitation or challenge fragment takes precedence over the direct guide link.

## Supply and release

Use a small, validated, text-only snapshot. A trusted operator can select a hosted feed, or enable individual adapters. Keep credentials in the coordinator. Do not infer a broadcast from a league-wide rights deal or reuse an old listing to fill a quiet day. The pilot includes a dated selection. Ongoing public coverage needs a source authorised for that use, an allowance suited to the traffic, and the normal [release checks](../mac-release-checks.md).
