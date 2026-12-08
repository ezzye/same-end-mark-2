import {peerConnectionsLabel, roomPeopleLabel} from './room-presence';
import {captureWords, sourceAction} from './camera-capture';

type RoomRole = 'host' | 'viewer';

type HostCapture = {
  host: boolean;
  active: boolean;
  picker: boolean;
  unavailable: boolean;
  ended?: 'video' | 'error';
  /** What this browser can share, and which source is current or was last (ADR-134). */
  source?: {tab: boolean; camera: boolean; file?: boolean; current: 'display' | 'camera' | 'file' | 'guest';
    /** The source picked in the menu, whether a switch is under way, and whether another camera can be flipped to (ADR-135). */
    selected?: 'display' | 'camera' | 'file' | 'guest'; switching?: boolean; flip?: boolean};
  /** True when the host's desk draws the sources as tiles in the sharing bar, in place of Change (ADR-136). */
  desk?: boolean;
  /** How many guests' requests are open on the desk. With any, the bar shows even when nothing is shared (ADR-137). */
  guests?: number;
};

/** Room shell only. Session ownership, playback and settings values stay with their existing controllers. */
export function createRoomShellView(document: Document) {
  const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
  const hide = (id: string, hidden: boolean) => element(id)?.classList.toggle('hidden', hidden);
  const setText = (id: string, text: string) => {
    const label = element(id);
    if (label && label.textContent !== text) label.textContent = text;
  };
  let inRoom = false;
  let changeOpen = false;
  let lastRole: RoomRole | null = null;
  let recovery: 'connecting' | 'waiting' | 'expired' | 'denied' | null = null;

  function status(role: RoomRole | null) {
    lastRole = role;
    if (recovery) {
      const labels = {connecting:'Reconnecting…', waiting:'Disconnected · retrying', expired:'Room expired', denied:'Room access ended'};
      setText('room-status', labels[recovery]);
      return;
    }
    const text = role === 'host' ? 'Hosting' : role === 'viewer' ? 'In the room' : inRoom ? 'Reconnecting…' : 'No room joined';
    setText('room-status', text);
  }

  function hostRecovery(state: typeof recovery) {
    recovery = state;
    const button = element<HTMLButtonElement>('host-reconnect');
    if (button) {
      button.hidden = state !== 'waiting' && state !== 'connecting';
      button.disabled = state === 'connecting';
    }
    status(lastRole);
  }

  function name(title: string) {
    setText('unified-room-name', title.trim() || 'Room');
  }

  function captureNotice(text: string) {
    const notice = element('host-capture-notice');
    if (notice) {
      notice.textContent = text;
      notice.hidden = !text;
    }
  }

  function move(id: string, slotId: string) {
    const content = element(id);
    const slot = element(slotId);
    if (content && slot && content.parentElement !== slot) slot.append?.(content);
  }

  return {
    name,
    status,
    hostRecovery,
    presence(participants: number | null, connected: number) {
      const people = roomPeopleLabel(participants);
      setText('room-people', people);
      setText('room-peer-connections', peerConnectionsLabel(connected));
      setText('members-state', people);
    },
    captureNotice,
    enter(role: RoomRole, story: boolean) {
      inRoom = true;
      document.body?.classList?.toggle('legacy-room', !story);
      document.body?.classList?.toggle('room-story', story);
      document.body?.classList?.toggle('room-host', story && role === 'host');

      hide('welcome', true);
      hide('session-panel', false);
      hide('host-panel', role !== 'host');
      hide('viewer-panel', role !== 'viewer');
      hide('rejoin', role !== 'viewer');
      for (const id of ['host-media', 'viewer-media', 'reserve-panel']) hide(id, story);
      hide('stop', story || role !== 'host');
      hide('clips-panel', !story);
      hide('watch-stage', !story);
      hide('clip-host', !story || role !== 'host');
      // The legacy player's Play control lives in this disclosure. Open it
      // before the invitation screen restores focus to that control.
      if(!story && role==='viewer'){const settings=element<HTMLDetailsElement>('room-controls');if(settings)settings.open=true;}
      setText('rejoin', story ? 'Reconnect to room' : 'Rejoin live');

      // The same invitation controls serve both roles without duplicating link actions.
      move('unified-invite', role === 'host' ? 'host-invite-slot' : 'viewer-invite-slot');
      move('privacy-disclosure', 'room-privacy-slot');
    },
    home() {
      inRoom = false;
      lastRole = null;
      hostRecovery(null);
      name('');
      captureNotice('');
      move('privacy-disclosure', 'home-privacy-slot');
      setText('unified-invite-status', '');
      const settings = element<HTMLDetailsElement>('room-controls');
      if (settings) settings.open = false;
      hide('welcome', false);
      for (const id of ['host-panel', 'viewer-panel', 'session-panel']) hide(id, true);
    },
    /** Open or close the source controls in the sharing bar. */
    toggleChange() {
      changeOpen = !changeOpen;
      hide('capture-change-slot', !changeOpen);
      element('capture-change')?.setAttribute?.('aria-expanded', String(changeOpen));
    },
    hostCapture({host, active, picker, unavailable, ended, source, desk, guests}: HostCapture) {
      const words = captureWords(source?.current ?? 'display');
      // A guest waiting on the desk needs the bar even when the host is sharing nothing.
      const waiting = !!desk && host && !!guests && !active && !source?.switching;
      hide('story-capture-bar', !active && !source?.switching && !waiting);
      // Red means on air. A desk with guests waiting and nothing shared is not.
      element('story-capture-bar')?.classList.toggle('desk-waiting', waiting);
      setText('capture-bar-label', source?.switching ? 'Changing source…' : waiting ? 'Nothing on air' : picker ? words.picking : words.sharing);
      setText('moments-stop-global', picker ? 'Cancel sharing' : 'Stop sharing');
      const stop = element<HTMLButtonElement>('moments-stop-global');
      if (stop) stop.hidden = waiting;
      hide('host-capture-actions', !host);
      // One menu and one button share anything this browser can. While something is shared they sit behind
      // Change in the sharing bar and switch the source without leaving the room (ADR-135).
      const selected = source?.selected ?? source?.current ?? 'display';
      const shareable = !source || source.tab || source.camera || !!source.file;
      const sharing = active && !picker;
      if (!sharing) changeOpen = false;
      // With the desk, each source is a tile in the bar and the menu is not needed while something is shared.
      move('source-controls', sharing && !desk ? 'capture-change-slot' : 'source-controls-home');
      hide('capture-change-slot', !!desk || !sharing || !changeOpen);
      hide('host-desk', !desk || !(sharing || !!source?.switching || waiting));
      const controls = element('source-controls');
      if (controls) controls.hidden = !!desk && (sharing || !!source?.switching);
      const change = element<HTMLButtonElement>('capture-change');
      if (change) {
        change.hidden = !!desk || !sharing || !source;
        change.disabled = !!source?.switching;
        change.setAttribute?.('aria-expanded', String(sharing && changeOpen));
      }
      const flip = element<HTMLButtonElement>('camera-flip');
      if (flip) {
        flip.hidden = !sharing || source?.current !== 'camera' || !source?.flip;
        flip.disabled = !!source?.switching;
      }
      const start = element<HTMLButtonElement>('moments-start');
      if (start) {
        start.hidden = (active && !sharing) || (!source && !!ended) || !shareable;
        start.disabled = !!source?.switching || (!sharing && unavailable);
        const choices = [source?.tab, source?.camera, source?.file].filter(Boolean).length;
        if (source) start.textContent = source.switching ? 'Switching…' : sourceAction(selected, source.current, sharing, choices > 1);
      }
      const menu = element<HTMLSelectElement>('source-choice');
      if (menu) menu.disabled = !!source?.switching;
      const cameras = element<HTMLSelectElement>('camera-choice');
      if (cameras) {
        cameras.hidden = selected !== 'camera' || !source?.camera;
        cameras.disabled = !!source?.switching;
      }
      hide('capture-ended-bar', !ended || !host);
      if (ended) captureNotice('');
      setText('capture-ended-message', ended === 'error' ? 'Recording stopped. Your room is still open.' : words.endedBar);
      const reselect = element<HTMLButtonElement>('capture-reselect');
      if (reselect) {
        reselect.disabled = unavailable;
        if (source) reselect.textContent = words.reselect;
      }
    },
  };
}
