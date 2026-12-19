import {DAY, inPlay, LIVE_AGE, utcDay, type Fixture} from '../football-fixture.mjs';
import {directoryCountries, directoryFor, possibleServices} from '../infra/football-directory.mjs';

export type Mode = 'tv' | 'live' | 'all' | 'picks';
export type Filters = {market:string; league:string; channel:string; query:string; leads?:boolean};
export type Clock = ReturnType<typeof guideClock>;
export type GuideMatch = ReturnType<typeof matchView>;
export const offsets = [-1, 0, 1, 2, 3, 4, 5];
export const primaryMarkets = ['GB', 'IE', 'US'];
const regions = new Intl.DisplayNames(['en-GB'], {type:'region'});
const regionNames = new Map<string,string>();
export function marketName(code:string) {
  if (!regionNames.has(code)) regionNames.set(code,regions.of(code) || code);
  return regionNames.get(code)!;
}
export const shortMarket = (code:string) => code === 'GB' ? 'UK' : code;
export type Directory = {source:string; url:string; markets:Record<string,string[]>;
  everyGame?:Record<string,string>; scope?:'round'|'season'};
export const providerGuide = (row:Fixture) => directoryFor(row.league, row.at) as Directory | undefined;
const normal = (value:string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’]/g, '').replace(/[^\p{L}\p{N}+]+/gu, ' ').trim();

export function guideClock(zone:string) {
  const options = zone ? {timeZone:zone} : {};
  const calendar = new Intl.DateTimeFormat('en-GB', {...options, year:'numeric', month:'2-digit', day:'2-digit'});
  const time = new Intl.DateTimeFormat('en-GB', {...options, hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
  const day = (ms:number) => calendar.format(ms).split('/').reverse().join('-');
  const shift = (date:string, offset:number) => utcDay(Date.parse(date) + DAY * offset);
  function requestedDays(date:string) {
    // Test both ends of each UTC day. This includes 23/25-hour local days and half-hour offsets.
    return [-1, 0, 1].map(offset => shift(date, offset)).filter(candidate => {
      const start = Date.parse(candidate);
      return day(start) <= date && day(start + DAY - 1) >= date;
    });
  }
  return {day, shift, requestedDays, time:time.format, zone:time.resolvedOptions().timeZone};
}

export function currentFixture(row:Fixture, now:number):Fixture {
  if (inPlay(row) && (!row.checked || now - row.checked > LIVE_AGE)) {
    return {...row, state:'unknown', score:undefined};
  }
  return row;
}

export function stations(row:Fixture, market:string) {
  const codes = market ? [market] : [...new Set([...primaryMarkets, ...Object.keys(row.tv).sort()])];
  return codes.flatMap(code => (row.tv[code] ?? []).map(name => ({code, name})));
}

// These are distinct from the services actually named for this game. Never promote a rights deal to a TV listing.
export function leadsFor(row:Fixture, market:string) {
  if (['postponed','cancelled','delayed'].includes(row.state)) return [];
  const coverage = providerGuide(row), directory = coverage?.markets ?? {};
  const codes = market ? [market] : [...new Set([...Object.keys(row.tips || {}),...primaryMarkets,...Object.keys(directory)])];
  return codes.flatMap(code => {
    if (row.tv[code]?.length) return [];
    const details = row.tips?.[code], full = coverage?.everyGame?.[code];
    const options:string[] = full ? [full] :
      possibleServices(row.league, row.at, row.dateOnly, code, details || directory[code] || [], !!details);
    return options.map(name => ({code,name,specific:!full && !!details && details.includes(name),
      scope:full ? coverage?.scope : undefined}));
  });
}

function matchView(row:Fixture, options:Filters, now:number) {
  const channels = stations(row, options.market);
  const leads = options.leads ? leadsFor(row, options.market) : [];
  const names = [row.home, row.away, row.league];
  if (inPlay(row)) names.push('live');
  if (/^(English )?Premier League$/i.test(row.league)) names.push('EPL');
  if (/frauen|women/i.test(row.league)) names.push('women');
  if (row.league === 'Italian Supercoppa') names.push('Italian Super Cup');
  const words = normal(names.join(' ')).replaceAll('ı','i')
    .replace(/\bmanchester\b/g, 'manchester man')
    .replace(/\bunited\b/g, 'united utd')
    .replace(/\btottenham hotspur\b/g, 'tottenham hotspur spurs')
    .replace(/\bparis saint germain\b/g, 'paris saint germain psg')
    .replace(/\bbayern munchen\b/g, 'bayern munchen munich')
    .replace(/\bbarcelona\b/g, 'barcelona barca')
    .replace(/\binternazionale\b/g, 'internazionale inter milan')
    .replace(/\bwomens super league\b/g, 'womens super league wsl');
  const terms = normal(options.query).replaceAll('ı','i').replace(/\bpeacock ?tv\b/g, 'peacock')
    .split(' ').filter(term => term && term !== 'v' && term !== 'vs');
  const missing = terms.filter(term => !words.includes(term));
  const stationMatches = ({code,name}:{code:string;name:string}) => {
    if (options.channel && name !== options.channel) return false;
    if (!missing.length) return true;
    const alias = code === 'IE' ? 'ROI' : code === 'US' ? 'USA' : '';
    const text = normal([name, code, shortMarket(code), marketName(code), alias].join(' '));
    return missing.every(term => text.includes(term));
  };
  const matching = channels.filter(stationMatches);
  const possible = leads.filter(stationMatches);
  const matches = (!options.league || options.league === row.league) &&
    ((!options.channel && !missing.length) || matching.length > 0 || possible.length > 0);
  const group = row.dateOnly ? 4 : inPlay(row) ? 0 : row.state === 'scheduled' && row.at > now ? 1 :
    row.state === 'finished' ? 3 : 2;
  return {row, channels, matching, possible, matches, group};
}

export function filteredGuide(fixtures:Fixture[], options:Filters, now:number) {
  const all = fixtures.map(row => matchView(currentFixture(row, now), options, now)).filter(m => m.matches)
    .sort((a, b) => a.group - b.group || a.row.at - b.row.at ||
      a.row.home.localeCompare(b.row.home));
  const tv = all.filter(match => match.matching.length > 0 || match.possible.length > 0);
  return {
    tv,
    picks:all.filter(({row,matching,possible}) => row.pick && row.at > now &&
      (!options.market || matching.length > 0 || possible.length > 0)),
    live:all.filter(match => inPlay(match.row) && (!options.market || match.matching.length > 0)),
    all,
  };
}

export function availableMarkets(fixtures:Fixture[], selected:string, worldwide = false) {
  const markets = fixtures.flatMap(row => [...Object.keys(row.tv), ...Object.keys(row.tips ?? {}),
    ...(worldwide ? Object.keys(providerGuide(row)?.markets || {}) : [])]);
  // Retain the country menu on quiet days so a traveller can choose a market before opening the week.
  const directory:string[] = worldwide ? directoryCountries(fixtures[0]?.at ?? Date.now()) : [];
  const other = [...new Set([selected, ...markets, ...directory])]
    .filter(code => code && !primaryMarkets.includes(code))
    .sort((a,b) => marketName(a).localeCompare(marketName(b)));
  return [...primaryMarkets, ...other];
}
