// An independently checked, dated selection, never a repeating schedule or a source of scores.
// References and date conflicts are recorded in docs/verification/football-guide-20261219.md.
const premier = 'Premier League';
const sky = ['Sky Sports Premier League', 'Sky Sports Main Event', 'NOW'];
const skyPremier = ['Sky Sports Premier League', 'NOW'];
const skyPlus = ['Sky Sports+', 'NOW'];
const skyMain = ['Sky Sports Main Event', 'NOW'];
const ukTnt = ['TNT Sports 1', 'TNT Sports Ultimate', 'HBO Max'];
const nbc = ['Peacock', 'NBC', 'Telemundo'];
const usa = ['USA Network', 'Universo'];
const leagueSources = ['Premier League', 'NBC Sports'];
const guide = ['FotMob'];
const au = ['Paramount+', '10 Streaming'];
const wsl = "Women's Super League";
const skyBoth = {GB:skyPlus, IE:skyPlus};
const skyMix = ['Sky Sports Premier League', 'Sky Sports Mix', 'NOW'];
const premierSports = {GB:['Premier Sports 1', 'Premier Sports Player', 'LaLigaTV'], IE:['Premier Sports 1', 'NOW']};
const scotland = {GB:['SPFL Player'], IE:['SPFL Player']};
const eflSources = ['EFL', 'FotMob'];
const spflSources = ['SPFL', 'FotMob'];
// Spain's match-specific assignments for round 17. LaLiga also lists all 380 games on ESPN+ in the US.
const spanishTv = {
  Sevilla:['DAZN', 'DAZN en abierto'], Valencia:['Movistar LaLiga'], Osasuna:['Movistar LaLiga'],
  Barcelona:['Movistar LaLiga'], 'Rayo Vallecano':['DAZN'],
  'Celta Vigo':['Movistar LaLiga', 'Movistar Plus+', 'Orange Fútbol 1'],
  'Alavés':['Movistar LaLiga'], Deportivo:['DAZN'], 'Athletic Club':['DAZN'],
};

function game(id, kickoff, home, away, league, tv, sources) {
  if (league === 'La Liga' && Object.hasOwn(spanishTv,home)) {
    tv = {...tv, ES:spanishTv[home], US:['ESPN+']};
    sources = [...sources, 'LaLiga'];
  }
  return {
    id:typeof id === 'number' ? 'espn-' + id : id,
    at:Date.parse('2026-12-' + kickoff.replace(' ', 'T') + ':00Z'),
    home, away, league, tv, sources, state:'scheduled'
  };
}

