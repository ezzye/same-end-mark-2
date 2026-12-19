# Football on TV

[Home decision](../../../docs/decisions/155-football-guide.md) · [Coverage and verification](../../../docs/verification/football-guide-20261219.md)

Choose **TV guide** on Home. Pick a day from yesterday to five days ahead. The clock follows your device. A traveller can pick **United States**, type `Peacock` and choose **Europe/London** under **Filters → Kick-off times**. To check Irish coverage, choose **Ireland**, clear the previous query and type a team or service. Only channels listed for those fixtures appear in the selector. The links under the results take you to broadcasters’ own schedules. They may require a subscription.

- **On TV** shows games with a channel in the chosen country. With **All countries**, expand a match to compare territories. A **+2 more** beside a station means two more channels in that country.
- **Live now** requires a recent playing or half-time status. With a country selected, it also requires a matching listing. **All fixtures** includes matches without local TV information. The feed can miss a game or broadcaster.
- Enabling **Show scores** reveals available scores in home–away order. Turn it off to hide them again. If the game has started and the source gives no status, the row says **No update**.
- **Use as room name** fills a blank name field. It keeps any existing draft. Creating a room and sharing a source are separate decisions.

## Run a local preview

Follow the [build instructions](../../../BUILD.md) through `npm run build` using the pinned Node version. In `apps/family-pilot`, run `npm run preview:football` and open the [guide on this computer](http://127.0.0.1:4180/?guide=football). Stop with Ctrl+C. Set `PORT` to choose another port.

This specific command runs a loopback-only test coordinator without TURN. It requests public ESPN scoreboard metadata for local evaluation and adds 51 dated selections for 19–23 December 2026. The dated selection has no scores of its own. It expires naturally. After 23 December the preview relies on the scoreboard alone, with much thinner regional listings. The preview command ignores provider settings. Use the normal coordinator to test a configured supplier.

## Choose an ongoing source

The [local coordinator](../server.mjs) and [hosted function](../infra/aws-control.mjs) expose the same small date response. Configure providers on the server. Each setting defaults to off. With all settings off, only the dated selection is available, labelled **Selected listings**. Other dates are empty. Choose a continuing source before public launch.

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

The [response](../infra/football-guide.mjs) supports gzip, ETag and 30-second revalidation. The client starts polling when the guide comes into view above the bottom navigation on Home. It pauses when the tab is hidden, the guide leaves view or a dialog opens. Today's normal refresh interval is two minutes, or one minute with scores enabled during play. Other days and dated selections normally refresh every 15 minutes. Failed updates remove live scores and offer a retry. Existing listings can remain with a warning.

Provider traffic is separate. A warm coordinator reuses each hosted read for one minute, scoreboard reads for one or 30 minutes and regional reads for six or 24 hours. Simultaneous requests share work. Each raw supplemental response is bounded at 4 MiB decoded. The provider can therefore send considerably more than a visitor receives. No room media is part of this path.
