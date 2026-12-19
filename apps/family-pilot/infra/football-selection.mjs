import {DAY, utcDay} from '../football-fixture.mjs';
import {editorialGames} from './football-edition.mjs';
import {worldEdition} from './football-world-edition.mjs';
import {windowStart} from './football-open.mjs';

// Explicit aliases suppress a duplicate calendar slot. Never use them to carry a score to a new time.
const names = {
  'La Liga': {
    'Real Betis Balompié':'Real Betis', 'Deportivo Alavés':'Alavés', 'RCD Espanyol de Barcelona':'Espanyol',
    'CA Osasuna':'Osasuna', 'Real Sociedad de Fútbol':'Real Sociedad', 'RC Celta de Vigo':'Celta Vigo',
    'Club Atlético de Madrid':'Atlético Madrid', 'Rayo Vallecano de Madrid':'Rayo Vallecano',
    'RC Deportivo La Coruña':'Deportivo', 'Real Racing Club de Santander':'Racing Santander', 'Sevilla FC':'Sevilla',
  },
  'Serie A': {
    'Frosinone Calcio':'Frosinone','SS Lazio':'Lazio','US Lecce':'Lecce','FC Internazionale Milano':'Inter Milan',
    'US Sassuolo Calcio':'Sassuolo','Parma Calcio 1913':'Parma','Como 1907':'Como','AS Roma':'Roma',
    'ACF Fiorentina':'Fiorentina','Bologna FC 1909':'Bologna','Torino FC':'Torino','Cagliari Calcio':'Cagliari',
    'Venezia FC':'Venezia','AC Monza':'Monza','Genoa CFC':'Genoa','Udinese Calcio':'Udinese',
    'Atalanta BC':'Atalanta','SSC Napoli':'Napoli',
  },
  '2. Bundesliga':{'FC St. Pauli':'St. Pauli', 'Hertha BSC':'Hertha Berlin'},
  'EFL Championship':{'Swansea City AFC':'Swansea City'},
  'Premier League':{'AFC Bournemouth':'Bournemouth'},
  'Süper Lig':{
    Kasimpasa:'Kasımpaşa', 'Atiker Konyaspor':'Konyaspor', 'BB Erzurumspor':'Erzurumspor',
    'Aytemiz Alanyaspor':'Alanyaspor', 'Gençlerbirligi':'Gençlerbirliği',
  },
};

function team(name, league) {
  const aliases = Object.hasOwn(names, league) && names[league];
  if (aliases && Object.hasOwn(aliases, name)) return aliases[name];
  if (league === 'La Liga') return name.replace(/^FC /,'').replace(/ CF$/,'');
  return league === 'EFL Championship' || league === 'Serie A' ? name.replace(/ FC$/,'') : name;
}

export function pairingKey(row) {
  return JSON.stringify([row.league, team(row.home, row.league), team(row.away, row.league)]);
}

export function datedSelection(day) {
  return [...editorialGames(day), ...worldEdition(day)];
}

export function selectionWindow(now) {
  return Array.from({length:12}, (_,i) => datedSelection(utcDay(windowStart(now) + i * DAY))).flat();
}

export function reconcileOpen(open, dated) {
  const byPairing = new Map(dated.map(row => [pairingKey(row), row]));
  return open.flatMap(row => {
    const other = byPairing.get(pairingKey(row));
    if (!other || Math.abs(row.at - other.at) > 4 * DAY) return [row];
    // A subsequent specific announcement can supersede a provisional weekend date.
    if (row.dateOnly || row.at !== other.at) return [];
    return [{...row, id:other.id, home:other.home, away:other.away}];
  });
}
