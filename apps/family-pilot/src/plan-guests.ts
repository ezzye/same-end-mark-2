import {cleanNickname} from './nickname';
import type {Person} from './person-store';
import {invitationLink, isTicket, newTicket, openReply, signGuest, signGuestReplies, signPlanRoom, ticketHash, type GuestReply} from './plan-invite';
import {isRoomPlan, type RoomPlan} from './room-plan';

/** Someone the planner invited: the planner's own name for them, and their ticket. Both stay in the planner's browser (ADR-138). */
export type Guest = {name:string; ticket:string; sent?:true; prepared?:true};
type Saved = {plan:RoomPlan; revision:number; guests:Guest[]; pending?:Guest[]; roomId?:string; admissionPending?:true};
type HostRoom = {roomId:string; hostToken:string; title:string};

export const guestsCopy = {
  name: 'Say who the invitation is for.',
  twice: 'You have already invited someone by that name.',
  full: (most:number) => `A planned room can have ${most} invitations.`,
  key: 'This browser cannot sign an invitation.',
  noRoom: 'Start your room first.',
} as const;
export const GUESTS_MOST = 24;
const normalTitle = (title:string) => title.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('en-GB');
const STORE = 'same-end-plan-guests-v1', DAY_MS = 86_400_000, EARLY_MS = 30 * 60_000;

