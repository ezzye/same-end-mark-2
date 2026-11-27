export type Tab = 'home' | 'room' | 'people';

export const tabsCopy = {
  hostHome: 'Home is closed while you are sharing. Your room stays open.',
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

  function current(): Tab {
    if (people.open) return 'people';
    if (options.inRoom()) return home.open ? 'home' : 'room';
    return options.view() === 'entry' ? 'room' : 'home';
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
  }

  function select(tab: Tab) {
    status.textContent = '';
    if (tab !== 'people' && people.open) people.close();
    if (tab === 'home' && options.inRoom() && options.hosting()) status.textContent = tabsCopy.hostHome;
    if (tab === 'room' && options.inRoom() && home.open) options.resumeRoom();
    if (tab === 'people' && !people.open) {
      if (home.open) options.resumeRoom();
      if (home.open) return sync();
      people.showModal();
      options.peopleHeading.focus({preventScroll: true});
    }
    sync();
  }

  // Capture, so People closes before another controller answers the same press.
  nav.addEventListener?.('click', event => {
    const button = (event.target as Element | null)?.closest?.<HTMLElement>('[data-tab]');
    const tab = button?.dataset.tab;
    if (tab === 'home' || tab === 'room' || tab === 'people') select(tab);
  }, true);
  people.addEventListener?.('close', sync);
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
    waiting(count: number) {
      badge.hidden = !count;
      badge.textContent = count ? String(count) : '';
      if (count) badge.setAttribute('aria-label', tabsCopy.waiting(count));
      else badge.removeAttribute('aria-label');
    },
  };
}
