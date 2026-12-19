# Unofficial worldwide football · Verification on 19 December 2026

[Decision](../decisions/156-world-football.md) · [Reader and operator guide](../../apps/family-pilot/docs/football-guide.md) · [Source notes](../../apps/family-pilot/docs/football-world-edition.md) · [TV markets](../../apps/family-pilot/docs/football-directory.md)

## What was measured

A loopback Home and coordinator on macOS used the real open sources and a locally installed DeepSeek R1 8B for picks. The empty-cache run began at 14:44 UTC. It served 36 Saturday games immediately, including 33 with at least one named TV listing. The rolling calendar became available while the model worked. After 71 seconds all 21 calendars had responded and the model had selected three of the existing fixtures. The collector held 217 matches over its 12 UTC dates. The local model supplies picks only. The preview's search stub returns no pages and makes no paid calls.

| December 2026 UTC | Matches | Named TV listing | Final scores | Picks | Body bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fri 18 | 10 | 2 | 5 | 0 | 1,874 |
| Sat 19 | 66 | 33 | 4 | 2 | 5,993 |
| Sun 20 | 53 | 21 | 0 | 1 | 5,168 |
| Mon 21 | 8 | 6 | 0 | 0 | 2,803 |
| Tue 22 | 11 | 9 | 0 | 0 | 1,089 |
| Wed 23 | 5 | 5 | 0 | 0 | 579 |
| Thu 24 | 0 | 0 | 0 | 0 | 475 |

Saturday through Thursday totalled 143 matches and 74 with a listing. The 16,107 body bytes are a size check using the same gzip routine for compressed replies and the original length for plain replies. Headers, the application, other UTC dates a local time zone needs, and server-side traffic are separate. A quiet day can be empty. A listing can cover several markets. Broadcaster leads are excluded from the named-listing count. These figures describe the sample only.

An earlier trial had one Premier League timeout. A second independent calendar now supplies that league if the primary fails with no usable rows. A separate trial revealed duplicate Sevilla entries and inaccurate undated weekend slots. The guide reconciles explicit team aliases and dated selections. Only the same kick-off, competition and ordered pairing can carry a score across sources. See the [earlier evaluation](football-guide-20261219.md) for the distinct scoreboard test.

## Content and design review

The first review used a working tree based on `d19bf2b1`, local app hash `7782f4e6a05c13b2f4894d3485aa263cbaa442f1451b2d4f51ef1dce31fda5a2`, Chrome 159 on macOS, London time, loopback. At 14:32 UTC the local R1 model selected Manchester City v Hull City, RB Leipzig v Borussia Dortmund and Arsenal v Manchester United from actual public fixtures. The independent Editor and the separate usability critic reviewed the delivered text and stills. The recheck at 14:38 used hash `ea3c2f5c7704236c695305762143eba22e13f3e7d4fbd3835117d2eb4cfc1944`. The private review sets were `review2` and `review3`. No raw reports are included here.

