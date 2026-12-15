// Someone who comes in on one of the sharer's invitations becomes their follower without anyone being asked.
// The invitation is the sharer's word for that browser, so the browser files the ordinary sealed request to follow,
// the coordinator marks it as coming from an invited browser, and the sharer's own browser accepts it (room-directory.ts).
// From then on the guest comes in as any follower does, and the sharer does not need to send another link.
import {ticketHash} from './plan-invite';
type FollowRequest = {sealed:string; sealKey:string; requestToken:string};

const DONE = 'same-end-invited-follow:';
type Owner = {person:string; personSeal:string; personProof:string; host:string};
type Storage = Pick<globalThis.Storage, 'getItem'|'setItem'>;
export type InvitedFollowOptions = {
  request:(body:object) => Promise<Record<string,unknown>>;
  follows:{load():Promise<boolean>; has(list:'following'|'followers'|'blocked', key:string):boolean;
    rememberFollowing(key:unknown, nickname:unknown, receiptId:string, expiresAtMs:number, seal?:unknown):Promise<boolean>};
  seal:(room:{roomId:string; personSeal:string; invitationHash:string}, name:string) => Promise<FollowRequest|undefined>;
  provedOwner:(room:{roomId:string; person:string; personSeal:string; personProof:string}) => Promise<boolean>;
  verifyAcceptance:(ownerKey:string, roomId:string, requestToken:string, signature:unknown) => Promise<boolean>;
  nickname:() => string;
  /** True while this browser is still in that room as a viewer. */
  inRoom:(roomId:string) => boolean;
  storage?:() => Storage;
  now?:() => number;
  wait?:(ms:number) => Promise<void>;
  /** How often, and for how long, to look for the sharer's acceptance. Their browser has to be open to give it. */
  everyMs?:number; forMs?:number;
};
const text = (value:unknown):value is string => typeof value === 'string' && value.length > 0;
export const UNNAMED_GUEST = 'Invited guest';

/**
 * What the sharer's People list calls a follower who came by invitation: the name the sharer typed for the
 * invitation, with the guest's own nickname after it when they have one and it differs. Without a typed name it is
 * the guest's nickname, as for any follower.
 */
export function invitedFollowerName(invitedAs:unknown, nickname:unknown, clean:(value:unknown)=>string, limit:number):string {
  const given = clean(invitedAs), own = clean(nickname), known = own && own !== UNNAMED_GUEST ? own : '';
  if (!given) return own || UNNAMED_GUEST;
  if (!known || known.toLocaleLowerCase() === given.toLocaleLowerCase()) return given;
  const both = `${given} (${known})`;
  return both.length <= limit ? both : given;
}

