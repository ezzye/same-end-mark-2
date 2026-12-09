import {fieldTime, instantOf, sayWhen} from './local-time';
import type {Person} from './person-store';
import {PLAN_AHEAD_MS, cleanPlanTitle, isRoomPlan, provedPlan, signPlan, signUnplan, type RoomPlan} from './room-plan';

export const plansCopy = {
  badge: 'Planned',
  invitedBadge: 'Planned · invited only',
  remind: 'Remind me',
  reminding: 'Reminder set',
  remindHow: 'When a room with this title opens, it will be at the top of Home in this browser.',
  takeDown: 'Take down',
  by: (host:string, followed:boolean, mine:boolean) => mine ? 'Your room' : (followed ? 'You follow ' : 'Hosted by ') + host,
  zone: (zone:string) => `Times are in ${zone.replaceAll('_', ' ')}. You can change the time zone under People.`,
  nickname: 'Pick a nickname under People first.',
  title: 'Give the room a title, without a link.',
  when: 'Pick a date and time.',
  skipped: 'The clocks skip that time. Pick another.',
  past: 'Pick a time that is still to come.',
  far: 'Pick a time in the next sixty days.',
  key: 'This browser cannot sign a planned room.',
  saved: 'It is on Home.',
  invitesUnavailable: 'Invitations are temporarily unavailable. Try again, or tick Show it on Home to make the plan public.',
  savedInvited: 'Planned. Invite people from its card above.',
  submit: 'Put it on Home',
  submitInvited: 'Plan it for invited people',
  open: 'Anyone can see a planned room. It stays until a day after its time. You can plan three at a time.',
  invitedOnly: 'Only people you invite can see it. It stays until a day after its time. You can plan three at a time.',
  removed: 'Taken down.',
  failed: 'Could not save that. Try again.',
  reminded: 'You asked for a reminder',
} as const;

type Reminder = {id:string; person:string; atMs:number};
type PlansOptions = {
  section:HTMLElement; list:HTMLElement; planner:HTMLElement; form:HTMLFormElement; title:HTMLInputElement; when:HTMLInputElement;
  zoneNote:HTMLElement; status:HTMLElement;
  request(body:object):Promise<unknown>;
  person():Promise<Person>;
  /** The time zone the person reads times in. */
  zone():string;
  follows?:{has(list:'following'|'blocked', key:unknown):boolean};
  storage?:Pick<Storage,'getItem'|'setItem'>|null;
  now?:()=>number;
  /** The tick box that puts a plan on Home, the button and the note that follow it, and the planner's guest lists (ADR-138). */
  onHome?:HTMLInputElement; submit?:HTMLElement; note?:HTMLElement;
  invites?:{own(me:string|undefined):RoomPlan[]; planned(plan:RoomPlan):void; forget(plan:RoomPlan):void; panel(plan:RoomPlan):HTMLElement};
  /** Asks Home to read the list again after a change. */
  refresh():void;
};

const REMINDERS = 'same-end-reminders';
const DAY_MS = 86_400_000, EARLY_MS = 30 * 60_000;

