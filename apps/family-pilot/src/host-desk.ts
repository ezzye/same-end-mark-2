// The host's desk (ADR-136). While something is shared, every source this browser can share is one tile in the
// sharing bar: a tab or screen, each camera, a video file. The tile for what the room is being sent says On air.
// Pressing another tile puts that source on air through the same switch as before (ADR-135).
//
// This is the first step: the host's own sources. Sources offered by other people in the room join the same row later.
import type {CameraOption, CaptureKind} from './camera-capture';

export type DeskTile = {
  /** Stable for as long as the same source is offered, so its button is kept across redraws. */
  key: string;
  kind: CaptureKind;
  /** The camera menu's value for a camera tile. */
  camera?: string;
  /** The person whose source this is, for a guest's tile (ADR-137). */
  peer?: string;
  label: string;
  state: 'on-air' | 'ready' | 'asking' | 'next' | 'connecting';
  /** What a press does, in words for a screen reader. Empty when a press does nothing. */
  action: string;
};

export type DeskSources = {
  tab: boolean;
  camera: boolean;
  file: boolean;
  /** The camera menu's entries, in its order. */
  cameras: readonly CameraOption[];
  /** What is shared now. */
  current: CaptureKind;
  /** The camera menu's value when the shared camera was opened, and what the browser says it opened. */
  activeCamera?: {choice: string; settings?: Pick<MediaTrackSettings, 'deviceId' | 'facingMode'>};
  /** False when nothing is shared: then only guests' tiles are drawn, because the menu starts the host's own share. */
  own?: boolean;
  /** Guests' requests, oldest first (ADR-137). */
  guests?: readonly DeskGuest[];
};
export type DeskGuest = {peer: string; name: string; kind: 'camera' | 'display' | 'file'; state: 'asking' | 'ready'; connected: boolean; cued: boolean; onAir: boolean};
const guestKind = (kind: DeskGuest['kind']) => kind === 'camera' ? 'Camera' : kind === 'file' ? 'Video file' : 'Tab';
/** A guest's tile: who and what, and where it has got to. */
export function guestTile(guest: DeskGuest): DeskTile {
  const state: DeskTile['state'] = guest.state === 'asking' ? 'asking' : guest.onAir ? 'on-air' : !guest.connected ? 'connecting' : guest.cued ? 'next' : 'ready';
  const who = guest.name || 'A guest';
  return {key: 'guest:' + guest.peer, kind: 'guest', peer: guest.peer, label: `${who} · ${guestKind(guest.kind)}`, state,
    action: state === 'asking' ? 'Open to accept or decline' : state === 'on-air' ? 'Open to take off air' : 'Open to look at it'};
}

const MAX_CAMERA_TILES = 6;

/**
 * Which camera entry is the one being shared. A camera asked for by name is that entry. Otherwise a phone's back
 * or front entry is matched by the way the opened camera faces, or failing that by what was asked for, and a
 * computer's default by the camera it opened.
 */
export function onAirCamera(values: readonly string[], active: DeskSources['activeCamera']): string | undefined {
  if (!active) return undefined;
  const {choice, settings} = active;
  if (choice.startsWith('id:') && values.includes(choice)) return choice;
  const facing = settings?.facingMode;
  if ((facing === 'environment' || facing === 'user') && values.includes(facing)) return facing;
  // A browser that does not say which way the camera faces: the back or front entry that was asked for.
  if (choice && values.includes(choice)) return choice;
  const named = settings?.deviceId ? 'id:' + settings.deviceId : undefined;
  if (named && values.includes(named)) return named;
  return values.includes(choice) ? choice : undefined;
}

