# Football on TV · Local verification

19 December 2026 · [Decision](../decisions/155-football-guide.md) · [How to run and supply the guide](../../apps/family-pilot/docs/football-guide.md)

## What a visitor received

The local coordinator combined a live scoreboard read with the dated selection. The table records the UTC requests made at 13:09 GMT, with the browser set to London time. **On TV** counts distinct matches with at least one listed broadcaster. A match can appear in several countries. The last column measures just the HTTP response body, excluding headers, the app and supplier traffic. Replies above 750 bytes used gzip.

| December 2026 | Fixtures | On TV | UK | Ireland | US | JSON bytes | Transferred bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sat 19 | 164 | 41 | 19 | 13 | 36 | 30,394 | 5,423 |
| Sun 20 | 98 | 30 | 14 | 14 | 30 | 17,996 | 3,387 |
| Mon 21 | 13 | 4 | 3 | 3 | 4 | 2,623 | 815 |
| Tue 22 | 13 | 7 | 7 | 7 | 1 | 2,773 | 807 |
| Wed 23 | 12 | 5 | 5 | 5 | 0 | 2,305 | 658 |
| Thu 24 | 1 | 0 | 0 | 0 | 0 | 254 | 254 |

The Saturday sample had 25 matches in play or at half-time across the fixture list. It included Australian, Canadian, German and Spanish TV information alongside GB, IE and US. Tuesday also included Italy. Counts can change on the next read. A smaller first selection gave 163 Saturday fixtures and 39 with a listing. The later pass checked all 51 dated fixtures against the merged result for matching times, sides and channels.

## How the selection was checked

These are selected facts for specific dates. No copy of an app screen or recurring scrape supplies the site. Rolling guides change after match day.

