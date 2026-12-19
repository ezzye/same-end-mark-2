# Football on TV

[Open the guide](https://www.sameend.com/?guide=football) · [Home decision](../../../docs/decisions/155-football-guide.md) · [Worldwide feed](../../../docs/decisions/156-world-football.md) · [Checks](../../../docs/verification/world-football-20261219.md)

Choose **TV guide** on Home. Pick a day from yesterday to five days ahead, or select **Next 6 days** to search today and the following five days together. The clock follows your device. A traveller can pick **United States**, type `Peacock` and choose **Europe/London** under **Filters → Kick-off times**. To check Irish coverage, choose **Ireland**, clear the previous query and type a team or service. The links under the results take you to broadcasters’ own schedules. They may require a subscription.

- **TV guide** is our best guess. A named listing can change. **Try** is a possible lead. **Full round** and **Full season** indicate a service that advertises every game in that period. Select **Match listings only** under **Filters** to see just the individual listings. With **All TV countries**, expand a match to compare territories. A **+2 more** beside a station means two more channels in that country. See [TV labels and sources](football-bulletins.md).
- **Picks** is a short list of upcoming games chosen by DeepSeek. **All fixtures** includes matches without local TV information. **Time TBC** means the published day may change. Alternate suppliers can show **On TV** or **Live now**. Live play requires a recent playing or half-time status.
- Enabling **Show scores** reveals available scores in home–away order. Turn it off to hide them again. If the game has started and the source gives no status, the row says **No update**.
- **Use as room name** fills a blank name field. It keeps any existing draft. Creating a room and sharing a source are separate decisions.
- Use **Missing a match?** for a gap, or expand a game and choose **Suggest a correction**. Include a source name, local time and TV country if you know them. Leave out links and personal details.

## Shared worldwide edition

The [private collector](../infra/football-collection.mjs) combines the [open calendar](../infra/football-open.mjs), [checked dates](football-world-edition.md), [country guide](football-directory.md) and [DeepSeek research](../infra/football-research.mjs). The first reader when a refresh is due requests an asynchronous update. Conditional writes prevent separate updates per visitor or day. The normal interval is six hours, two hours when every calendar fails. The server publishes the calendar first on a cold start. It can retain a previous day during an outage. The browser usually rechecks every 30 minutes while visible, every 20 seconds during collection and every two minutes on error. There is no live-score promise.

The 21 calendar sources include open league and cup records, with an additional English Premier League fallback. [OpenLigaDB](https://www.openligadb.de/en/license) supplies selected fixtures and results. The OpenLigaDB portion of the day data is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Its [usage guidance](https://www.openligadb.de/en/terms-of-use) informs our named client, cache, conditional round checks and backoff. We use no club images. Other calendars use [OpenFootball JSON](https://github.com/openfootball/football.json) and [Football.TXT](https://github.com/openfootball/europe). An empty date can be genuine or reflect limited coverage.

The [public day reader](../infra/football-published.mjs) serves `GET /api/football-guide?date=YYYY-MM-DD` on the coordinator. The **JSON feed** link gives the first UTC date selected. For local times, request every UTC day overlapping the local day and filter by local kick-off. A week search sends dates only. In addition to the version 1 rows below, the shared edition includes the following fields.

| Field | Meaning |
| --- | --- |
| `unofficial`, `notice`, `guide` | Keep uncertainty visible. Times are UTC milliseconds. |
| `collected`, `updating`, `partial` | When assembled, whether a refresh is underway and whether the snapshot is degraded. A normal response is still a selection. |
| `leads` | Competition-level reference, URL and possible services by market. Apply the slot checks in [possibleServices](../infra/football-directory.mjs) and prefer a specific listing. |
| `leads[league].everyGame`, `scope` | Optional service names by market with full round or season coverage. Apply to that UTC date only. Keep these distinct from individual match listings. |
| `licence` | Attribution and licence for the OpenLigaDB portion when present. |
| `fixtures[].dateOnly` | Use the UTC date unchanged. Noon UTC is a placeholder with no implied kick-off. |
| `fixtures[].tv`, `fixtures[].tips` | Named match channels and unconfirmed suggestions respectively, keyed by two-letter broadcast market. |
| `fixtures[].researched`, `fixtures[].pick` | Time of public report research when present, and whether shortlisted. A pick carries no claim about a result. |
| `feedback` | The private suggestions service is configured. |

### Cost and operator controls

The hosted `FootballCollection` setting accepts `off` (template default), `open` for calendars and dated selections, or `deepseek` for the additional research step. The packager accepts `PILOT_FOOTBALL_COLLECTION`. A configured external feed takes precedence. The open and DeepSeek modes do not need a scoreboard account or a paid listing API. A separate worker uses the existing protected DeepSeek credential and can read and write only football calendar records. The public function dispatches one random ticket. Neither search terms nor suggestions can change research destinations.

At most twice per 24 hours the worker checks for existing prepaid balance, asks for a shortlist, and runs up to three [searches](https://api-docs.deepseek.com/guides/search/) on rotating sports sites. Only changed, bounded public excerpts from allowed HTTPS hosts can lead to an extraction. Teams, order, date, times and suggested services must have literal support. Search results cannot supply URLs to a browser. The worker stores validated facts and fingerprints, discarding page text and model output. It never requests a score from the model.

The ledger reserves US$0.001 per search attempt and uses the conservative Flash estimate from the [provider router](../infra/ai-provider-router.mjs) for model calls. It stops when another reservation would exceed US$2 in a UTC calendar month. This is an application allowance based on [provider pricing](https://api-docs.deepseek.com/quick_start/pricing/), with no top-ups. It is separate from the provider invoice, the room Editor and AWS fees. Without usable balance or with a failed request the calendar can still refresh. To stop new AI requests for this guide, select `open`. To stop collection, select `off`.

### Private feedback

The coordinator accepts `POST /api/football-feedback` with an allowed origin, no query parameters and a JSON body of at most 2,048 bytes. Supply exactly `date`, `kind` (missing, channel or details), `match`, `country` (may be empty) and `note`. The response to an accepted or duplicate suggestion is 202. Rate limits return 429. The service uses a rotating keyed digest for network rate limiting, up to five accepted submissions per network address per hour and 20 across the site in a rolling hour.

Open **About → Site owner** with the existing site owner key. **Football guide suggestions** lists up to 80 pending suggestions. Check the source and date before updating a selection. Dismiss reviewed entries. The owner view omits suggestions after 14 days. Old rows are pruned on subsequent writes and the inbox has an expiry. Nothing goes to the public feed, room reports, email or a model automatically.

## Run a local preview

After the [build](../../../BUILD.md), run `npm run preview:world` in `apps/family-pilot`. Visit [the loopback guide](http://127.0.0.1:4180/?guide=football). With Ollama and `deepseek-r1:8b` already installed, `npm run preview:world -- --ollama` adds local picks. The preview makes no paid searches. Its private calendar cache is under `.local/football-public-data`. A temporary local `SITE_OWNER_KEY` enables the inbox. Keep that key out of logs and use a test key unrelated to production. Run `npm run test:world` after the build. Set `FOOTBALL_ENGINE=webkit` for the second browser.

### Optional scoreboard evaluation

Follow the [build instructions](../../../BUILD.md) through `npm run build` using the pinned Node version. In `apps/family-pilot`, run `npm run preview:football` and open the [guide on this computer](http://127.0.0.1:4180/?guide=football). Stop with Ctrl+C. Set `PORT` to choose another port.

This specific command runs a loopback-only test coordinator without TURN. It requests public ESPN scoreboard metadata for local evaluation and adds 51 dated selections for 19–23 December 2026. The dated selection has no scores of its own. It expires naturally. After 23 December the preview relies on the scoreboard alone, with much thinner regional listings. The preview command ignores provider settings. Use the normal coordinator to test a configured supplier.

## Choose an ongoing source

The [local coordinator](../server.mjs) and [hosted function](../infra/aws-control.mjs) expose the same small date response. Configure alternative providers on the server. With all settings including the collector off, only the original dated selection is available, labelled **Selected listings**. Other dates are empty.

| Server setting | Behaviour |
| --- | --- |
| `PILOT_FOOTBALL_FEED` | Preferred for a licensed multi-country provider. Set a fixed, trusted HTTPS endpoint in the format below. It replaces all other sources, including the dated selection. Use an operator-controlled adapter for any upstream authentication or format conversion. |
| `PILOT_FOOTBALL_WORLD_KEY` | Optional [World Sports API](https://worldsportsapi.com/docs) key for GB and IE. Requests football listings for each country separately. Keeps scheduled, exact-time games with listed, live, observed or editorial broadcasts in the requested market. Skips inferred entries, replays, highlights and schedules under review. Up to two pages per country. No US or score coverage from this adapter. |
| `PILOT_FOOTBALL_ESPN=1` | Optional best-effort fixtures, status, scores and explicit regional TV metadata. Reads the adjacent US scoreboard days through the server and selects the requested UTC day. Includes US listings when supplied. The public interface can change or become unavailable. Confirm data permissions and reliability before public use. |

The last two settings can be combined. Grant the supplier only the access needed for this use. Check the [World Sports API terms](https://worldsportsapi.com/terms) and [limits](https://worldsportsapi.com/pricing) before enabling it. The vendor allows website use and restricts onward feed or API publication. Confirm that the delivery arrangement is covered. Account limits are shared. The process cache cannot enforce an account-wide limit across cold starts and multiple instances. Use a central, quota-controlled supplier cache for a larger release.

The [stack](../infra/aws-control-template.json) uses `FootballFeed`, `FootballWorldKey` (NoEcho) and `FootballScoreboard`. The [packager](../infra/aws-control-deploy.sh) preserves omitted settings on an existing stack. Use an empty feed or key to clear it and `0` to disable the scoreboard. Keep provider keys out of URLs, the static site and logs. Use the existing protected execution environment for secrets. Packaging with `--prepare` makes no cloud changes. Follow [Mac release checks](../../../docs/mac-release-checks.md) before releasing.

## Hosted day format

The coordinator appends `?date=YYYY-MM-DD` to the configured endpoint. No credentials, query, fragment or redirects are allowed in this endpoint. A browser cannot choose the supplier URL. Send version 1 JSON for the exact UTC day. An example with fictional names and a clock fixed at 12:45 UTC follows.

```json
{
  "version": 1,
  "date": "2026-12-19",
  "asOf": 1797684300000,
  "partial": false,
  "selection": false,
  "fixtures": [{
    "id": "cup-123",
    "at": 1797683400000,
    "home": "North End",
    "away": "Harbour Town",
    "league": "Example Cup",
    "tv": {"GB": ["Example Sport"], "IE": ["Example Two"]},
    "sources": ["Example schedule"],
    "state": "live",
    "checked": 1797684300000,
    "minute": "15",
    "score": [0, 1]
  }]
}
```

- Times are Unix milliseconds. Supply a current `asOf` within the past day, allowing one minute of clock skew. Send at most 500 games and 256 KiB decoded per day. Use stable unique IDs of up to 64 ASCII letters, digits, hyphens or underscores. Duplicate IDs or invalid required fields reject the day.
- Use two-letter uppercase broadcast countries such as `GB`, `IE` and `US`. Use `{}` when no channel is known. Each game needs plain-text team and competition names and at least one source. Only whitelisted fields appear in the response. Omit links, logos and media.
- States are `scheduled`, `live`, `break`, `finished`, `postponed`, `cancelled`, `delayed` or `unknown`. Live and break require a recent `checked` value. A live minute is optional and can include added time, e.g. `45+2`. Include a score only when known. Stale live data over three minutes old loses both live status and score. Postponements and cancellations lose their channel list.
- Use `partial` to flag incomplete results and `selection` for a curated subset. An empty day is a valid response with `fixtures: []`. The [shared reader](../football-fixture.mjs) and [source adapters](../infra/football-sources.mjs) define the detailed limits.

## Transfer and privacy

The browser reads `GET /api/football-guide?date=YYYY-MM-DD` without cookies or referrer. Only dates from three days before to eight days after the current UTC day are accepted. The browser requests the UTC days intersecting the visitor's day, then filters locally across midnight and daylight-saving changes. Country and clock are saved locally. Queries, channels, scores preferences and room details stay out of the request.

The [response](../infra/football-guide.mjs) supports gzip, ETag and 30-second revalidation. The client starts polling when the guide comes into view above the bottom navigation on Home. It pauses when the tab is hidden, the guide leaves view or a dialog opens. With an alternative scoreboard supplier, today's normal refresh interval is two minutes, or one minute with scores enabled during play. Other days and dated selections normally refresh every 15 minutes. Failed updates remove live scores and offer a retry. Existing listings can remain with a warning.

Provider traffic is separate. A warm coordinator reuses each hosted read for one minute, scoreboard reads for one or 30 minutes and regional reads for six or 24 hours. Simultaneous requests share work. Each raw supplemental response is bounded at 4 MiB decoded. The provider can therefore send considerably more than a visitor receives. No room media is part of this path.
