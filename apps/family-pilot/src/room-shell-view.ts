import {peerConnectionsLabel, roomPeopleLabel} from './room-presence';
import {captureWords} from './camera-capture';

type RoomRole = 'host' | 'viewer';

type HostCapture = {
  host: boolean;
  active: boolean;
  picker: boolean;
  unavailable: boolean;
  ended?: 'video' | 'error';
  /** What this browser can share, and which source is current or was last (ADR-134). */
  source?: {tab: boolean; camera: boolean; file?: boolean; current: 'display' | 'camera' | 'file'};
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
    hostCapture({host, active, picker, unavailable, ended, source}: HostCapture) {
      const words = captureWords(source?.current ?? 'display');
      hide('story-capture-bar', !active);
      setText('capture-bar-label', picker ? words.picking : words.sharing);
      setText('moments-stop-global', picker ? 'Cancel sharing' : 'Stop sharing');
      hide('host-capture-actions', !host);
      const start = element<HTMLButtonElement>('moments-start');
      if (start) {
        start.hidden = active || (!!ended && (source?.current ?? 'display') === 'display') || source?.tab === false;
        start.disabled = unavailable;
      }
      const cameraStart = element<HTMLButtonElement>('moments-camera');
      if (cameraStart) {
        cameraStart.hidden = active || (!!ended && source?.current === 'camera') || !source?.camera;
        cameraStart.disabled = unavailable;
      }
      hide('camera-choice-row', active || !source?.camera);
      const fileStart = element<HTMLButtonElement>('moments-file');
      if (fileStart) {
        fileStart.hidden = active || (!!ended && source?.current === 'file') || !source?.file;
        fileStart.disabled = unavailable;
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