/** The planner's side of invitations: who was invited, their links, their replies, and letting them into the room. */
export function createPlanGuests(options:{
  request(body:object):Promise<unknown>;
  registerInvitation?:(roomId:string, hash:string, name:string)=>Promise<boolean>;
  person():Promise<Person>;
  origin:string;
  /** The room this browser is hosting now, if any. */
  hostRoom():HostRoom|undefined;
  storage?:Pick<Storage,'getItem'|'setItem'>|null;
  now?:()=>number;
}) {
  const now = options.now ?? Date.now;
  let storage = options.storage;
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  let saved:Saved[] = [];
  const hashes = new Map<string,string>();

  const validGuest = (guest:Guest) => !!guest && guest.name === cleanNickname(guest.name) && !!guest.name && isTicket(guest.ticket);
  function read() {
    if (!storage) return;
    try {
      const rows:unknown = JSON.parse(storage.getItem(STORE) ?? '[]');
      saved = (Array.isArray(rows) ? rows : []).filter((row):row is Saved => !!row && isRoomPlan(row.plan) && Number.isSafeInteger(row.revision) &&
        Array.isArray(row.guests) && row.guests.every(validGuest) &&
        (row.pending === undefined || (Array.isArray(row.pending) && row.pending.every(validGuest))) && row.plan.atMs + DAY_MS > now()).slice(-12);
    } catch { storage = null; }
  }
  function write() {
    try { storage?.setItem(STORE, JSON.stringify(saved)); } catch { storage = null; /* The list lasts for this visit. */ }
  }
  const same = (a:RoomPlan, b:RoomPlan) => a.id === b.id && a.person === b.person;
  const find = (plan:RoomPlan) => saved.find(row => same(row.plan, plan));
  function entry(plan:RoomPlan):Saved {
    let row = find(plan);
    if (!row) saved.push(row = {plan, revision:0, guests:[]});
    return row;
  }
  async function hashOf(ticket:string) {
    let hash = hashes.get(ticket);
    if (!hash) hashes.set(ticket, hash = await ticketHash(ticket));
    return hash;
  }
  const failed = (error:unknown, code:string) => (error as {code?:string})?.code === code;

  /** Sends one change, taking the coordinator's count first when another tab of this browser has moved it on. */
  async function change(plan:RoomPlan, body:(revision:number)=>Promise<object|undefined>, apply:(row:Saved)=>void) {
    for (let attempt = 0; ; attempt++) {
      read();
      const revision = entry(plan).revision + 1;
      const signed = await body(revision);
      if (!signed) throw Error(guestsCopy.key);
      try { await options.request(signed); } catch (error) {
        if (attempt || !failed(error, 'guest-list-changed')) throw error;
        await replies(plan);
        continue;
      }
      // A Home refresh or a different tab can re-read the list while the request is in flight.
      read();
      const row = entry(plan);
      row.revision = Math.max(row.revision, revision);
      apply(row);
      if (row.roomId) row.admissionPending = true;
      write();
      if (row.roomId && row.roomId === options.hostRoom()?.roomId) {
        // The regular host heartbeat retries the same list after a network failure.
        await letIn(plan).catch(() => {});
      }
      return;
    }
  }

  async function add(plan:RoomPlan, called:unknown):Promise<Guest> {
    read();
    const name = cleanNickname(called), row = entry(plan);
    if (!name) throw Error(guestsCopy.name);
    const calledName = (guest:Guest) => guest.name.toLocaleLowerCase() === name.toLocaleLowerCase();
    if (row.guests.some(calledName)) throw Error(guestsCopy.twice);
    // Preserve a ticket before submitting its hash. A lost response or a reload can then retry the same invitation.
    const pending = row.pending ??= [];
    let guest = pending.find(calledName);
    if (!guest) {
      if (row.guests.length + pending.length >= GUESTS_MOST) throw Error(guestsCopy.full(GUESTS_MOST));
      pending.push(guest = {name, ticket:newTicket()});
      write();
    }
    const adding = guest, hash = await hashOf(adding.ticket), person = await options.person();
    await change(plan, revision => signGuest(person, plan.id, revision, {add:hash}), current => {
      if (!current.guests.some(other => other.ticket === adding.ticket)) current.guests.push(adding);
      current.pending = current.pending?.filter(other => other.ticket !== adding.ticket);
      if (!current.pending?.length) delete current.pending;
    });
    return adding;
  }

  async function withdraw(plan:RoomPlan, ticket:string) {
    read();
    const row = find(plan), guest = row?.guests.find(guest => guest.ticket === ticket);
    if (!row || !guest) return;
    const hash = await hashOf(ticket), person = await options.person();
    await change(plan, revision => signGuest(person, plan.id, revision, {withdraw:hash}), current => {
      current.guests = current.guests.filter(other => other.ticket !== ticket);
    });
  }

  /** Each guest's reply, opened in this browser. 'gone' when the coordinator no longer has the plan. */
  async function replies(plan:RoomPlan):Promise<Map<string,GuestReply>|'gone'> {
    read();
    const before = find(plan);
    const previousRoom = before?.roomId;
    const asked = await signGuestReplies(await options.person(), plan.id, now());
    if (!asked) throw Error(guestsCopy.key);
    let data:{revision?:unknown; roomId?:unknown; replies?:unknown};
    try { data = await options.request(asked) as typeof data; } catch (error) {
      if (!failed(error, 'invitation-gone')) throw error;
      forget(plan);
      return 'gone';
    }
    read();
    if (before && !find(plan)) return 'gone';
    const row = entry(plan);
    if (Number.isSafeInteger(data.revision)) row.revision = Math.max(row.revision, data.revision as number);
    if (row.roomId === previousRoom) row.roomId = typeof data.roomId === 'string' ? data.roomId : undefined;
    write();
    const person = await options.person(), opened = new Map<string,GuestReply>();
    const sealed = new Map((Array.isArray(data.replies) ? data.replies as {hash?:unknown; reply?:unknown}[] : []).map(reply => [reply?.hash, reply?.reply]));
    for (const guest of row.guests) {
      const reply = await openReply(person, plan.id, sealed.get(await hashOf(guest.ticket)));
      if (reply) opened.set(guest.ticket, reply);
    }
    return opened;
  }

  /** Makes every guest's link a way into the room this browser is hosting. */
  async function letIn(plan:RoomPlan) {
    read();
    const room = options.hostRoom(), revision = entry(plan).revision;
    if (!room) throw Error(guestsCopy.noRoom);
    const signed = await signPlanRoom(await options.person(), plan.id, room.roomId, room.hostToken);
    if (!signed) throw Error(guestsCopy.key);
    // Register in the planner's browser before opening the door. Guest names never leave this device.
    if (options.registerInvitation) {
      for (const guest of entry(plan).guests) {
        await options.registerInvitation(room.roomId,await hashOf(guest.ticket),guest.name).catch(()=>false);
      }
    }
    await options.request(signed);
    read();
    const row = find(plan);
    if (!row) return;
    row.roomId = room.roomId;
    if (revision === row.revision) delete row.admissionPending;
    write();
  }

  function forget(plan:RoomPlan) {
    read();
    saved = saved.filter(row => !same(row.plan, plan));
    write();
  }

  read();
  return {
    add, withdraw, replies, letIn, forget,
    guests(plan:RoomPlan):Guest[] { read(); return find(plan)?.guests ?? []; },
    link:(plan:RoomPlan, guest:Guest) => invitationLink(options.origin, plan.id, guest.ticket),
    sent(plan:RoomPlan, guest:Guest, shared = false) {
      read();
      const current = find(plan)?.guests.find(other => other.ticket === guest.ticket);
      if (!current) return;
      if (shared) current.sent = true;
      else current.prepared = true;
      write();
    },
    /** True when this plan's guests come into the room this browser is hosting. */
    inRoom(plan:RoomPlan) { const room = options.hostRoom(); return !!room && find(plan)?.roomId === room.roomId; },
    hosting:() => !!options.hostRoom(),
    /** Remembers a plan kept off Home, which only this browser can show its planner. */
    planned(plan:RoomPlan) { read(); entry(plan); write(); },
    /** This person's plans that are kept off Home. */
    own(me:string|undefined):RoomPlan[] {
      read();
      return saved.filter(row => row.plan.invited && row.plan.person === me).map(row => row.plan);
    },
    /** Auto-open one unambiguous plan. Overlapping plans and moving guests to another room require the host's choice. */
    async due():Promise<RoomPlan|undefined> {
      const room = options.hostRoom();
      if (!room) return;
      const me = (await options.person()).publicKey, at = now();
      read();
      const mine = saved.filter(row => row.plan.person === me);
      const linked = mine.filter(row => row.roomId === room.roomId);
      const eligible = mine.filter(row => !row.roomId && row.guests.length && normalTitle(room.title) === normalTitle(row.plan.title) && at >= row.plan.atMs - EARLY_MS && at < row.plan.atMs + DAY_MS);
      const row = linked.length ? linked.find(row => row.admissionPending) : eligible.length === 1 ? eligible[0] : undefined;
      if (!row || options.hostRoom()?.roomId !== room.roomId) return;
      await letIn(row.plan);
      return row.plan;
    },
  };
}
export type PlanGuests = ReturnType<typeof createPlanGuests>;
