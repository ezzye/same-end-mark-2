import {FOOTBALL_PATH, inPlay, readGuide, readGuideJson, type Fixture} from '../football-fixture.mjs';
import {roomRequestUrl} from './control-origin';
import {guideCopy as copy} from './football-guide-copy';
import {availableMarkets, filteredGuide, guideClock, marketName, offsets, stations, type Mode}
  from './football-guide-model';
import {node, options, renderMatches} from './football-guide-view';

type Mount = {origin:string; setup:(title:string) => boolean; canHost:() => boolean};
type Snapshot = {asOf:number; selection:boolean; partial:boolean; fixtures:Fixture[]};
const pageSize = 10;
const preferenceKey = 'same-end-football-v1';

function preferences() {
  let market = '', zone = '';
  try {
    const stored = JSON.parse(localStorage.getItem(preferenceKey) || '{}');
    if (typeof stored.market === 'string' && /^[A-Z]{2}$/.test(stored.market)) market = stored.market;
    if (typeof stored.zone === 'string' && stored.zone.length < 80) zone = guideClock(stored.zone).zone;
  } catch { /* Local preferences are optional. */ }
  return {market, zone};
}

const city = (zone:string) => zone.split('/').pop()!.replaceAll('_', ' ');
const sorted = (values:string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));