const edition = [
  game(401913220, '19 05:55', 'Melbourne City', 'Melbourne Victory', 'A-League Women',
    {GB:['TNT Sports 3'], IE:['TNT Sports 3'], AU:au}, ['A-Leagues', 'FotMob']),
  game(401913219, '19 06:00', 'Canberra United', 'Newcastle Jets', 'A-League Women',
    {GB:['TNT Sports 5'], IE:['TNT Sports 5'], AU:au}, ['A-Leagues', 'FotMob']),
  game(401913218, '19 11:00', 'Perth Glory', 'Western Sydney Wanderers', 'A-League Women',
    {GB:['TNT Sports 2', 'TNT Sports 6', 'HBO Max'], IE:['TNT Sports 2', 'NOW'], AU:au}, ['A-Leagues', 'FotMob']),
  game('academy-20261219-tot-che', '19 11:00', 'Tottenham Hotspur U18', 'Chelsea U18', 'U18 Premier League',
    {GB:['SPURSPLAY', 'CFC+']}, ['Tottenham Hotspur', 'FotMob']),
  game('academy-20261219-rea-bou', '19 11:00', 'Reading U18', 'AFC Bournemouth U18', 'U18 Premier League',
    {GB:['AFCBTV']}, ['Premier League', 'Live Football On TV']),
  game('dfb-2426905', '19 11:00', 'FC Köln', 'VfB Stuttgart', 'Frauen-Bundesliga',
    {GB:['DAZN'], DE:['MagentaSport', 'DAZN']}, ['DFB', 'FotMob']),
  game(401885019, '19 12:00', 'St. Pauli', 'Hertha Berlin', '2. Bundesliga',
    {GB:['Bundesliga App']}, guide),
  game(401879203, '19 12:30', 'Brentford', 'Newcastle United', premier,
    {GB:ukTnt, IE:['TNT Sports 1', 'NOW'], US:usa}, [...leagueSources, 'FotMob']),
  game(401880088, '19 12:30', 'Birmingham City', 'West Ham United', 'EFL Championship',
    {GB:['ITV1', 'ITVX', 'Sky Sports Football'], IE:['Sky Sports Football', 'NOW']}, guide),
  game(401880080, '19 12:30', 'Swansea City', 'Preston North End', 'EFL Championship',
    skyBoth, guide),
  game(401880079, '19 12:30', 'Watford', 'Bolton Wanderers', 'EFL Championship',
    skyBoth, guide),
  game(401902841, '19 12:45', 'Aston Villa', 'London City Lionesses', wsl,
    {GB:skyPremier, IE:skyPremier}, ['Aston Villa', 'FotMob']),
  game(401902844, '19 12:45', 'Brighton & Hove Albion', 'Chelsea', wsl, {GB:['Sky Sports']}, ['Chelsea']),
  game(401882758, '19 13:00', 'Sevilla', 'Racing Santander', 'La Liga',
    {GB:['LaLigaTV', 'Premier Sports Player'], ZA:['SuperSport LaLiga']}, [...guide,'SuperSport']),
  game(401878740, '19 15:00', 'Bournemouth', 'Coventry City', premier,
    {US:['Peacock'], ZA:['Maximo 1']}, [...leagueSources,'SuperSport']),
  game(401879201, '19 15:00', 'Leeds United', 'Fulham', premier,
    {US:usa, ZA:['SuperSport Football']}, [...leagueSources,'SuperSport']),
  game(401879199, '19 15:00', 'Manchester City', 'Hull City', premier,
    {IE:['Premier Sports 1', 'NOW'], US:['Peacock', 'NBCSN'], ES:['DAZN'], DE:['Sky Go'], CA:['DAZN', 'Fubo'],
      BR:['Disney+ Premium'], FR:['Canal+ Foot'], DK:['Viaplay'], IN:['Star Sports Select HD1'],
      PK:['Star Sports Select HD1'], EG:['beIN Sports HD 1'], CO:['Disney+ Premium Sur'], AU:['Stan Sport'],
      ZA:['SuperSport Premier League'], NZ:['Sky Sport Premier League'], NG:['SuperSport MaXimo 2']},
    ['Manchester City', 'NBC Sports', 'FotMob','SuperSport']),
  game(401882757, '19 15:15', 'Valencia', 'Espanyol', 'La Liga',
    {ZA:['SuperSport LaLiga']}, ['SuperSport']),
  game(401879200, '19 17:30', 'Liverpool', 'Tottenham Hotspur', premier,
    {GB:sky, IE:sky, US:nbc}, [...leagueSources, 'FotMob']),
  game(401882760, '19 17:30', 'Osasuna', 'Villarreal', 'La Liga',
    {GB:['LaLigaTV', 'Premier Sports 2'], IE:['Premier Sports 2', 'NOW']}, guide),
  game(401884699, '19 17:30', 'RB Leipzig', 'Borussia Dortmund', 'Bundesliga',
    {GB:['Sky Sports Football', 'NOW'], IE:['Sky Sports Football', 'NOW']}, guide),
  game(401882762, '19 20:00', 'Barcelona', 'Real Sociedad', 'La Liga', {GB:['Disney+'], IE:['Disney+']}, guide),
  game(401892118, '20 08:00', 'Adelaide United FC', 'Newcastle Jets', 'A-League Men',
    {GB:['TNT Sports 4', 'HBO Max'], IE:['TNT Sports 4', 'NOW']}, guide),
  game(401902839, '20 12:00', 'Manchester City', 'Everton', wsl,
    {GB:skyMix, IE:skyMix}, ['Manchester City', 'FotMob']),
  game(401902843, '20 12:00', 'Charlton Athletic', 'Arsenal', wsl, skyBoth, guide),
  game(401882759, '20 13:00', 'Rayo Vallecano', 'Málaga', 'La Liga', premierSports, guide),
  game(401878739, '20 14:00', 'Brighton & Hove Albion', 'Ipswich Town', premier,
    {GB:skyPremier, IE:skyPremier, US:usa}, [...leagueSources, 'FotMob']),
  game(401878738, '20 14:00', 'Sunderland', 'Crystal Palace', premier,
    {GB:skyPlus, IE:skyPlus, US:['Peacock']}, [...leagueSources, 'FotMob']),
  game(401879198, '20 14:00', 'Nottingham Forest', 'Everton', premier,
    {GB:skyMain, IE:skyMain, US:['Peacock', 'NBCSN']}, ['Everton', 'NBC Sports', 'FotMob']),
  game(401902838, '20 14:00', 'West Ham United', 'Birmingham City', wsl,
    {GB:[...skyPlus, 'WSL YouTube'], IE:skyPlus}, guide),
  game(401902840, '20 14:00', 'Liverpool', 'Crystal Palace', wsl,
    {GB:[...skyPlus, 'WSL YouTube'], IE:skyPlus}, guide),
  game(401902842, '20 14:30', 'Manchester United', 'Tottenham Hotspur', wsl,
    {GB:['BBC iPlayer', 'BBC Red Button', 'BBC Sport', 'Sky Sports Mix', 'NOW'],
      IE:['Sky Sports Mix', 'Sky Sports+', 'NOW']}, ['Tottenham Hotspur', 'FotMob']),
  game(401882764, '20 15:15', 'Celta Vigo', 'Atlético Madrid', 'La Liga', premierSports, guide),
  game(401879204, '20 16:30', 'Arsenal', 'Manchester United', premier,
    {GB:sky, IE:sky, US:nbc}, [...leagueSources, 'FotMob']),
  game(401882766, '20 17:30', 'Alavés', 'Elche', 'La Liga', premierSports, guide),
  game(401882763, '20 20:00', 'Deportivo', 'Real Madrid', 'La Liga', premierSports, guide),
  game(401892117, '21 08:00', 'Macarthur FC', 'Central Coast Mariners FC', 'A-League Men',
    {GB:['TNT Sports 1', 'TNT Sports 2', 'HBO Max'], IE:['TNT Sports 1', 'TNT Sports 2', 'NOW']}, guide),
  game(401882765, '21 20:00', 'Athletic Club', 'Real Betis', 'La Liga', premierSports, guide),
  game(401879202, '21 20:00', 'Chelsea', 'Aston Villa', premier,
    {GB:sky, IE:sky, US:usa}, [...leagueSources, 'FotMob']),
  game(401936555, '22 19:00', 'Wycombe Wanderers', 'Arsenal U21', 'EFL Trophy', skyBoth, eflSources),
  game(401936562, '22 19:00', 'Barnet', 'Leicester City', 'EFL Trophy', skyBoth, eflSources),
  game(401936573, '22 19:00', 'Luton Town', 'Crystal Palace U21', 'EFL Trophy', skyBoth, eflSources),
  game(401936575, '22 19:00', 'Notts County', 'Blackpool', 'EFL Trophy', skyBoth, eflSources),
  game(401880833, '22 19:45', 'Mansfield Town', 'Leyton Orient', 'EFL League One', skyBoth,
    ['Mansfield Town', 'FotMob']),
  game('cymru-20261222-cae-hav', '22 19:45', 'Caernarfon Town', 'Haverfordwest County', 'Cymru Premier',
    {GB:['Cymru Football TV'], IE:['Cymru Football TV']}, ['FAW', 'FotMob']),
  game(401928184, '22 20:00', 'Internazionale', 'Lazio', 'Italian Supercoppa',
    {GB:['Premier Sports 1', 'Premier Sports Player'], IE:['Premier Sports 1', 'NOW'],
      IT:['Canale 5', 'Mediaset Infinity']}, ['Inter', 'FotMob']),
  game(401878500, '23 19:45', 'Ayr United', 'Greenock Morton', 'SPFL Championship', scotland, spflSources),
  game('spfl-20261223-all-eas', '23 19:45', 'Alloa Athletic', 'East Fife', 'SPFL League One', scotland, spflSources),
  game('spfl-20261223-ros-mon', '23 19:45', 'Ross County', 'Montrose', 'SPFL League One', scotland, spflSources),
  game('spfl-20261223-elg-for', '23 19:45', 'Elgin City', 'Forfar Athletic', 'SPFL League Two', scotland, spflSources),
  game('spfl-20261223-str-ann', '23 19:45', 'Stranraer', 'Annan Athletic', 'SPFL League Two', scotland, spflSources),
];

export function editorialGames(day) {
  return edition.filter(row => new Date(row.at).toISOString().slice(0, 10) === day);
}
