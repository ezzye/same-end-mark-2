import {sayWhen} from './local-time';
import {cleanNickname} from './nickname';
import {calendarFileFor, googleCalendarLink} from './plan-calendar';
import {invitationLink, parseInvitationLink, provedGuestSeal, sealReply} from './plan-invite';
import {provedPlan, type RoomPlan} from './room-plan';

export const invitationCopy = {
  opening: 'Opening your invitation…',
  gone: 'This invitation is no longer available. Ask whoever sent it for a new one.',
  unreachable: 'Could not open your invitation. Check your connection and try again.',
  from: (host:string, when:string) => `${host} invites you · ${when}`,
  before: 'When the room opens, Come in appears here. Keep this link: it is your way in, once, from this browser.',
  open: 'The room is open.',
  enter: 'Come in',
  name: 'Give your name so they know who replied.',
  going: (host:string) => `${host} will see that you are going.`,
  notGoing: (host:string) => `${host} will see that you can’t make it.`,
  replied: 'You have replied. You can change your answer.',
  failed: 'Could not send your reply. Try again.',
} as const;
const LOOK_MS = 20_000;

type Parts = {dialog:HTMLDialogElement; title:HTMLElement; when:HTMLElement; state:HTMLElement; enter:HTMLButtonElement; calendar:HTMLButtonElement;
  google:HTMLAnchorElement; form:HTMLFormElement; name:HTMLInputElement; yes:HTMLButtonElement; no:HTMLButtonElement; status:HTMLElement; close:HTMLButtonElement};

/** What a guest sees on opening their invitation (ADR-138): the plan in their own time, a calendar entry, a reply, and the way in. */
export function createInvitationPage(options:Parts & {
  request(body:object):Promise<unknown>;
  zone():string;
  nickname():string;
  origin:string;
  /** Opens the room with the guest's one-use link. */
  join(roomId:string, ticket:string):void;
  download(file:File):boolean|void;
  now?:()=>number;
}) {
  const {dialog, state, enter, status} = options;
  let looking:number|undefined, requestNumber = 0;
  let held:{id:string; ticket:string; plan?:RoomPlan; seal?:string; roomId?:string}|undefined, timer:ReturnType<typeof setInterval>|undefined, visit = 0;
  const controls = [options.calendar, options.google, options.form, enter];
  const say = (words:string) => { status.textContent = words; };

  function draw() {
    const plan = held?.plan;
    for (const control of controls) control.hidden = !plan;
    if (!held || !plan) {
      options.google.removeAttribute('href');
      options.calendar.onclick = enter.onclick = null;
      return;
    }
    const {roomId, ticket} = held, link = invitationLink(options.origin, held.id, ticket);
    options.title.textContent = plan.title;
    options.when.textContent = invitationCopy.from(plan.host, sayWhen(plan.atMs, options.zone()));
    state.textContent = roomId ? invitationCopy.open : invitationCopy.before;
    enter.hidden = !roomId;
    options.google.href = googleCalendarLink(plan, link);
    options.calendar.onclick = () => {
      if (options.download(calendarFileFor(plan, link)) === false) say('Could not download the calendar file. Try again or choose Google Calendar.');
    };
    enter.onclick = roomId ? () => {
      if (enter.disabled) return;
      enter.disabled = true;
      void look(roomId);
    } : null;
  }
  function stop() { clearInterval(timer); timer = undefined; }

  async function look(enterRoom?:string) {
    const mine = visit, link = held;
    if (!link || (!enterRoom && looking === mine)) return;
    // Pressing Come in takes a fresh reading even when an older poll is in flight.
    // Its answer owns the door until a newer reading or a different visit takes over.
    const request = ++requestNumber;
    const current = () => mine === visit && request === requestNumber && dialog.open;
    looking = mine;
    const first = !link.plan;
    try {
      const data = await options.request({action:'invitation', id:link.id, ticket:link.ticket}) as {plan?:RoomPlan; seal?:string; sealProof?:string; roomId?:unknown; replied?:unknown};
      if (!current()) return;
      if (!data.plan || data.plan.id !== link.id || !await provedPlan(data.plan) || !await provedGuestSeal(data.plan, data.seal, data.sealProof)) throw Object.assign(Error(), {code:'invitation-gone'});
      if (!current()) return;
      held = {id:link.id, ticket:link.ticket, plan:data.plan, seal:data.seal, ...(typeof data.roomId === 'string' ? {roomId:data.roomId} : {})};
      draw();
      if (enterRoom && held.roomId === enterRoom) {
        stop();
        dialog.close();
        options.join(enterRoom, link.ticket);
        return;
      }
      if (first) {
        options.name.value = options.nickname();
        say(data.replied === true ? invitationCopy.replied : '');
      }
    } catch (error) {
      if (!current()) return;
      const gone = (error as {code?:string}).code === 'invitation-gone';
      if (gone) {
        visit++; stop();
        held = undefined;
        options.title.textContent = '';
        options.when.textContent = '';
        say('');
      } else {
        // Keep the link so an offline visitor can reconnect. Recheck the room before showing the door again.
        delete link.roomId;
      }
      draw();
      state.textContent = gone ? invitationCopy.gone : invitationCopy.unreachable;
    } finally {
      if (request === requestNumber) {
        looking = undefined;
        enter.disabled = false;
      }
    }
  }

  function reply(going:boolean) {
    const mine = visit, link = held, name = cleanNickname(options.name.value), host = link?.plan?.host;
    if (!link?.seal || !host) return;
    if (!name) return say(invitationCopy.name);
    options.yes.disabled = options.no.disabled = true;
    void (async () => {
      try {
        const sealed = await sealReply(link.seal!, link.id, {going, name});
        if (!sealed) throw Error();
        await options.request({action:'invitation-reply', id:link.id, ticket:link.ticket, reply:sealed});
        if (mine === visit) say((going ? invitationCopy.going : invitationCopy.notGoing)(host));
      } catch {
        if (mine === visit) say(invitationCopy.failed);
      } finally {
        if (mine === visit) options.yes.disabled = options.no.disabled = false;
      }
    })();
  }
  options.form.onsubmit = event => event.preventDefault();
  options.yes.onclick = () => reply(true);
  options.no.onclick = () => reply(false);
  options.close.onclick = () => dialog.close?.();
  dialog.addEventListener?.('close', () => { if (!dialog.open) { visit++; stop(); held = undefined; } });
  const refreshVisible = () => { if (dialog.open && !globalThis.document?.hidden) void look(); };
  globalThis.document?.addEventListener?.('visibilitychange', refreshVisible);
  globalThis.addEventListener?.('online', refreshVisible);

  return {
    /** Shows the invitation in this address, if it is one. */
    open(hash:string):boolean {
      const link = parseInvitationLink(hash);
      if (!link) return false;
      if (dialog.open && held?.id === link.id && held.ticket === link.ticket) return true;
      visit++; stop();
      held = undefined; draw();
      options.title.textContent = '';
      options.when.textContent = '';
      state.textContent = invitationCopy.opening;
      say('');
      options.yes.disabled = options.no.disabled = enter.disabled = false;
      if (!dialog.open) dialog.showModal?.();
      held = link;
      void look();
      // A host can open early or withdraw an invitation. Keep an open, visible invitation current in either case.
      timer = setInterval(refreshVisible, LOOK_MS);
      return true;
    },
    /** Draws again after the reader changes time zone. */
    redraw() { if (held?.plan) draw(); },
  };
}
