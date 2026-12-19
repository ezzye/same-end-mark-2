import {inPlay, type Fixture} from '../football-fixture.mjs';
import {guideCopy as copy} from './football-guide-copy';
import {marketName, shortMarket, stations, type Clock, type GuideMatch} from './football-guide-model';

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
};

function pairing(game:Fixture, scores:boolean) {
  const title = node('strong', '');
  const show = scores && game.score;
  const middle = show ? node('span', copy.score(show), 'fg-score') : copy.versus;
  title.append(node('bdi', game.home), middle, node('bdi', game.away));
  return title;
}

function expanded(row:Fixture, opts:Rendering) {
  const box = node('div', '', 'fg-detail'), list = node('dl', '');
  if (opts.scores && (inPlay(row) || row.state === 'finished') && !row.score) {
    box.append(node('p', copy.unavailable));
  }
  const markets = new Set(stations(row, '').map(station => station.code));
  if (opts.market && !markets.has(opts.market) && markets.size) box.append(node('p', copy.otherMarkets));
  for (const code of [opts.market, ...[...markets].filter(code => code !== opts.market)]) {
    if (!row.tv[code]) continue;
    const item = node('div', '', 'fg-stations');
    item.dataset.selected = String(code === opts.market);
    item.append(node('dt', marketName(code)), node('dd', row.tv[code].join(' · ')));
    list.append(item);
  }
  if (list.childElementCount) box.append(list);
  const facts = node('div', '', 'fg-facts');
  facts.append(node('span', copy.source(row.sources)));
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

function card(match:GuideMatch, opts:Rendering) {
  const {row, matching, channels} = match;
  const details = node('details', '', 'fg-row');
  details.dataset.live = String(inPlay(row));
  details.dataset.fixture = row.id;
  const summary = node('summary', ''), when = node('span', '', 'fg-when');
  const time = node('time', opts.clock.time(row.at));
  time.dateTime = new Date(row.at).toISOString();
  when.append(time);
  const phase = copy.state(row, opts.now);
  if (phase) when.append(node('small', phase));
  const teams = node('span', '', 'fg-game');
  teams.append(pairing(row, opts.scores), node('span', row.league, 'fg-league'));
  const air = node('span', '', 'fg-air');
  const first = matching[0];
  if (first) {
    const line = node('span', '', 'fg-channel');
    line.append(node('b', shortMarket(first.code)), node('span', first.name));
    const others = [...new Set(channels.filter(item => item.code !== first.code).map(item => shortMarket(item.code)))];
    const extra = channels.filter(item => item.code === first.code).length - 1;
    if (extra) line.append(node('span', copy.otherChannels(extra), 'fg-extra'));
    air.append(line);
    if (others.length) air.append(node('small', copy.elsewhere(others)));
  } else {
    air.classList.add('fg-absent');
    air.textContent = copy.absent(opts.market ? marketName(opts.market) : '');
  }
  summary.append(when, teams, air);
  details.append(summary, expanded(row, opts));
  return details;
}

export function renderMatches(root:HTMLElement, rows:GuideMatch[], opts:Rendering) {
  const expanded = new Set(Array.from(root.querySelectorAll('details[open]'), el => el.getAttribute('data-fixture')));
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
    const details = card(match, opts);
    details.open = expanded.has(match.row.id);
    if (key === match.row.id) restore = details.querySelector(focus?.matches('button') ? 'button' : 'summary');
    content.append(details);
  }
  root.replaceChildren(content);
  restore?.focus({preventScroll:true});
}
