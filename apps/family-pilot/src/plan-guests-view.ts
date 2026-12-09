import {calendarFileFor, invitationMessage} from './plan-calendar';
import type {Guest, PlanGuests} from './plan-guests';
import type {GuestReply} from './plan-invite';
import type {RoomPlan} from './room-plan';
import {sendTargets} from './send-to-people';

export const guestPanelCopy = {
  open: 'Invite people',
  count: (invited:number, going:number) => `Invite people · ${invited} invited${going ? `, ${going} going` : ''}`,
  who: 'Who is it for',
  add: 'Add',
  send: 'Send',
  remove: 'Remove',
  notSent: 'Not sent yet',
  prepared: 'Ready to send. No reply yet',
  waiting: 'Shared. Delivery unconfirmed',
  reply: (reply:GuestReply, guest:Guest) => (reply.going ? 'Going' : 'Can’t make it') + (reply.name === guest.name ? '' : `, as ${reply.name}`),
  how: 'Each invitation is for one person. It shows them the time in their own time zone, adds it to their calendar, takes their reply and lets them into your room once, from one browser.',
  room: 'A room holds four devices with yours, or eight once you tick that you own what you share. Anyone beyond that is told the room is full.',
  mine: 'Add to my calendar',
  letIn: 'Let guests into this room',
  letInDone: 'Your guests’ invitations open this room.',
  share: 'Share…',
  copy: 'Copy',
  copied: 'Copied. Paste it into a message.',
  file: 'Calendar file',
  failed: 'Could not do that. Try again.',
} as const;

type Deps = {
  zone():string;
  /** The device's own share sheet, when it has one. */
  share?:(data:{title:string; text:string; url:string; files?:File[]})=>Promise<void>;
  canShare?:(data:{files:File[]})=>boolean;
  copy(text:string):Promise<void>;
  download(file:File):boolean|void;
  open(href:string):void;
  /** Asks Home to draw the planned rooms again. */
  changed():void;
};
const make = <K extends keyof HTMLElementTagNameMap>(tag:K, words = '', className = '') => {
  const node = document.createElement(tag);
  if (words) node.textContent = words;
  if (className) node.className = className;
  return node;
};
const button = (words:string, press:()=>unknown) => {
  const node = make('button', words, 'secondary');
  node.type = 'button';
  node.onclick = () => void press();
  return node;
};