/** The tiles, in the order the sources are offered everywhere else: tab, cameras, file. */
export function deskTiles(sources: DeskSources): DeskTile[] {
  const tiles: DeskTile[] = [];
  const state = (on: boolean): DeskTile['state'] => on ? 'on-air' : 'ready';
  const guests = (sources.guests ?? []).map(guestTile);
  // Someone asking comes first, so a phone's host sees them without scrolling the row.
  const asking = guests.filter(tile => tile.state === 'asking'), others = guests.filter(tile => tile.state !== 'asking');
  if (sources.own === false) return [...asking, ...others];
  if (sources.tab) {
    const on = sources.current === 'display';
    tiles.push({key: 'display', kind: 'display', label: 'Tab or screen', state: state(on), action: on ? 'Choose another tab or screen' : 'Put a tab or screen on air'});
  }
  if (sources.camera) {
    // Once the browser names its cameras, the unnamed default is one of them and needs no tile of its own.
    const named = sources.cameras.some(option => option.value.startsWith('id:'));
    const offered = sources.cameras.filter(option => option.value !== '' || !named).slice(0, MAX_CAMERA_TILES);
    const cameras = offered.length ? offered : [{value: '', label: 'Camera'}];
    const live = sources.current === 'camera' ? onAirCamera(cameras.map(option => option.value), sources.activeCamera) : undefined;
    // A shared camera that matches no entry still has to show somewhere: the first tile carries it.
    const shown = sources.current === 'camera' ? live ?? cameras[0].value : undefined;
    for (const option of cameras) {
      const on = option.value === shown;
      tiles.push({key: 'camera:' + option.value, kind: 'camera', camera: option.value, label: option.label, state: state(on), action: on ? '' : `Put ${option.label} on air`});
    }
  }
  if (sources.file) {
    const on = sources.current === 'file';
    tiles.push({key: 'file', kind: 'file', label: 'Video file', state: state(on), action: on ? 'Play another video' : 'Play a video file to the room'});
  }
  return [...asking, ...tiles, ...others];
}

export const deskStateWords = (state: DeskTile['state']) => state === 'on-air' ? 'On air' : state === 'asking' ? 'Asking' : state === 'next' ? 'Next' : state === 'connecting' ? 'Connecting…' : 'Ready';

type Entry = {button: HTMLButtonElement; label: HTMLElement; state: HTMLElement; tile: DeskTile};

/** Keeps one button per tile, in order, and leaves a button alone while nothing about it has changed. */
export function createHostDeskView(box: HTMLElement, press: (tile: DeskTile) => void) {
  const entries = new Map<string, Entry>();
  const document = box.ownerDocument;

  function make(tile: DeskTile): Entry {
    const button = document.createElement('button');
    const label = document.createElement('strong');
    const state = document.createElement('span');
    button.type = 'button';
    button.className = 'desk-tile';
    state.className = 'desk-state';
    button.append(label, state);
    const entry: Entry = {button, label, state, tile};
    button.onclick = () => {
      if (button.disabled || entries.get(entry.tile.key) !== entry || !entry.tile.action) return;
      press(entry.tile);
    };
    return entry;
  }

  function update(tiles: readonly DeskTile[], busy: boolean) {
    const wanted = new Set(tiles.map(tile => tile.key));
    for (const [key, entry] of entries) {
      if (!wanted.has(key)) { entry.button.remove(); entries.delete(key); }
    }
    let previous: HTMLElement | null = null;
    for (const tile of tiles) {
      let entry = entries.get(tile.key);
      if (!entry) { entry = make(tile); entries.set(tile.key, entry); }
      entry.tile = tile;
      const {button, label, state} = entry;
      const words = deskStateWords(tile.state);
      if (label.textContent !== tile.label) label.textContent = tile.label;
      if (state.textContent !== words) state.textContent = words;
      if (button.dataset.deskState !== tile.state) button.dataset.deskState = tile.state;
      if (button.dataset.deskKind !== tile.kind) button.dataset.deskKind = tile.kind;
      const described = [tile.label, words, tile.action].filter(Boolean).join('. ');
      if (button.getAttribute('aria-label') !== described) button.setAttribute('aria-label', described);
      if (tile.state === 'on-air') button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
      if (button.disabled !== busy) button.disabled = busy;
      // Only move a button that is out of place, so focus and a press in progress survive a redraw.
      const expected: Element | null = previous ? previous.nextElementSibling : box.firstElementChild;
      if (expected !== button) {
        if (previous) previous.after(button); else box.prepend(button);
      }
      previous = button;
    }
  }

  return {update, get size() { return entries.size; }};
}
