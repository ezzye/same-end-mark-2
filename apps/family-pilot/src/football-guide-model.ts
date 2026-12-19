import {DAY, inPlay, LIVE_AGE, utcDay, type Fixture} from '../football-fixture.mjs';

export type Mode = 'tv' | 'live' | 'all';
export type Filters = {market:string; league:string; channel:string; query:string};
export type Clock = ReturnType<typeof guideClock>;
export type GuideMatch = ReturnType<typeof matchView>;
export const offsets = [-1, 0, 1, 2, 3, 4, 5];
export const primaryMarkets = ['GB', 'IE', 'US'];
const regions = new Intl.DisplayNames(['en-GB'], {type:'region'});
export const marketName = (code:string) => regions.of(code) || code;
export const shortMarket = (code:string) => code === 'GB' ? 'UK' : code;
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

function matchView(row:Fixture, options:Filters, now:number) {
  const channels = stations(row, options.market);
  const names = [row.home, row.away, row.league];
  if (inPlay(row)) names.push('live');
  if (/^(English )?Premier League$/i.test(row.league)) names.push('EPL');
  if (/frauen|women/i.test(row.league)) names.push('women');
  if (row.league === 'Italian Supercoppa') names.push('Italian Super Cup');
  const words = normal(names.join(' '))
    .replace(/\bunited\b/g, 'united utd')
    .replace(/\btottenham hotspur\b/g, 'tottenham hotspur spurs')
    .replace(/\bwomens super league\b/g, 'womens super league wsl');
  const terms = normal(options.query).replace(/\bpeacock ?tv\b/g, 'peacock')
    .split(' ').filter(term => term && term !== 'v' && term !== 'vs');
  const missing = terms.filter(term => !words.includes(term));
  const matching = channels.filter(({code, name}) => {
    if (options.channel && name !== options.channel) return false;
    const alias = code === 'IE' ? 'ROI' : code === 'US' ? 'USA' : '';
    const text = normal([name, code, shortMarket(code), marketName(code), alias].join(' '));
    return missing.every(term => text.includes(term));
  });
  const matches = (!options.league || options.league === row.league) &&
    ((!options.channel && !missing.length) || matching.length > 0);
  const group = inPlay(row) ? 0 : row.state === 'scheduled' && row.at > now ? 1 :
    row.state === 'finished' ? 3 : 2;
  return {row, channels, matching, matches, group};
}

export function filteredGuide(fixtures:Fixture[], options:Filters, now:number) {
  const all = fixtures.map(row => matchView(currentFixture(row, now), options, now)).filter(m => m.matches)
    .sort((a, b) => a.group - b.group || (a.group >= 2 ? b.row.at - a.row.at : a.row.at - b.row.at) ||
      a.row.home.localeCompare(b.row.home));
  return {
    tv:all.filter(match => match.matching.length > 0),
    live:all.filter(match => inPlay(match.row) && (!options.market || match.matching.length > 0)),
    all,
  };
}

export function availableMarkets(fixtures:Fixture[], selected:string) {
  const other = [...new Set([selected, ...fixtures.flatMap(row => Object.keys(row.tv))])]
    .filter(code => code && !primaryMarkets.includes(code))
    .sort((a,b) => marketName(a).localeCompare(marketName(b)));
  return [...primaryMarkets, ...other];
}