- **Read.** The Editor sampled the initial list, Manchester City, Odisha, Peacock search and Friday results against the projected source rows. The Indian suggestions were too definite. The revised wording says the specific game is unconfirmed. The [ISL](https://www.indiansuperleague.com/news/northeast-united-face-in-form-chennaiyin-fc-in-guwahati-test) supports those services for other games. An Australian assignment questioned during review was checked against [Manchester City’s Hull listing](https://www.mancity.com/news/mens/city-v-hull-tv-listings-pl-19-dec-63932956). Past kick-offs now run in ascending order within their sections. Picks explicitly name DeepSeek. The shortlist explains its general criteria. It supplies no individual match analysis.
- **Design.** The critic compared 320, 390 and 1,280 pixel views, both themes, expanded listings, filters and the suggestion form. Repeated upcoming labels and long country lists crowded the phone. The recheck found the revised layout legible and the correction action easy to reach. With no chosen country an overseas channel can appear first. The market code now identifies the TV territory and the clock remains independent. The last refinements include an initially blank comparison selector on widely covered games, a country-prefilled correction form and the UTC feed link.
- **Watch.** Sampled stills only, including `390-first.png`, `390-match.png`, `390-lead.png` and `390-results.png`. Motion, programme playback and pacing were not reviewed.
- **Listen.** Not reviewed. The guide has no programme sound. Enjoyment and a physical phone experience remain unassessed.

## Reproducible checks

- [World guide tests](../../apps/family-pilot/checks/football-world.test.mjs) cover local dates, daylight saving, unofficial versus named channels, duplicate tickets, date-only entries, stale calendars, exact scores, bounded model responses, source text checks, allowance contention, origin checks, the private queue and worker permissions.
- [Browser checks](../../apps/family-pilot/checks/football-world-browser.mjs) use six synthetic days and separate viewer and owner contexts. They test hidden scores, a lead-only market, comparison country, filters, missing games, corrections, authenticated readback, dismissal and absence of feedback from the day response. A WebKit repeat initially missed the owner link as the page filled in. Waiting for the guide, fonts and owner configuration before opening About passed three successive WebKit runs and a Chrome run.
- The [existing guide checks](../../apps/family-pilot/checks/football-guide-browser.mjs) passed in Chrome 159 and WebKit 26.0 across seven widths. The local suite reported 6,612 passes and no skips before the final wording and comparison refinements. Type checking, offline packaging and all 78 football tests passed on the revised tree.

The first PR qualification on `a156c534` failed the existing hard metadata protection test in [selectable clips](../../apps/family-pilot/checks/selectable-clips.test.mjs). The test assumed a unique oldest eligible clip. When two clips shared a millisecond the room correctly broke the tie by clip ID, contradicting that assumption in 12 of 22 forced ties. All 22 runs with distinct times passed. The test now advances its clock by one millisecond per publication. All assertions and the room implementation are unchanged. Twelve consecutive repeats and all 39 selectable clip tests passed locally. The revised commit needs its own full qualification.

This is engineering evidence for the local run. Hosted DeepSeek Search requires its own readback. Release qualification and published commit statuses follow the [Mac process](../mac-release-checks.md). They do not establish programme access, broadcaster entitlement or owner acceptance.

## First publication and readback

The [reviewed head](https://github.com/ezzye/same-end-mark-2/commit/64e184416d3b1fc248ec5f3547426ffdca66b06e) and [merge](https://github.com/ezzye/same-end-mark-2/commit/445edf1195e383839d36e33dbbacf05154e540ab) each passed the Mac qualification with 6,612 Node tests, no skips and 20 Chrome checks. Both GitHub statuses were verified. The deployed server packages matched the reviewed bytes. The [published static site](https://github.com/ezzye/same-end/commit/94a20d20fc2112b8c7074d66ae2bfdb937d94618) matched the reconstructed Home and search pages and both scripts.

At 15:07 UTC all 21 calendar sources responded. The first visit received 36 games during collection. The finished calendar contained 217 fixtures across 12 dates. The 19–24 December day bodies transferred 16,120 bytes for 143 games, with 74 named listings, four final scores and six DeepSeek picks. UK, Irish and US individual listing counts were 47, 42 and 20. Twenty markets had a specific listing. A total of 182 markets had a listing or possible service. DeepSeek returned three searches with seven selected pages and zero accepted extra fixtures. Seven billable-call attempts reserved US$0.026503 against the monthly allowance. This is an estimate, independent of invoiced cost and hosting.

Public readback tested date-only queries, revalidation, the suggestion preflight and rejection of invalid submissions. All successful submission and dismissal tests used an isolated coordinator. Chrome 159 and WebKit 26.0 checked Home, the direct link, Liverpool in the US, Manchester City in Ireland, an India lead and both correction forms. Both browsers offered India as Asia/Calcutta. The revised probe accepted this installed time zone alias and checked the conversion. New York and Sydney displayed Liverpool on different local days. A separate offline clock check sampled 419 zones.

An immediate reload sometimes raised a WebKit error when the outgoing page's directory request was cancelled. Forcing the interruption in an isolated replay reproduced it four times on the previous page and four times on the new one. The directory recovered in all eight cases. A live check of settled reloads received successful directory reads before and after in both engines. No room change was made.

## Broadcast follow-up

No new match channels were present in the original calendar-only projection from 26 December. [Dated annotations and service offers](../../apps/family-pilot/docs/football-bulletins.md) improve that case. Using the same cached open data from 19 December, the projection for 26–31 December included 65 fixtures, ten with a dated assignment and 44 with an assignment or an every-game offer in at least one market. Seventeen announcements matched the calendar from 26 December to 6 January. Projections use a test clock. They are neither a forecast of the next refresh nor proof of viewing rights.

Replaying the public NBC weekend table with the 19–21 December calendar and individual listings withheld matched ten games. The proposed services all appeared in the separately entered listings. The same check passed with normalised whitespace and without column dividers. One negative test initially accepted conflicting time-zone labels. The reader now rejects them. [Automated checks](../../apps/family-pilot/checks/football-bulletins.test.mjs) include made-up rows, daylight saving, ambiguous pairings, conflicting tables, changed times, footnotes, unknown service names and spoofed hosts. No extra provider call or future live match is inferred from this replay.

- **Read.** The independent Editor reviewed UK, Ireland, US and Australian cards against the projection. The samples followed kick-off order. The short round cue needed context. It now identifies the Championship. The first app hash was `a8ec62aaeef0b6d17b43ae0aff90afdcfa931ae691149f381afaa0193b3e3d70`.
- **Design.** A separate usability critic found that the expanded phone card was long and the footer included countries unrelated to the viewer. The revised build labels full-round and full-season coverage and filters schedule links by TV country. At 320, 390 and 1,280 pixels the package notices, exact-only switch, Irish assignment and US lead passed the projected checks. The revised app hash was `42c92792e9fb6bfd3e9df42cbbd9431e9db0b3c6338d8ac7b9c768ab1165ab8a`.
- **Watch.** The Editor viewed five phone stills. No motion, physical handset or programme playback was reviewed.
- **Listen.** Not reviewed. The guide is text only.
