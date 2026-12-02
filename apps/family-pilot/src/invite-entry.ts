// Invitation entry (ADR-042). A private invitation link exists to watch one
// room, so opening it goes straight to that room's shared feed instead of the
// homepage's join form. This module only decides whether and when to join; the
// join itself is the existing joinInvitation() path.

import {parseShortPageLink} from './public-room-link';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** True when the hash is a complete viewer invitation (room, join and source), or a short page link. */
export function isCompleteInvitation(hash: string): boolean {
  const p = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const room = p.get('room'), join = p.get('join'), source = p.get('source');
  return !!parseShortPageLink(hash) || !!room && !p.has('host') && !!join && !!source && TOKEN.test(join) && TOKEN.test(source);
}

/**
 * Remembers which invitation links have already been opened automatically, so
 * leaving a room, a failed join or a re-render never re-joins on its own. A new
 * link (a different hash) is opened once.
 */
export function createInviteEntry() {
  const opened = new Set<string>();
  return {
    take(href: string, hash: string): boolean {
      if (!isCompleteInvitation(hash) || opened.has(href)) return false;
      opened.add(href);
      return true;
    },
    seen(href: string): boolean { return opened.has(href); },
  };
}

const PASTED_INVITATION='same-end-pasted-invitation-v1';
/** Restore a successfully pasted invitation on reload without putting it in the address bar. */
export function pastedInviteEntry(storage:()=>Pick<Storage,'getItem'|'setItem'|'removeItem'>) {
  function clear(){try{storage().removeItem(PASTED_INVITATION)}catch{/* Site storage may be unavailable. */}}
  return {
    clear,
    remember(href:string){try{storage().setItem(PASTED_INVITATION,href)}catch{/* Reopening the original link still works. */}},
    take(onHome:boolean,navigationType?:string){
      let href:string|null=null;
      try{if(onHome&&navigationType==='reload')href=storage().getItem(PASTED_INVITATION)}
      catch{/* This tab cannot restore the entry without its storage. */}
      clear();
      return href;
    }
  };
}

export type SwarmView = { connected: number; participants: number; missedOption?: boolean };

/**
 * Text for the "who is sharing" line. Only connected peer links and the
 * room's membership are counted; neither says anything about media delivery.
 */
export function swarmLabel({ connected, participants, missedOption }: SwarmView): string {
  const others = Math.max(0, participants - 1);
  if (!others) return 'Waiting for others to join';
  const people = `${others} other${others === 1 ? '' : 's'} in the room`;
  const connection = connected ? `${people} · connected to ${connected} peer${connected === 1 ? '' : 's'}` : `${people} · finding a peer connection`;
  if (!missedOption) return connection;
  return connected ? connection + ' · Some connection options were missed. You can keep using the room.'
    : connection + ' · Some connection options were missed. If you stay disconnected, try rejoining.';
}
