# What each football TV label means

[Open the guide](https://www.sameend.com/?guide=football) · [Operator notes](football-guide.md) · [Market directory](football-directory.md) · [Tests](../checks/football-bulletins.test.mjs)

Checked 19 December 2026. All entries are unofficial. A broadcaster can change a listing or impose restrictions.

| On the screen | What was checked | Public day field |
| --- | --- | --- |
| A named match listing | A dated selection for those teams, or a checked entry in the original edition | `fixtures[].tv` |
| Full round or Full season | The provider says that it covers every game in that period. Check its local schedule. | `leads[league].everyGame[market]` and `scope` |
| Try, with an unconfirmed listing | A public report matched by the research step | `fixtures[].tips` |
| Try, with league coverage only | A possible broadcaster based on competition and kick-off slot | `leads[league].markets` |

Select **Match listings only** to hide the last three categories. A missing channel never means that the game cannot be watched. All fixtures still includes matches without coverage. The JSON field `everyGame` gives a service name by market. `scope` is `round` or `season` and applies only to those services for that day. The directory is computed per UTC day. Specific listings take precedence.

## Dated club and broadcaster selections

[Club reports](../infra/football-club-reports.mjs) annotate an existing open fixture only if both teams, the competition, the order and the UTC kick-off match. The announcements apply to the UK unless the entry specifies another market. They do not fill the Irish column by association. No dates or results come from this step.

- [Leeds United](https://www.leedsunited.com/en/news/festive-fixtures-confirmed-for-leeds-united) identified TNT Sports for the Aston Villa trip on 26 December and Sky Sports for Hull on 29 December and Everton on 1 January.
- [Liverpool](https://www.liverpoolfc.com/news/festive-fixtures-updates-three-liverpools-premier-league-games) confirmed Sky Sports against Hull on 26 December, Aston Villa on 30 December and Sunderland on 5 January.
- [Manchester City](https://www.mancity.com/news/mens/city-new-year-and-christmas-fixtures-63924639) identified Sky Sports against Newcastle, Everton, Spurs and Leeds. [Tottenham Hotspur](https://www.tottenhamhotspur.com/news/1089387/fixture-changes-festive-period) also confirmed the City game and the Brighton and Fulham fixtures.
- [Chelsea](https://www.chelseafc.com/en/news/article/chelseas-christmas-and-new-year-fixture-schedule-confirmed) confirmed Sky Sports against Coventry, Ipswich, Newcastle and Crystal Palace.
- [Premier Sports Ireland](https://premiersportsireland.com/) showed Tottenham against Bournemouth in its 26 December live programme at 15:00 on Premier Sports 1. This is a rolling schedule. [Premier Sports](https://www.premiersports.com/us/content/152/rlwc26-on-premier-sports) describes its single Irish Saturday 3pm selection. When that selection is identified for 19 or 26 December, the guide suppresses generic leads for the simultaneous matches.

For other Premier League weeks, [TNT Sports](https://www.tntsports.co.uk/football/premier-league/2023-2024/tnt-sports-extends-uk-premier-league-rights-until-2029_sto9909497/story.shtml) and [Sky Sports](https://www.skysports.com/football/news/13019562/sky-sports-to-show-215-premier-league-games-a-season-from-2025-26) explain the usual UK packages. The guide uses London local times to narrow its best guesses for UK and Irish viewers. Rescheduled games and holidays can be exceptions.

## Every-game offers

The [directory](../infra/football-directory.mjs) keeps these notices distinct from a match assignment. The seasonal notices stop after June 2027, including those whose contracts may last longer.

- [Sky Sports](https://www.skygroup.sky/en-gb/article/all-108-efl-matches-from-three-festive-rounds-exclusively-live-on-sky-sports) announced full coverage of three festive EFL rounds. For existing Championship fixtures only, the dates are 26 and 29 December 2026 and 1 and 2 January 2027. A fixture without a confirmed time keeps its provisional date. This narrow exception can include a UK Saturday afternoon.
- For the Premier League, see [Stan Sport Australia](https://www.stan.com.au/watch/sport/football/premier-league), [Fubo Canada](https://www.fubo.tv/news/canada/how-to-watch-premier-league-canada/), [U-NEXT Japan](https://www.unext.co.jp/en/press-room/premier-league-2024-07-23) and [Sky Sport New Zealand](https://www.sky.co.nz/sports/football).
- [beIN Sports](https://www.beinsports.com/en-mena/football/premier-league/articles-video/bein-media-group-extends-exclusive-broadcast-rights-of-the-premier-league-across-mena-until-2028-2025-06-17) confirmed its Premier League offer. Its [2026/27 announcement](https://www.beinsports.com/en-mena/football/articles-video/european-football-returns-to-bein-sports-for-the-2026-27-season-2026-08-11) also covers La Liga and Ligue 1. The directory retains the selected Middle East and North African markets already used for these leagues.
- [ESPN](https://espnpressroom.com/press-release/espn-presents-the-2026-27-laliga-season-beginning-aug-15/) advertises all La Liga games on ESPN+ in the United States. [A-Leagues](https://aleagues.com.au/more/where-to-watch-aleagues-mens/) and [Sky Sport](https://www.sky.co.nz/sports/football) describe Australian and New Zealand coverage.

## US reports via DeepSeek

The [US table reader](../infra/football-us-reports.mjs) checks a limited number of recent NBC Sports press releases returned by DeepSeek Search. It recognises a Premier League table with an Eastern time heading, a day, kick-off, a pairing and literal service names. It matches these against already scheduled, timed open games using the New York time zone and a short list of team aliases. It drops unfamiliar and restricted services, conflicting rows and ambiguous games. Removing or moving the underlying fixture also invalidates its cached suggestion.

The table check runs on the existing search response. It neither opens a result URL nor makes another model request. The [example announcement](https://www.nbcsports.com/pressbox/press-releases/first-place-arsenal-host-manchester-united-this-sunday-dec-20-at-11-30-a-m-et-on-nbc-peacock-and-telemundo-as-premier-league-festive-fixtures-kicks-off) names the weekend of 19 December. Repeating this with another search depends on what text the provider returns. The [verification notes](../../../docs/verification/world-football-20261219.md) separate the replay from the first hosted search.