- The [Premier League schedule](https://www.premierleague.com/en/news/4675097) and [December changes](https://www.premierleague.com/en/news/4743152/fixture-amendments-for-premier-league-matches-in-december/) supplied UK slots. [NBC Sports](https://www.nbcsports.com/pressbox/press-releases/first-place-arsenal-host-manchester-united-this-sunday-dec-20-at-11-30-a-m-et-on-nbc-peacock-and-telemundo-as-premier-league-festive-fixtures-kicks-off) supplied US stations. For Forest v Everton the later [club announcement](https://www.evertonfc.com/news/2026/november/04/date-for-fleetwood-cup-tie-confirmed-as-forest-clash-moved) superseded the earlier Saturday entry. The guide uses Sunday at 14:00 GMT.
- [Manchester City's international list](https://www.mancity.com/news/mens/city-v-hull-tv-listings-pl-19-dec-63932956) and [match preview](https://www.mancity.com/news/mens/city-v-hull-match-preview-pl-19-dec-63932956) distinguish Ireland's Premier Sports 1 and overseas channels from the absence of a UK live listing.
- [FotMob UK](https://www.fotmob.com/tv-guide/gb) and [Ireland](https://www.fotmob.com/tv-guide/ie) were checked separately for match-specific channels, including La Liga, English domestic games, Germany and the A-Leagues. Cross-checks included [A-League Women](https://aleagues.com.au/more/where-to-watch-aleagues-womens/), [Köln v Stuttgart](https://datencenter.dfb.de/datencenter/google-pixel-frauen-bundesliga/google-pixel-frauen-bundesliga-2026-2027/13-spieltag/1-fc-koeln-vfb-stuttgart-2426905), [Spurs U18](https://www.tottenhamhotspur.com/news/1271742/academy-under-18s-set-for-key-battle-with-blues) and [Reading v Bournemouth U18](https://www.premierleague.com/es/news/4797051/elliot-head-previews-final-u18-clash-of-2026) with the [Reading TV schedule](https://www.live-footballontv.com/reading-on-tv.html).
- Women's Super League checks included [Villa](https://www.avfc.co.uk/news/2026/december/19/women-how-to-watch--aston-villa-v-london-city-lionesses/), [Chelsea](https://www.chelseafc.com/en/news/article/two-chelsea-women-matches-selected-for-tv-broadcast), [City](https://live.mancity.com/news/womens/city-v-everton-match-preview-wsl-2627-63933098) and [Spurs](https://www.tottenhamhotspur.com/news/1271703/spurs-women-manchester-united-vs-spurs-wsl-how-to-watch-team-news-kit-colours-key-information).
- Midweek checks included the [EFL Trophy](https://www.efl.com/news/2026/december/01/jersey-mike-s-trophy--round-of-32-schedule-confirmed-/), [Mansfield](https://www.mansfieldtown.net/news/2026/december/07/stags-v-orient-rearranged/), [Welsh FA](https://faw.cymru/cymru-leagues/news/support-your-local-novira-cymru-premier-club-this-christmas/), [SPFL](https://spfl.co.uk/match-day) and [Inter's broadcaster notice](https://www.inter.it/it/notizie/supercoppa-inter-lazio-supercoppa-italiana-dove-vederla-tv).
- No verified Virgin Media assignment was found for this selection. The official Irish schedule remains accessible. A synthetic Irish test exercises that service name. A fixture calendar alone missed revised times, and a development TV listing sample from [TheSportsDB](https://api.thesportsdb.com/documentation) gave too little coverage to serve as the sole source.

## Acceptance checks

| Check | Local evidence |
| --- | --- |
| [Guide tests](../../apps/family-pilot/checks/football-guide.test.mjs) | 15 checks covered filters, time zones, daylight saving, stale scores, ordered home and away, strict joins, the dated selection, projection, provider failure, privacy, origin handling, gzip and validators. |
| [Browser checks](../../apps/family-pilot/checks/football-guide-browser.mjs) | Chrome and WebKit, light and dark, widths 320, 360, 390, 412, 680, 768 and 1280 px. Checked direct entry, filters and reset, keyboard expansion, pagination, timezone day boundaries, reloading preferences, hidden scores, error recovery, prefill and preserving a draft. No create or join request. |
| Local live integration | Both engines found Liverpool v Spurs using a US Peacock search while retaining 17:30 London time, and Forest v Everton on Ireland's Sky Sports Main Event the next day. A timed WebKit read with scores enabled refreshed after one minute, kept the open match, focus and search, paused when scrolled away, then resumed on return. |
| Neighbouring flows | Chrome passed `sample-room-browser.mjs`, `room-search-browser.mjs` and `app-tabs-browser.mjs`. |
| Build | The pinned model, TypeScript check and offline coordinator packaging ran locally. The hosted handler was exercised with synthetic requests. No AWS or public site change. |

An independent phone review led to clearer market counts, more room for phone filters and a way to close the panel above the results. A separate editor read six actual cards against their projected source rows. The audit covered Perth, Liverpool, Manchester City, Brentford, Spurs U18 and St. Pauli. It found matching sides, competitions, times, scores and stations. The initial count and room action were ambiguous. The new summary separates additional channels from other countries and the action says **Use as room name**. A second read checked the rendered text after those changes. Watching and listening were not reviewed. The guide delivers text only.

An earlier optional-section mount failed in older shell tests. The mount now checks for the actual controls. Early runs also identified missing FFmpeg and FFprobe, a shallow checkout missing the historical client, and changed source or HTML during asset checks. The local rerun used both media tools, the previous client revision and a fresh build. The first visibility probe showed that a 120 px preload margin could keep polling just below a phone screen. The final observer excludes the bottom navigation.

This is local engineering evidence. No physical Android device, live provider key, broadcast playback, subscription, entitlement, production traffic or owner acceptance was tested. The [World Sports API](https://worldsportsapi.com/docs) and operator-hosted feed adapters used contract fixtures. The real scoreboard read is an evaluation of availability at the time. It gives no assurance of ongoing coverage or permission to publish. Public release still requires the [normal checks](../mac-release-checks.md).