/** The planner's guest list on their own planned room: add someone, send their invitation, see who is coming. */
export function createGuestPanels(guests:PlanGuests, deps:Deps) {
  const panels = new Map<string,{element:HTMLElement; refresh():void}>();

  function build(plan:RoomPlan) {
    const panel = make('details', '', 'plan-guests'), summary = make('summary', guestPanelCopy.open);
    const form = make('form'), label = make('label', guestPanelCopy.who + ' '), name = make('input'), add = make('button', guestPanelCopy.add);
    const list = make('ul', '', 'plan-guest-list'), status = make('p'), actions = make('p', '', 'plan-guest-actions');
    const room = make('p', guestPanelCopy.room, 'small');
    let replies = new Map<string,GuestReply>(), sending:string|undefined, busy = false, checking = false, lastDraw = '';
    let refreshTimer:ReturnType<typeof setInterval>|undefined;
    name.type = 'text'; name.maxLength = 40; name.autocomplete = 'off'; name.required = true;
    label.append(name);
    form.append(label, add);
    status.setAttribute('role', 'status');
    const say = (words:string) => { status.textContent = words; };
    const attempt = async (work:()=>Promise<unknown>) => {
      if (busy) return;
      busy = true;
      try { await work(); } catch (error) { say((error as Error).message || guestPanelCopy.failed); } finally { busy = false; draw(); }
    };

    function download(file:File) {
      if (deps.download(file) === false) { say('Could not download the calendar file. Try again.'); return false; }
      return true;
    }
    function sendRow(guest:Guest) {
      const row = make('div', '', 'invite-send'), link = guests.link(plan, guest);
      const message = invitationMessage(plan, link, deps.zone());
      const file = () => calendarFileFor(plan, link);
      const done = (words = '', shared = false) => { guests.sent(plan, guest, shared); say(words); draw(); };
      const copyByHand = () => {
        say('Select and copy the invitation below, then paste it into your message.');
        let field = row.querySelector('textarea');
        if (!field) {
          field = make('textarea');
          field.setAttribute('aria-label', 'Invitation to copy');
          field.readOnly = true;
          field.value = message.text;
          row.append(field);
        }
        field.focus();
        field.select();
      };
      if (deps.share) row.append(button(guestPanelCopy.share, async () => {
        const files = [file()];
        try {
          await deps.share!({title:message.subject, text:message.body, url:link, ...(deps.canShare?.({files}) ? {files} : {})});
          done('', true);
        } catch (error) {
          if ((error as Error)?.name !== 'AbortError') say('The share sheet could not open. Choose a messaging app or Copy.');
        }
      }));
      for (const target of sendTargets(message.text, message.body, link).filter(target => ['whatsapp', 'messages', 'email'].includes(target.id))) {
        const href = target.id === 'email' ? target.href.replace('mailto:?', `mailto:?subject=${encodeURIComponent(message.subject)}&`) : target.href;
        row.append(button(target.label, () => {
          try { deps.open(href); done('Finish sending in your messaging app.'); }
          catch { copyByHand(); }
        }));
      }
      row.append(button(guestPanelCopy.copy, async () => {
        try { await deps.copy(message.text); done(guestPanelCopy.copied); }
        catch { copyByHand(); }
      }), button(guestPanelCopy.file, () => {
        if (download(file())) done('Attach the calendar file to your message.');
      }));
      return row;
    }

    function draw() {
      const invited = guests.guests(plan), here = guests.inRoom(plan);
      const signature = JSON.stringify([invited, [...replies], sending, here, guests.hosting(), deps.zone()]);
      if (signature === lastDraw) return;
      lastDraw = signature;
      summary.textContent = invited.length ? guestPanelCopy.count(invited.length, invited.filter(guest => replies.get(guest.ticket)?.going).length) : guestPanelCopy.open;
      list.replaceChildren(...invited.map(guest => {
        const item = make('li'), who = make('strong', guest.name), reply = replies.get(guest.ticket);
        const state = make('span', reply ? guestPanelCopy.reply(reply, guest) : guest.sent ? guestPanelCopy.waiting : guest.prepared ? guestPanelCopy.prepared : guestPanelCopy.notSent);
        const send = button(guestPanelCopy.send, () => { sending = sending === guest.ticket ? undefined : guest.ticket; draw(); });
        send.setAttribute('aria-expanded', String(sending === guest.ticket));
        item.setAttribute('data-guest', guest.name);
        if (reply) item.setAttribute('data-going', String(reply.going));
        item.append(who, state, send, button(guestPanelCopy.remove, () => attempt(async () => { await guests.withdraw(plan, guest.ticket); say(''); })));
        if (sending === guest.ticket) item.append(sendRow(guest));
        return item;
      }));
      room.hidden = invited.length < 4;
      actions.replaceChildren(button(guestPanelCopy.mine, () => download(calendarFileFor(plan, new URL('/', location.origin).href))),
        ...(guests.hosting() && invited.length && !here ? [button(guestPanelCopy.letIn, () => attempt(async () => { await guests.letIn(plan); say(guestPanelCopy.letInDone); }))] : []));
      if (here && !status.textContent) say(guestPanelCopy.letInDone);
    }
    async function refresh() {
      if (checking) return;
      checking = true;
      try {
        const found = await guests.replies(plan);
        if (found === 'gone') return deps.changed();
        replies = found;
        draw();
      } catch { /* Leave the list available for sending while the network recovers. */ }
      finally { checking = false; }
    }
    function watch() {
      if (!panel.open || !panel.isConnected) {
        clearInterval(refreshTimer);
        refreshTimer = undefined;
        return;
      }
      if (!document.hidden) void refresh();
      refreshTimer ??= setInterval(watch, 20_000);
    }

    form.onsubmit = event => {
      event.preventDefault();
      void attempt(async () => {
        const guest = await guests.add(plan, name.value);
        name.value = '';
        sending = guest.ticket;
        say('');
      });
    };
    panel.addEventListener('toggle', watch);
    panel.append(summary, form, list, make('p', guestPanelCopy.how, 'small'), room, actions, status);
    draw();
    return {element:panel, refresh:() => { draw(); if (panel.open) void refresh(); }};
  }

  return {
    /** The same panel each time Home is drawn, so an open list and a half-typed name survive a refresh. */
    panel(plan:RoomPlan):HTMLElement {
      const key = plan.person + plan.id;
      let panel = panels.get(key);
      if (!panel) panels.set(key, panel = build(plan));
      else panel.refresh();
      return panel.element;
    },
  };
}
