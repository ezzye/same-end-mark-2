# ADR-121 · Planned rooms, in the reader's own time

28 November 2026. Slice 4 of [a small, friendly network](../goals/2026-11-27-small-friendly-network/README.md).

## Decision

- A planned room is a small public card: a title, the planner's nickname and person key, and the instant it is meant to open. The planner's browser signs it with their person key. The coordinator checks the signature before it keeps the card, and each browser checks it again before showing it. Nobody can plan under someone else's key or alter a plan.
- A person can have three plans at a time. A plan can be up to sixty days ahead. It is dropped a day after its time. All plans share one bounded record of at most 150, stored beside the rooms and expired by the table's own time-to-live. A title cannot contain a link. Only the planner can take a plan down, with a second signature. Removal and an expiring withdrawal record commit in one transaction. A retry cannot restore any previously accepted version of that plan. Each withdrawal has its own record and expires one day after the latest time previously accepted for that plan. Withdrawals do not use space in the public list.
- The public list carries `plans` when the coordinator keeps them. A browser shows the Planned section and the Plan a room form only then, so the web client can go out before or after the coordinator.
- Time is kept as an instant and never as a local time. Each reader sees it in their own time zone with the zone named, for example "Sat 5 Dec, 14:30 GMT-5". The planner types the time in their own zone.
- The time zone is part of the person. It is saved with the nickname and keys in the person store and chosen under People. Until someone chooses, it follows the device. It stays in the browser: the coordinator receives instants only, and no time zone.
- A time the clocks skip is refused with a plain message. A time that happens twice when the clocks go back is read as the first of the two.
- Remind me is kept in the browser's local storage and sent nowhere. From half an hour before the time, for a day, a live room with the same title from the verified planner goes to the top of Home and says "You asked for a reminder". Matching ignores case and extra whitespace. A removed plan no longer promotes a room. It is a mark on Home, not an alert. Notifications are slice 5.

## Checked against misuse

- A planned room is public text that needs no live room behind it, so it is a new place to post. The limits are three a person, 150 in all, no links, 80 characters, a day's life after its time, and plans from someone you blocked are not shown to you. A person key costs nothing to make, so these limits slow abuse but do not stop a determined person filling the 150. Report and the site owner's switch (slice 6) are the proper answer; until then an administrative removal needs to preserve equivalent withdrawal records.
- The coordinator verifies Ed25519 signatures with Node's own crypto. It publishes only the six signed fields. Withdrawal records contain an expiry and use a hash of the planner key and plan ID.

## Rollout and verification

Deploy in either order. `checks/planned-rooms.test.mjs` covers time zones and clock changes, the saved zone, signing, the coordinator's limits and the Home view. `checks/room-directory.test.mjs` covers the deployed adapter's storage. The browser journey reads one plan in London, New York and Tokyo time and confirms that no time zone or reminder reaches the coordinator.

**Adversarial review requested:** the plan and unplan signatures, and whether public plans need a tighter limit before Report exists.
