import {REPORT_REASONS} from './report';

/**
 * The site owner's page (ADR-124). It opens only with the owner's key, which is asked for each visit and kept for
 * the tab. From it the owner reads reports, takes a room off Home, closes a room, and refuses a person's key.
 */
export const ownerCopy = {
  none: 'No reports are waiting.',
  wrong: 'That key did not open the owner page.',
  cannot: 'You cannot delete anything from someone\'s own device. Closing a room stops the site letting anyone new in.',
} as const;

type Report = {id:string; at:number; kind:string; reason:string; roomId:string; title?:string; host?:string; owner?:string;
  person?:string; name?:string; post?:string; note?:string};
type Held = {roomId:string; at:number; closed?:boolean; title?:string};
type Refused = {person:string; at:number; name?:string};
type State = {reports:Report[]; rooms:Held[]; keys:Refused[]};
type Storage = Pick<globalThis.Storage,'getItem'|'setItem'|'removeItem'>;

export function createOwnerPage(options:{
  dialog:HTMLDialogElement; form:HTMLFormElement; key:HTMLInputElement; status:HTMLElement; body:HTMLElement;
  reports:HTMLElement; rooms:HTMLElement; keys:HTMLElement; close:HTMLButtonElement;
  request(body:object):Promise<unknown>; when(at:number):string; storage?:Storage|null;
}) {
  const {dialog, form, key, status, body, reports, rooms, keys} = options;
  let storage = options.storage;
  if (storage === undefined) try { storage = globalThis.sessionStorage; } catch { storage = null; }
  const KEY = 'same-end-owner-key';
  let secret = '';
  try { secret = storage?.getItem(KEY) ?? ''; } catch { /* Asked for. */ }
  const reasonWords = new Map<string,string>(REPORT_REASONS);
  const el = <K extends keyof HTMLElementTagNameMap>(tag:K, text = '') => { const node = document.createElement(tag); node.textContent = text; return node; };
  const button = (text:string, act:() => Promise<unknown>) => {
    const node = el('button', text);
    node.type = 'button';
    node.className = 'secondary';
    node.onclick = async () => { node.disabled = true; try { await act(); } catch (error) { status.textContent = (error as Error).message; node.disabled = false; } };
    return node;
  };
  const ask = async (extra:object):Promise<State> => options.request({ownerKey:secret, ...extra}) as Promise<State>;
  const act = (extra:object) => async () => draw(await ask(extra));

  function draw(state:State) {
    body.hidden = false;
    form.hidden = true;
    status.textContent = state.reports.length ? '' : ownerCopy.none;
    const held = new Map(state.rooms.map(room => [room.roomId, room])), refused = new Set(state.keys.map(row => row.person));
    reports.replaceChildren(...state.reports.map(report => {
      const card = el('article'), about = el('h4', `${reasonWords.get(report.reason) ?? report.reason}`);
      card.className = 'owner-report';
      const lines = [
        `${report.kind === 'room' ? 'Room' : report.kind === 'post' ? 'Post' : 'Person'} · ${options.when(report.at)}`,
        `Room: ${report.title || 'untitled'}${report.host ? ` (owner ${report.host})` : ''} · ${report.roomId}`,
        report.name || report.person ? `Person: ${report.name ?? ''} ${report.person ?? ''}`.trim() : '',
        report.post ? `Post: ${report.post}` : '',
        report.note ? `Note: ${report.note}` : '',
      ].filter(Boolean).map(line => el('p', line));
      const actions = el('div');
      actions.className = 'owner-actions';
      const room = held.get(report.roomId);
      if (!room) actions.append(button('Take room off Home', act({action:'owner-room', roomId:report.roomId, off:true, title:report.title})));
      if (!room?.closed) actions.append(button('Close room', act({action:'owner-room', roomId:report.roomId, off:true, closed:true, title:report.title})));
      for (const [person, name, label] of [[report.person, report.name, 'reported person'], [report.owner, report.host, 'room owner']] as const)
        if (person && !refused.has(person)) actions.append(button(`Refuse the ${label}'s key`, act({action:'owner-key', person, refused:true, ...(name ? {name:name.slice(0, 40)} : {})})));
      actions.append(button('Dismiss', act({action:'owner-dismiss', id:report.id})));
      card.append(about, ...lines, actions);
      return card;
    }));
    rooms.replaceChildren(...state.rooms.map(room => {
      const item = el('li', `${room.title || room.roomId} · ${room.closed ? 'closed' : 'off Home'} since ${options.when(room.at)} `);
      item.append(button('Allow again', act({action:'owner-room', roomId:room.roomId, off:false})));
      return item;
    }));
    keys.replaceChildren(...state.keys.map(row => {
      const item = el('li', `${row.name || 'No nickname'} · ${row.person} · refused since ${options.when(row.at)} `);
      item.append(button('Allow again', act({action:'owner-key', person:row.person, refused:false})));
      return item;
    }));
  }

  async function load() {
    try { draw(await ask({action:'owner-reports'})); }
    catch { secret = ''; try { storage?.removeItem(KEY); } catch { /* Nothing kept. */ } body.hidden = true; form.hidden = false; status.textContent = ownerCopy.wrong; }
  }
  form.onsubmit = event => {
    event.preventDefault?.();
    if (!key.value) return;
    secret = key.value;
    key.value = '';
    try { storage?.setItem(KEY, secret); } catch { /* Asked for again next time. */ }
    return load();
  };
  options.close.onclick = () => dialog.close?.();
  return {
    open() {
      body.hidden = true;
      form.hidden = false;
      status.textContent = '';
      if (!dialog.open) dialog.showModal?.();
      if (secret) void load();
    },
  };
}
