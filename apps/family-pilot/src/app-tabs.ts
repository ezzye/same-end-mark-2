export type Tab = 'home' | 'room' | 'people';

export const tabsCopy = {
  hostHome: 'Home is unavailable while you are hosting. Your room stays open.',
  nobody: 'Join or start a room to see who is here.',
  waiting: (people: number) => people === 1 ? '1 request waiting' : `${people} requests waiting`,
} as const;

type TabsOptions = {
  nav: HTMLElement;
  status: HTMLElement;
  badge: HTMLElement;
  home: HTMLDialogElement;
  people: HTMLDialogElement;
  peopleHeading: HTMLElement;
  inRoomLabel: HTMLElement;
  requests: HTMLElement;
  hereSection: HTMLElement;
  hereList: HTMLElement;
  hereQuiet: HTMLElement;
  /** Who is in the room by the name they post under, or null outside a room. */
  here(): {named: string[]; quiet: number} | null;
  quietLabel(people: number): string;
  /** 'entry' | 'board' | 'room', as the page body states it. */
  view(): string | undefined;
  inRoom(): boolean;
  hosting(): boolean;
  peopleLabel(): string;
  resumeRoom(): void;
};

/**
 * Home, Room and People. Home and Room keep their existing controllers; this adds People and keeps one tab marked.
 * A modal dialog makes the rest of the page inert, so the bar moves into whichever dialog is in front.
 */
export function createAppTabs(options: TabsOptions) {
  const {nav, status, badge, home, people} = options;
  const slot = nav.parentNode, next = nav.nextSibling;
  // Optional calls let app-level tests mount this against their partial documents, as unified-entry does.
  const buttons = Array.from(nav.querySelectorAll?.<HTMLButtonElement>('[data-tab]') ?? []);
  const peopleTab = buttons.find(button => button.dataset.tab === 'people');
  let peopleOpener: HTMLElement | undefined;

  function current(): Tab {
    if (people.open) return 'people';
    if (options.inRoom()) return home.open ? 'home' : 'room';
    return options.view() === 'entry' ? 'room' : 'home';
  }

  let shownHere = '';
  function showHere() {
    const here = people.open ? options.here() : null;
    const signature = JSON.stringify(here);
    if (signature === shownHere) return;
    shownHere = signature;
    options.hereSection.hidden = !here || !(here.named.length || here.quiet);
    options.hereList.replaceChildren?.(...(here?.named ?? []).map(name => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    }));
    options.hereQuiet.textContent = here?.quiet ? options.quietLabel(here.quiet) : '';
  }

  function sync() {
    const front = people.open ? people : home.open ? home : null;
    if (front && nav.parentNode !== front) front.append?.(nav);
    else if (!front && slot && nav.parentNode !== slot) slot.insertBefore(nav, next);
    const tab = current();
    for (const button of buttons) {
      if (button.dataset.tab === tab) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    const inRoom = options.inRoom();
    options.requests.hidden = !(inRoom && options.hosting());
    const label = inRoom ? options.peopleLabel() : tabsCopy.nobody;
    if (options.inRoomLabel.textContent !== label) options.inRoomLabel.textContent = label;
    showHere();
  }

  function select(tab: Tab, opener?: HTMLElement) {
    status.textContent = '';
    const switchFromPeople = tab !== 'people' && people.open;
    if (switchFromPeople) {
      peopleOpener = undefined;
      people.close();
    }
    if (tab === 'home' && options.inRoom() && options.hosting()) status.textContent = tabsCopy.hostHome;
    if (tab === 'room' && options.inRoom() && home.open) options.resumeRoom();
    if (tab === 'people' && !people.open) {
      if (home.open) options.resumeRoom();
      if (home.open) return sync();
      peopleOpener = opener;
      people.showModal();
      sync();
      options.peopleHeading.focus({preventScroll: true});
      return;
    }
    sync();
    if (switchFromPeople) opener?.focus({preventScroll: true});
  }

  // Capture, so People closes before another controller answers the same press.
  nav.addEventListener?.('click', event => {
    const button = (event.target as Element | null)?.closest?.<HTMLElement>('[data-tab]');
    const tab = button?.dataset.tab;
    if (tab === 'home' || tab === 'room' || tab === 'people') select(tab, button ?? undefined);
  }, true);
  people.addEventListener?.('close', () => {
    sync();
    if (people.open || !peopleOpener) return;
    const opener = peopleOpener;
    peopleOpener = undefined;
    const fallback = buttons.find(button => button.dataset.tab === current());
    const target = opener.isConnected && !opener.hidden ? opener : fallback;
    target?.focus({preventScroll: true});
  });
  home.addEventListener?.('close', sync);
  if (typeof MutationObserver === 'function') {
    const watch = new MutationObserver(sync);
    watch.observe(home, {attributes: true, attributeFilter: ['open']});
    watch.observe(people, {attributes: true, attributeFilter: ['open']});
    if (typeof document !== 'undefined' && document.body) watch.observe(document.body, {attributes: true, attributeFilter: ['data-view']});
  }
  sync();

  return {
    select,
    sync,
    current,
    refreshPeople:showHere,
    waiting(count: number) {
      badge.hidden = !count;
      badge.textContent = count ? String(count) : '';
      if (count) peopleTab?.setAttribute('aria-label', 'People, ' + tabsCopy.waiting(count));
      else peopleTab?.removeAttribute('aria-label');
    },
  };
}
