import type {PeerInfo} from './contracts';

export const isRoomPeerId = (id: unknown): id is string =>
  typeof id === 'string' && /^[A-Za-z0-9_-]{16}$/.test(id);

export function isRoomPeer(peer: unknown): peer is PeerInfo {
  if (!peer || typeof peer !== 'object') return false;
  const item = peer as Partial<PeerInfo>;
  return isRoomPeerId(item.id) && (item.role === 'host' || item.role === 'viewer') &&
    typeof item.forwarding === 'boolean' && (item.roomChatVersion === undefined || item.roomChatVersion === 1);
}

/** Assemble only one coordinator snapshot. The count includes the authenticated local member. */
export function createRoomMembershipReader(welcome: {
  selfId: string;
  peers: unknown;
  revision: number;
  participants?: number;
  membershipPages?: number;
}) {
  const invalid = () => new Error('Invalid room membership snapshot. Rejoin live.');
  const {selfId, revision, participants, membershipPages: pageCount = 0} = welcome;
  if (!isRoomPeerId(selfId) || !Array.isArray(welcome.peers) ||
      (participants !== undefined && (!Number.isSafeInteger(participants) || participants < 1 ||
        !Number.isSafeInteger(revision) || revision < 0)) ||
      !Number.isSafeInteger(pageCount) || pageCount < 0 ||
      (pageCount && (participants === undefined || pageCount > participants - 1))) throw invalid();

  const peers = new Map<string, PeerInfo>();
  const pages = new Set<number>();
  function add(entries: unknown[]) {
    for (const peer of entries) {
      if (!isRoomPeer(peer) || peer.id === selfId || peers.has(peer.id)) throw invalid();
      peers.set(peer.id, peer);
    }
    if (participants !== undefined && peers.size > participants - 1) throw invalid();
  }
  add(welcome.peers);

  function result() {
    if (pages.size !== pageCount) return undefined;
    if (participants !== undefined && peers.size !== participants - 1) throw invalid();
    return [...peers.values()];
  }
  return {
    result,
    receive(page: {revision: number; page: number; peers: unknown}) {
      if (page.revision !== revision || !Number.isSafeInteger(page.page) ||
          page.page < 1 || page.page > pageCount || pages.has(page.page) ||
          !Array.isArray(page.peers) || !page.peers.length) throw invalid();
      add(page.peers);
      pages.add(page.page);
      return result();
    },
  };
}
