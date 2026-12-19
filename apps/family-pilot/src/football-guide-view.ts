import {inPlay, utcDay, type Fixture} from '../football-fixture.mjs';
import {marketReference} from '../infra/football-directory.mjs';
import {guideCopy as copy} from './football-guide-copy';
import {marketName, providerGuide, shortMarket, stations, type Clock, type GuideMatch} from './football-guide-model';

export function node<K extends keyof HTMLElementTagNameMap>(tag:K, text:string, className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

export function options(select:HTMLSelectElement, first:string, values:string[], selected:string,
  label:(value:string) => string = value => value) {
  const choices = values.map(value => new Option(label(value), value));
  select.replaceChildren(new Option(first, ''), ...choices);
  select.value = selected;
}

type Rendering = {
  market:string; scores:boolean; clock:Clock; now:number; setup:(title:string) => boolean; canHost:boolean;
  range?:boolean; feedback?:(row:Fixture, country:string) => void;
};
const dayLabel = new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',timeZone:'UTC'});
const localDay = (row:Fixture, opts:Rendering) => row.dateOnly ? utcDay(row.at) : opts.clock.day(row.at);

function pairing(game:Fixture, scores:boolean) {
  const title = node('strong', '');
  const show = scores && game.score;
  const middle = show ? node('span', copy.score(show), 'fg-score') : copy.versus;
  title.append(node('bdi', game.home), middle, node('bdi', game.away));
  return title;
}

function expanded(match:GuideMatch, opts:Rendering, savedCountry?:string) {
  const {row,possible} = match;
  const box = node('div', '', 'fg-detail'), list = node('dl', '');
  if (opts.scores && (inPlay(row) || row.state === 'finished') && !row.score) {
    box.append(node('p', copy.unavailable));
  }
  const markets = new Set(stations(row, '').map(station => station.code));
  const first = opts.market || match.matching[0]?.code;
  const others = [...markets].filter(code => code !== first).sort((a,b) => marketName(a).localeCompare(marketName(b)));
  const hidden = node('dl','');
  const compact = (first && !markets.has(first)) || markets.size > 4;
  for (const code of [first, ...others]) {
    if (!row.tv[code]) continue;
    const item = node('div', '', 'fg-stations');
    item.dataset.selected = String(code === opts.market);
    item.append(node('dt', marketName(code)), node('dd', row.tv[code].join(' · ')));
    (compact && code !== first ? hidden : list).append(item);
  }
  if (list.childElementCount) box.append(list);
  const guide = providerGuide(row);
  if (possible.length) {
    const section = node('div','','fg-lead');
    const codes = [...new Set([...possible.map(s => s.code),...(!opts.market && compact ? others : [])])]
      .sort((a,b) => marketName(a).localeCompare(marketName(b)));
    const country = node('select',''), label = node('label',list.childElementCount ?
      'Check another country' : 'Where do you want to watch?','fg-picker');
    const hint = node('p','');
    const a = node('a','');
    a.target = '_blank'; a.rel = 'noreferrer';
    const change = (code:string) => {
      if (!code || row.tv[code]) {
        hint.textContent = code ? row.tv[code].join(' · ') : '';
        a.hidden = true;
        return;
      }
      const names = possible.filter(s => s.code === code);
      const scope = names[0]?.scope;
      const service = names.map(s => s.name).join(' or ');
      const reason = scope === 'round' ? 'Sky covers all Championship games in this round. Check the kick-off.' :
        scope === 'season' ? 'The provider advertises every match. Check the local schedule.' :
        names.some(n => n.specific) ? 'DeepSeek found a possible listing. Check the broadcaster’s schedule.' :
        code === 'IE' && row.league === 'Premier League' && service === 'Premier Sports' ?
          'Only one Saturday 3pm game is selected. We couldn’t confirm which one.' :
          'League coverage only. We couldn’t confirm this match.';
      if (scope) {
        hint.replaceChildren(node('strong',service), node('span',scope === 'round' ? 'Full round' : 'Full season','fg-offer'),
          node('br',''),reason);
      } else hint.replaceChildren(node('strong','Try ' + service + '. '),reason);
      const evidence = marketReference(row.league,code,row.at) || guide;
      a.hidden = !evidence;
      if (evidence) { a.href = evidence.url; a.textContent = evidence.source; }
    };
    if (!opts.market && codes.length > 1) {
      label.append(country);
      // A compact country chooser keeps a worldwide list from pushing the rest of the page off screen.
      country.replaceChildren(new Option('Choose a TV country',''), ...codes.map(c => new Option(marketName(c),c)));
      country.value = savedCountry && codes.includes(savedCountry) ? savedCountry :
        list.childElementCount || codes.length > 5 ? '' : possible[0].code;
      country.addEventListener('change', () => change(country.value));
      section.append(label);
    } else section.append(node('strong',marketName(possible[0].code)));
    change(country.parentElement ? country.value : possible[0].code);
    section.append(hint, a);
    box.append(section);
  }
  if (hidden.childElementCount) {
    const count = hidden.childElementCount;
    const label = 'Show listings in ' + count + (count === 1 ? ' other country' : ' other countries');
    const toggle = node('button',label,'fg-elsewhere');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded','false');
    hidden.hidden = true;
    toggle.addEventListener('click', () => {
      hidden.hidden = !hidden.hidden;
      toggle.setAttribute('aria-expanded',String(!hidden.hidden));
      toggle.textContent = hidden.hidden ? label : 'Hide other listings';
    });
    box.append(toggle,hidden);
  }
  const facts = node('div', '', 'fg-facts');
  facts.append(node('span', copy.source(row.sources)));
  if (opts.feedback) {
    const change = node('button','Suggest a correction','fg-correct');
    change.type = 'button';
    change.addEventListener('click', () => opts.feedback?.(row,box.querySelector('select')?.value || opts.market));
    facts.append(change);
  }
  if (opts.canHost && !['cancelled', 'postponed'].includes(row.state)) {
    const room = node('button', copy.room, 'fg-room');
    room.type = 'button';
    room.addEventListener('click', () => {
      if (!opts.setup(row.home + copy.versus + row.away)) {
        const message = node('span', copy.draft);
        message.setAttribute('role', 'status');
        room.replaceWith(message);
      }
    });
    facts.append(room);
  }
  box.append(facts);
  return box;
}

function card(match:GuideMatch, opts:Rendering, expandedBefore:boolean, savedCountry?:string) {
  const {row, matching, channels} = match;
  const details = node('details', '', 'fg-row');
  details.dataset.live = String(inPlay(row));
  details.dataset.fixture = row.id;
  const summary = node('summary', ''), when = node('span', '', 'fg-when');
  const date = localDay(row,opts);
  if (opts.range) when.append(node('small',dayLabel.format(Date.parse(date))));
  const time = node('time', row.dateOnly ? 'TBC' : opts.clock.time(row.at));
  time.dateTime = row.dateOnly ? date : new Date(row.at).toISOString();
  when.append(time);
  const phase = copy.state(row, opts.now);
  if (phase && !row.dateOnly && match.group !== 1) when.append(node('small', phase));
  const teams = node('span', '', 'fg-game');
  const league = node('span', row.league, 'fg-league');
  if (row.pick && row.at > opts.now) league.prepend(node('span','★ DeepSeek pick · ','fg-star'));
  teams.append(pairing(row, opts.scores), league);
  const air = node('span', '', 'fg-air');
  const first = matching[0];
  if (first) {
    const line = node('span', '', 'fg-channel');
    line.append(node('b', shortMarket(first.code) + (opts.market ? '' : ' TV')), node('span', first.name));
    line.querySelector('b')!.title = marketName(first.code);
    const others = [...new Set(channels.filter(item => item.code !== first.code).map(item => shortMarket(item.code)))];
    const extra = channels.filter(item => item.code === first.code).length - 1;
    if (extra) line.append(node('span', copy.otherChannels(extra), 'fg-extra'));
    air.append(line);
    if (others.length) air.append(node('small', copy.elsewhere(others)));
  } else if (match.possible.length) {
    const lead = match.possible[0];
    if (opts.market || match.possible.length < 6) {
      const line = node('span','','fg-channel');
      line.append(node('b',shortMarket(lead.code)),node('span',(lead.scope ? '' : 'Try ') + lead.name));
      air.append(line,node('small',lead.scope === 'round' ? 'All Championship games this round' :
        lead.scope === 'season' ? 'Every game this season' :
          lead.specific ? 'Unconfirmed listing' : 'League coverage only'));
    } else {
      air.append(node('span','Where to check'),node('small',
        new Set(match.possible.map(s=>s.code)).size + ' countries · Select yours'));
    }
  } else {
    air.classList.add('fg-absent');
    air.textContent = copy.absent(opts.market ? marketName(opts.market) : '');
  }
  summary.append(when, teams, air);
  details.append(summary);
  const reveal = () => {
    if (details.children.length === 1) details.append(expanded(match,opts,savedCountry));
  };
  if (expandedBefore || match.possible.length < 6) reveal();
  else {
    summary.addEventListener('click',reveal,{once:true});
    details.addEventListener('toggle',() => { if (details.open) reveal(); });
  }
  details.open = expandedBefore;
  return details;
}

export function renderMatches(root:HTMLElement, rows:GuideMatch[], opts:Rendering) {
  const expanded = new Set(Array.from(root.querySelectorAll('details[open]'), el => el.getAttribute('data-fixture')));
  const countries = new Map(Array.from(root.querySelectorAll('details[open]'),
    el => [el.getAttribute('data-fixture'), el.querySelector('select')?.value]));
  const focus = document.activeElement;
  const key = focus?.closest('details.fg-row')?.getAttribute('data-fixture');
  const content = document.createDocumentFragment();
  let last = -1;
  let restore:HTMLElement | null = null;
  for (const match of rows) {
    if (match.group !== last) {
      last = match.group;
      const heading = node('h3', copy.groups[last], 'fg-group');
      heading.dataset.group = String(last);
      content.append(heading);
    }
    const details = card(match, opts, expanded.has(match.row.id), countries.get(match.row.id));
    if (key === match.row.id) {
      const target = focus?.matches('.fg-correct') ? '.fg-correct' : focus?.matches('.fg-room') ? '.fg-room' :
        focus?.matches('select') ? 'select' : 'summary';
      restore = details.querySelector(target);
    }
    content.append(details);
  }
  root.replaceChildren(content);
  restore?.focus({preventScroll:true});
}