export function mountFootballGuide({origin, setup, canHost}:Mount) {
  const guide = document.getElementById('football-guide'), jump = document.getElementById('football-jump');
  // Older Home shells and embedded test views can lack this optional section.
  if (!guide?.querySelector?.('#fg-modes') || !jump?.addEventListener) return;
  const element = <T extends HTMLElement = HTMLElement>(id:string) => guide.querySelector<T>('#fg-' + id)!;
  const title = element('title'), days = element('days'), optionsBox = element('options');
  const search = element<HTMLInputElement>('query'), scores = element<HTMLInputElement>('scores');
  const refresh = element<HTMLButtonElement>('refresh'), more = element<HTMLButtonElement>('more');
  const clear = element('clear'), retry = element('retry'), updated = element('updated'), status = element('status');
  const market = element<HTMLSelectElement>('market'), league = element<HTMLSelectElement>('league');
  const channel = element<HTMLSelectElement>('channel'), zone = element<HTMLSelectElement>('zone');
  const filters = element('filters'), results = element('matches'), apply = element('apply');
  const modes = Array.from(element('modes').querySelectorAll<HTMLButtonElement>('button'));
  const base = roomRequestUrl(FOOTBALL_PATH, origin);
  const prefs = preferences();
  const local = guideClock('');
  const commonZones = ['Europe/London', 'Europe/Dublin', 'America/New_York', 'America/Los_Angeles',
    'Europe/Paris', 'Asia/Tokyo', 'Australia/Sydney', 'UTC'];
  const zones = new Set([...commonZones, ...(Intl.supportedValuesOf?.('timeZone') ?? [])]);
  if (prefs.zone) zones.add(prefs.zone);
  options(zone, copy.device(city(local.zone)), [...zones], prefs.zone, name => name.replaceAll('_', ' '));
  let clock = guideClock(zone.value), mode:Mode = 'tv', offset = 0, limit = pageSize;
  let date = '', rows:Fixture[] = [], asOf = 0, failed = false, partial = false, selection = false;
  let active:AbortController | undefined, timeout = 0, lastCheck = 0, onScreen = false;
  scores.checked = false;

  function save() {
    try { localStorage.setItem(preferenceKey, JSON.stringify({market:market.value, zone:zone.value})); }
    catch { /* Filtering also works with storage disabled. */ }
  }
  function updateOptions(selected = market.value) {
    options(market, copy.markets, availableMarkets(rows, selected), selected, marketName);
    const names = rows.flatMap(row => stations(row, selected).map(station => station.name));
    options(channel, copy.channels, sorted([channel.value, ...names]), channel.value);
    options(league, copy.competitions, sorted([league.value, ...rows.map(row => row.league)]), league.value);
  }

  function calendar() {
    const today = clock.day(Date.now());
    const newDate = clock.shift(today, offset);
    if (date === newDate && days.childElementCount) return;
    date = newDate;
    element('day-label').textContent = copy.date(date, city(clock.zone));
    const dayFocus = days.contains(document.activeElement);
    days.replaceChildren(...offsets.map(value => {
      const key = clock.shift(today, value);
      const button = node('button', copy.day(key, value));
      button.append(node('strong', String(Number(key.slice(-2)))));
      button.type = 'button';
      button.setAttribute('aria-label', copy.fullDate(key));
      button.setAttribute('aria-pressed', String(value === offset));
      if (value === 0) button.setAttribute('aria-current', 'date');
      button.addEventListener('click', () => {
        if (value === offset) return;
        offset = value;
        changeDay();
      });
      return button;
    }));
    if (dayFocus) days.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
  }

  function render() {
    const now = Date.now();
    const choices = {market:market.value, league:league.value, channel:channel.value, query:search.value.trim()};
    const filtered = filteredGuide(rows, choices, now);
    const list = filtered[mode];
    const count = Number(!!choices.channel) + Number(!!choices.league);
    element('filter-count').textContent = count ? String(count) : '';
    clear.hidden = !(choices.query || choices.market || count);
    for (const button of modes) {
      const key = button.dataset.mode as Mode;
      button.setAttribute('aria-pressed', String(mode === key));
      button.querySelector('span')!.textContent = asOf ? String(filtered[key].length) : '';
    }
    refresh.disabled = !!active;
    retry.hidden = !failed && !partial;
    updated.textContent = selection ? copy.selection : asOf ? copy.updated(clock.time(asOf)) : '';
    const messages:string[] = [];
    if (active && !asOf) messages.push(copy.progress);
    else if (failed) messages.push(asOf ? copy.old : copy.outage);
    else {
      if (partial) messages.push(copy.partial);
      if (!rows.length) messages.push(copy.noFixtures);
      else if (!list.length) {
        if (choices.query || count) messages.push(copy.noResults);
        else if (mode === 'live') messages.push(copy.noLive);
        else messages.push(copy.noTV(choices.market ? marketName(choices.market) : ''));
      }
    }
    const summary = copy.summary(list.length, mode);
    apply.textContent = copy.showResults + (asOf ? ' (' + list.length + ')' : '');
    const visibleStatus = messages.length > 0 || !clear.hidden;
    const announcement = messages.length ? messages.join(' ') : summary;
    if (status.textContent !== announcement) status.textContent = announcement;
    status.classList.toggle('sr-only', !visibleStatus);
    renderMatches(results, list.slice(0, limit), {market:choices.market, scores:scores.checked,
      clock, now, setup, canHost:canHost()});
    more.hidden = limit >= list.length;
    more.textContent = more.hidden ? '' : copy.more(Math.min(pageSize, list.length - limit));
  }

  function visible() {
    return onScreen && !document.hidden && document.body.dataset.view === 'board' &&
      !document.querySelector('dialog[open]') && !!guide?.getClientRects().length;
  }

  function stop() {
    window.clearTimeout(timeout);
    active?.abort();
    active = undefined;
    refresh.disabled = false;
  }

  function period() {
    if (failed || partial) return 2 * 60_000;
    if (selection || offset !== 0) return 15 * 60_000;
    return scores.checked && rows.some(inPlay) ? 60_000 : 120_000;
  }

  function schedule() {
    window.clearTimeout(timeout);
    if (!visible() || active) return;
    const left = period() - (Date.now() - lastCheck);
    timeout = window.setTimeout(sync, Math.max(500, Math.min(left, 60_000)));
  }

  async function load() {
    stop();
    const request = new AbortController();
    active = request;
    if (!asOf) render();
    refresh.disabled = true;
    const deadline = window.setTimeout(() => request.abort(), 9_000);
    try {
      const responses = await Promise.allSettled(clock.requestedDays(date).map(async day => {
        const response = await fetch(base + '?date=' + day, {
          signal:request.signal, redirect:'error', credentials:'omit', referrerPolicy:'no-referrer',
        });
        return readGuide(await readGuideJson(response), day, Date.now()) as Snapshot;
      }));
      if (active !== request) return;
      const data = responses.flatMap(r => r.status === 'fulfilled' ? [r.value] : []);
      failed = !data.length;
      if (failed) {
        rows = rows.map(row => inPlay(row) ? {...row, state:'unknown', score:undefined} : row);
      } else {
        const unique = new Map<string, Fixture>();
        for (const row of data.flatMap(snapshot => snapshot.fixtures)) {
          if (clock.day(row.at) === date) unique.set(row.id, row);
        }
        rows = [...unique.values()];
        asOf = Math.min(...data.map(d => d.asOf));
        partial = data.length !== responses.length || data.some(d => d.partial);
        selection = data.every(d => d.selection);
      }
      lastCheck = Date.now();
      updateOptions();
    } finally {
      window.clearTimeout(deadline);
      if (active === request) {
        active = undefined;
        render();
        schedule();
      }
    }
  }

  function changeDay() {
    stop();
    limit = pageSize;
    rows = [];
    date = '';
    asOf = lastCheck = 0;
    failed = partial = selection = false;
    calendar();
    void load();
  }

  function sync() {
    if (!visible()) return stop();
    if (date !== clock.shift(clock.day(Date.now()), offset)) return changeDay();
    if (active) return;
    if (!lastCheck || Date.now() - lastCheck >= period()) void load();
    else { render(); schedule(); }
  }

  function filter() { limit = pageSize; render(); }
  scores.addEventListener('change', () => {render(); schedule();});
  filters.addEventListener('click', () => {
    optionsBox.hidden = !optionsBox.hidden;
    filters.setAttribute('aria-expanded', String(!optionsBox.hidden));
  });
  apply.addEventListener('click', () => {
    optionsBox.hidden = true;
    filters.setAttribute('aria-expanded', 'false');
    const tab = modes.find(button => mode === button.dataset.mode)!;
    tab.focus({preventScroll:true});
    element('modes').scrollIntoView({block:'start'});
  });
  for (const button of modes) button.addEventListener('click', () => {
    mode = button.dataset.mode as Mode;
    filter();
  });
  market.addEventListener('change', () => {
    if (mode === 'all' && market.value) mode = 'tv';
    channel.value = '';
    updateOptions();
    save();
    filter();
  });
  zone.addEventListener('change', () => {
    clock = guideClock(zone.value);
    save();
    changeDay();
  });
  search.addEventListener('input', filter);
  for (const select of [channel, league]) select.addEventListener('change', filter);
  for (const button of [refresh, retry]) button.addEventListener('click', () => void load());
  clear.addEventListener('click', () => {
    search.value = league.value = channel.value = market.value = '';
    mode = 'tv';
    updateOptions();
    save();
    filter();
    search.focus({preventScroll:true});
  });
  more.addEventListener('click', () => {
    const first = limit;
    limit += pageSize;
    render();
    results.querySelectorAll('summary')[first]?.focus({preventScroll:true});
  });
  const reveal = () => {
    title.focus({preventScroll:true});
    guide.scrollIntoView({block:'start'});
  };
  jump.addEventListener('click', reveal);
  if (location.search === '?guide=football' && !location.hash) {
    const direct = () => requestAnimationFrame(() => {
      if (document.body.dataset.view === 'board' && !location.hash && !document.querySelector('dialog[open]')) reveal();
    });
    if (document.readyState === 'complete') direct();
    else window.addEventListener('load', direct, {once:true});
  }

  updateOptions(prefs.market);
  calendar();
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', stop);
  window.addEventListener('pageshow', sync);
  const observer = new MutationObserver(sync);
  observer.observe(document.body, {attributes:true, attributeFilter:['data-view']});
  for (const dialog of document.querySelectorAll('dialog')) {
    observer.observe(dialog, {attributes:true, attributeFilter:['open']});
  }
  // A visitor using only the room controls should not keep polling below the navigation bar.
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    sync();
  }, {rootMargin:'0px 0px -64px 0px'}).observe(guide);
}