/** Planned rooms on Home: what people mean to open, when, in the reader's own time, and a reminder kept in this browser. */
export function createHomePlans(options:PlansOptions) {
  const {section, list, planner, form, status} = options;
  const now = options.now ?? Date.now;
  let storage = options.storage;
  if (storage === undefined) try { storage = globalThis.localStorage; } catch { storage = null; }
  let reminders:Reminder[] = [];
  let submitting = false;
  let shown:RoomPlan[] = [], drawn = '', me:string|undefined, revision = 0, guestsKept = false;

  function readReminders() {
    if (!storage) return;
    try {
      const saved:unknown = JSON.parse(storage?.getItem(REMINDERS) ?? '[]');
      reminders = (Array.isArray(saved) ? saved : []).filter((row):row is Reminder => !!row && typeof row.id === 'string' &&
        typeof row.person === 'string' && Number.isSafeInteger(row.atMs) && row.atMs + DAY_MS > now()).slice(-40);
    } catch { storage = null; }
  }
  function writeReminders() {
    try { storage?.setItem(REMINDERS, JSON.stringify(reminders)); } catch { storage = null; /* The reminder lasts for this visit. */ }
  }
  const reminding = (plan:RoomPlan) => reminders.some(row => row.id === plan.id && row.person === plan.person);

  function draw() {
    const zone = options.zone();
    // A plan kept off Home is known only to its planner's browser and to the people invited.
    const invited = guestsKept ? options.invites?.own(me).filter(plan => plan.atMs + DAY_MS > now()) ?? [] : [];
    const plans = [...shown.filter(plan => !options.follows?.has('blocked', plan.person)), ...invited];
    const followed = (plan:RoomPlan) => !!options.follows?.has('following', plan.person);
    plans.sort((a, b) => Number(followed(b)) - Number(followed(a)) || a.atMs - b.atMs || a.id.localeCompare(b.id));
    const signature = JSON.stringify([zone, me, guestsKept, plans.map(plan => [plan.id, plan.proof, followed(plan), reminding(plan)])]);
    if (signature === drawn) return;
    drawn = signature;
    section.hidden = !plans.length;
    list.replaceChildren(...plans.map(plan => {
      const card = document.createElement('article'), title = document.createElement('h3'), when = document.createElement('p');
      const badge = document.createElement('span'), button = document.createElement('button'), note = document.createElement('p');
      const mine = plan.person === me;
      card.className = 'directory-card directory-plan-card';
      title.textContent = plan.title;
      badge.className = 'directory-plan-badge';
      badge.textContent = plan.invited ? plansCopy.invitedBadge : plansCopy.badge;
      when.className = 'directory-room-presence';
      when.textContent = `${plansCopy.by(plan.host, followed(plan), mine)} · ${sayWhen(plan.atMs, zone)}`;
      note.setAttribute('role', 'status');
      button.type = 'button';
      button.className = 'secondary';
      if (mine) {
        button.textContent = plansCopy.takeDown;
        button.onclick = () => void takeDown(plan, note, button);
      } else {
        const set = reminding(plan);
        button.textContent = set ? plansCopy.reminding : plansCopy.remind;
        button.setAttribute('aria-pressed', String(set));
        if (set) note.textContent = plansCopy.remindHow;
        button.onclick = () => {
          readReminders();
          reminders = set ? reminders.filter(row => !(row.id === plan.id && row.person === plan.person))
            : [...reminders, {id:plan.id, person:plan.person, atMs:plan.atMs}];
          writeReminders();
          draw();
          (list.querySelector?.(`[data-plan="${plan.id}"] button`) as HTMLElement | null)?.focus?.();
          options.refresh();
        };
      }
      card.setAttribute('data-plan', plan.id);
      card.append(title, badge, when, button, note);
      if (mine && guestsKept && options.invites) card.append(options.invites.panel(plan));
      return card;
    }));
  }

  async function takeDown(plan:RoomPlan, note:HTMLElement, button:HTMLButtonElement) {
    button.disabled = true;
    try {
      const unplan = await signUnplan(await options.person(), plan.id);
      if (!unplan) throw Error(plansCopy.key);
      await options.request({action:'unplan', ...unplan});
      shown = shown.filter(other => other !== plan);
      options.invites?.forget(plan);
      drawn = '';
      draw();
      status.textContent = plansCopy.removed;
      options.refresh();
    } catch (error) {
      note.textContent = (error as Error).message || plansCopy.failed;
      button.disabled = false;
    }
  }

  const invitedOnly = () => !!options.invites && options.onHome?.checked === false;
  function prepareForm() {
    const zone = options.zone();
    if (options.onHome) (options.onHome.closest?.('label') as HTMLElement|null ?? options.onHome).hidden = !options.invites || (!guestsKept && !invitedOnly());
    if (options.submit) options.submit.textContent = invitedOnly() ? plansCopy.submitInvited : plansCopy.submit;
    if (options.note) options.note.textContent = invitedOnly() ? (guestsKept ? plansCopy.invitedOnly : plansCopy.invitesUnavailable) : plansCopy.open;
    options.zoneNote.textContent = plansCopy.zone(zone);
    options.when.min = fieldTime(now(), zone);
    options.when.max = fieldTime(now() + PLAN_AHEAD_MS, zone);
  }
  planner.addEventListener?.('toggle', prepareForm);
  options.onHome?.addEventListener?.('change', prepareForm);
  form.onsubmit = event => {
    event.preventDefault?.();
    if (submitting) return;
    submitting = true;
    return (async () => {
      const say = (words:string) => { status.textContent = words; };
      const invited = invitedOnly();
      if (invited && !guestsKept) return say(plansCopy.invitesUnavailable);
      const zone = options.zone(), title = cleanPlanTitle(options.title.value);
      if (!title) return say(plansCopy.title);
      if (!options.when.value) return say(plansCopy.when);
      const atMs = instantOf(options.when.value, zone);
      if (atMs === undefined) return say(plansCopy.skipped);
      if (atMs <= now()) return say(plansCopy.past);
      if (atMs > now() + PLAN_AHEAD_MS) return say(plansCopy.far);
      const person = await options.person();
      if (!person.nickname) return say(plansCopy.nickname);
      const plan = await signPlan(person, title, atMs, invited);
      if (!plan) return say(plansCopy.key);
      try {
        await options.request({action:'plan', plan});
        if (invited) { options.invites!.planned(plan); drawn = ''; draw(); }
        options.title.value = '';
        options.when.value = '';
        say(invited ? plansCopy.savedInvited : plansCopy.saved);
        options.refresh();
      } catch (error) { say((error as Error).message || plansCopy.failed); }
    })().finally(() => { submitting = false; });
  };

  readReminders();
  return {
    /** Shows the plans the coordinator sent. Anything other than a list means it keeps none, and planning stays out of sight. */
    async show(plans:unknown, guests = false) {
      const mine = ++revision;
      if (!Array.isArray(plans)) { planner.hidden = true; shown = []; guestsKept = false; draw(); return; }
      const person = await options.person().catch(() => undefined);
      const checked = await Promise.all(plans.filter(isRoomPlan).slice(0, 200).map(async plan => {
        return !plan.invited && await provedPlan(plan) ? plan : undefined;
      }));
      if (mine !== revision) return;
      me = person?.publicKey;
      guestsKept = guests;
      planner.hidden = !me;
      shown = checked.filter((plan):plan is RoomPlan => !!plan);
      readReminders();
      prepareForm();
      draw();
    },
    /** Draws again after the time zone or the lists of people change. */
    redraw() { prepareForm(); drawn = ''; draw(); },
    /** Match an extant, verified plan to its verified owner and room title. */
    reminded(owner:unknown, title:unknown) {
      const time = now();
      const normal = (value:string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('en-US');
      return typeof owner === 'string' && typeof title === 'string' && shown.some(plan =>
        plan.person === owner && normal(plan.title) === normal(title) && !options.follows?.has('blocked', owner) &&
        reminders.some(row => row.person === owner && row.id === plan.id) &&
        time >= plan.atMs - EARLY_MS && time < plan.atMs + DAY_MS);
    },
  };
}
