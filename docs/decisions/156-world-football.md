# ADR-156 · An unofficial worldwide football feed

19 December 2026 · Extends [ADR-155](155-football-guide.md) · [Feed contract](../../apps/family-pilot/docs/football-guide.md) · [Evidence](../verification/world-football-20261219.md)

## Owner decision

Make it possible to find a good football match when travelling. Compile a worldwide text guide centrally with DeepSeek, keep costs low, say it is our best guess and accept corrections. Delays and gaps are acceptable. The owner authorised publication on Sameend.com after the [release checks](../mac-release-checks.md).

## What viewers see

Keep the guide on the lower part of Home. Anyone can explore a date, the next six days or a DeepSeek shortlist, with separate TV country and clock choices. No geolocation. A named channel comes from a dated listing or a provider explicitly covering every game. A report found by the model or a league broadcaster directory gives a **Try** suggestion. Show the distinction next to the suggestion. Let viewers hide suggestions. A match can have no TV information.

Display dates with unknown times as provisional. Never turn the calendar's placeholder time into a kick-off. Keep results opt-in. A past start time alone cannot establish a score or live play. DeepSeek can select existing games and extract public fixture reports. It cannot invent scores, promote a lead to a named listing or change an existing timed fixture.

## How the service works

The first visit after the refresh interval obtains one conditional ticket for all viewers and dates. A private worker collects a small rolling calendar from open sources and adds independently checked selections. It consults allow-listed public sports sources through DeepSeek Search, checks extracted text against the supplied evidence and periodically selects fixtures. Visitors read one shared snapshot per UTC day without waiting for all research. When idle there is no polling job.

Keep an independent monthly ledger for the guide. The initial implementation reserves at most US$2 of estimated DeepSeek usage per UTC month and checks for an existing positive balance. There are no automatic purchases. The room Editor's ledger, browser transcription, playback and peer transport are unchanged. Cloud compute, storage and transfer are separate costs.

Only public football facts and fixed source queries go to DeepSeek. A viewer's query, country, clock, room and identity stay out of research. No third-party programme material, playback credentials or protected listings are needed. Retain attribution and publish the OpenLigaDB-derived data under its stated licence.

## Corrections

Anyone can send a missing fixture or correction for manual review. Keep the date, teams, optional country, category and short note in a private inbox. Rate-limit submissions. Only the authenticated site owner can read and dismiss them. Hide entries after 14 days and expire the stored queue. No suggestion changes a public fixture or produces a room moderation alert. The worker cannot read that inbox.

## Rolling coverage after the first selection

On 19 December the first hosted search produced picks and no additional listings. A sample after the dated edition contained no match-level channels. Keep a separate class of broadcaster announcements covering an entire round or season. Such notices can narrow the search without counting as match listings. The calendar can also carry a dated club announcement when the ordered teams and timed fixture agree. A scheduled US match can receive an unconfirmed tip from a recent NBC Sports table returned by DeepSeek Search. Keep the search and spend limits unchanged. See [evidence and day fields](../../apps/family-pilot/docs/football-bulletins.md).

## Release evidence

The implementation, editor review, browser tests, Mac qualifications, production feed, broadcaster availability and owner acceptance are separate evidence. No test of this guide establishes the ability or right to receive or share a programme.
