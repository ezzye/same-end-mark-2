// Individual UK and Irish broadcast selections from clubs and broadcasters.
// They can annotate an existing timed game only, never create or reschedule it.
// See docs/football-bulletins.md for the public evidence and local times.
const notices = [
  ['Leeds United', '2026-12-26T12:30', 'Aston Villa', 'Leeds United', 'TNT Sports'],
  ['Premier Sports Ireland', '2026-12-26T15:00', 'Tottenham Hotspur', 'Bournemouth', 'Premier Sports 1', 'IE'],
  ['Liverpool', '2026-12-26T17:30', 'Hull City', 'Liverpool'],
  ['Manchester City', '2026-12-26T20:00', 'Newcastle United', 'Manchester City'],
  ['Chelsea', '2026-12-27T14:00', 'Coventry City', 'Chelsea'],
  ['Leeds United', '2026-12-29T19:30', 'Hull City', 'Leeds United'],
  ['Tottenham Hotspur', '2026-12-29T19:30', 'Tottenham Hotspur', 'Brighton & Hove Albion'],
  ['Manchester City', '2026-12-29T20:15', 'Everton', 'Manchester City'],
  ['Liverpool', '2026-12-30T20:15', 'Aston Villa', 'Liverpool'],
  ['Chelsea', '2026-12-30T20:15', 'Ipswich Town', 'Chelsea'],
  ['Leeds United', '2027-01-01T20:00', 'Leeds United', 'Everton'],
  ['Chelsea', '2027-01-03T14:00', 'Chelsea', 'Newcastle United'],
  ['Manchester City', '2027-01-03T16:30', 'Manchester City', 'Tottenham Hotspur'],
  ['Liverpool', '2027-01-05T20:15', 'Sunderland', 'Liverpool'],
  ['Chelsea', '2027-01-06T19:30', 'Crystal Palace', 'Chelsea'],
  ['Tottenham Hotspur', '2027-01-06T19:30', 'Fulham', 'Tottenham Hotspur'],
  ['Manchester City', '2027-01-06T20:15', 'Leeds United', 'Manchester City'],
];
const index = new Map(notices.map(([source, instant, home, away, service = 'Sky Sports', market = 'GB']) =>
  [JSON.stringify([Date.parse(instant + 'Z'), home, away]), {source,service,market}]));

export function withClubBroadcast(row) {
  if (row.league !== 'Premier League' || row.dateOnly ||
      !['scheduled','finished'].includes(row.state) ||
      !row.sources.some(s => s === 'OpenFootball' || s === 'OpenLigaDB')) return row;
  const away = row.away === 'AFC Bournemouth' ? 'Bournemouth' : row.away;
  const notice = index.get(JSON.stringify([row.at,row.home,away]));
  if (!notice || row.tv[notice.market]?.length) return row;
  return {...row, tv:{...row.tv,[notice.market]:[notice.service]}, sources:[...new Set([...row.sources,notice.source])]};
}