export function createInvitedFollow(o:InvitedFollowOptions) {
  const now = o.now ?? Date.now, wait = o.wait ?? (ms => new Promise<void>(resolve => {
    // Waiting for the sharer never keeps a page or a test alive by itself.
    const timer = setTimeout(resolve, ms) as unknown as {unref?:() => void};
    timer.unref?.();
  }));
  const everyMs = o.everyMs ?? 5000, forMs = o.forMs ?? 10 * 60_000;
  const storage = o.storage ?? (() => localStorage);
  const running = new Set<string>();
  // Only the sealed request and its receipt secret survive an interrupted acknowledgement.
  // Do not copy a room invitation or browser session secret into this record.
  type Pending = {owner:string; name:string; envelope:FollowRequest; expires:number};

  /**
   * Call when this browser has entered a room as a viewer. `invitation` is what let it in. If that was not one of the
   * sharer's invitations the coordinator says so and nothing more happens. Resolves to what became of it.
   */
  async function entered(room:{roomId:string; invitation:string; sessionKey:string}):Promise<'following'|'already'|'not-invited'|'declined'|'waiting'|'unavailable'> {
    const {roomId, invitation, sessionKey} = room;
    const invitationHash = await ticketHash(invitation);
    const key = DONE + roomId + ':' + invitationHash;
    if (running.has(key)) return 'waiting';
    let pending:Pending|undefined;
    try {
      const value = storage().getItem(key);
      if (value === '1') return 'already';
      if (value) pending = JSON.parse(value);
    } catch { /* A private window may have only the current visit. */ }
    const save = (value:string) => { try { storage().setItem(key,value); } catch { /* No durable receipt. */ } };
    running.add(key);
    try {
      if (!await o.follows.load()) return 'unavailable';
      const until = now() + forMs;
      let owner:Owner;
      try {
        const lookup = () => o.request({action:'follow-owner', roomId, invitation, viewerSessionKey:sessionKey});
        let found;
        for (;;) {
          try { found = await lookup(); break; }
          catch (error) {
            if ((error as {code?:string}).code !== 'follow-unavailable' || !o.inRoom(roomId) || now() + everyMs >= until) throw error;
            await wait(everyMs);
          }
        }
        if (!text(found.person) || !text(found.personSeal) || !text(found.personProof)) return 'unavailable';
        owner = {person:found.person, personSeal:found.personSeal, personProof:found.personProof, host:text(found.host) ? found.host : 'The sharer'};
      } catch (error) {
        // An older coordinator, or a sharer who has not published who they are, is tried again on the next visit.
        return /Request unavailable/.test((error as Error).message) ? 'not-invited' : 'unavailable';
      }
      // The coordinator is not trusted to say who the sharer is: their own signature over this room has to check out.
      if (!await o.provedOwner({roomId, ...owner})) return 'unavailable';
      if (o.follows.has('blocked',owner.person)) { save('1'); return 'declined'; }
      if (o.follows.has('following', owner.person)) { save('1'); return 'already'; }
      if (!o.inRoom(roomId)) return 'waiting';
      if (!pending || pending.owner !== owner.person || !text(pending.name) || !text(pending.envelope?.requestToken)) {
        const name = o.nickname() || UNNAMED_GUEST;
        const envelope = await o.seal({roomId, personSeal:owner.personSeal,invitationHash}, name);
        if (!envelope) return 'unavailable';
        pending = {owner:owner.person, name, envelope, expires:now()+4*3_600_000};
        save(JSON.stringify(pending));
      }
      const {envelope,name} = pending;
      let receipt:Record<string,unknown>;
      for (;;) {
        if (!o.inRoom(roomId) || now() >= until) return 'waiting';
        try {
          receipt = await o.request({action:'request', roomId, name, message:'', ...envelope, invitation, viewerSessionKey:sessionKey});
          break;
        } catch (error) {
          const status = (error as {status?:number}).status;
          if (status && status < 500 && status !== 429) return 'unavailable';
          await wait(everyMs);
        }
      }
      if (!text(receipt.id) || receipt.token !== envelope.requestToken) return 'unavailable';
      while (now() < until && o.inRoom(roomId)) {
        let status:Record<string,unknown>;
        try { status = await o.request({action:'status', roomId, id:receipt.id, token:envelope.requestToken}); }
        catch { await wait(everyMs); continue; }
        if (status.status === 'declined') { save('1'); return 'declined'; }
        if (status.status === 'approved') {
          if (!await o.verifyAcceptance(owner.person, roomId, envelope.requestToken, status.followAcceptance)) return 'unavailable';
          if (!o.inRoom(roomId) || !await o.follows.load() || o.follows.has('blocked',owner.person)) return 'unavailable';
          if (pending.expires <= now()) {
            pending.expires = now()+4*3_600_000;
            save(JSON.stringify(pending));
          }
          if (!await o.follows.rememberFollowing(owner.person, owner.host, receipt.id, pending.expires, owner.personSeal)) return 'unavailable';
          save('1');
          return 'following';
        }
        await wait(everyMs);
      }
      return 'waiting';
    } finally { running.delete(key); }
  }
  return {entered};
}
