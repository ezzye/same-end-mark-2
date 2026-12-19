import {DAY, FOOTBALL_FEEDBACK_PATH, cleanText, utcDay, type Fixture} from '../football-fixture.mjs';
import {roomRequestUrl} from './control-origin';
import {marketName} from './football-guide-model';

export function guideFeedback(guide:HTMLElement, origin:string) {
  const get = <T extends HTMLElement>(id:string) => guide.querySelector<T>('#fg-' + id)!;
  const dialog = get<HTMLDialogElement>('tip-dialog'), form = get<HTMLFormElement>('tip-form');
  const kind = get<HTMLSelectElement>('kind'), teams = get<HTMLInputElement>('teams');
  const inputDate = get<HTMLInputElement>('tip-date'), country = get<HTMLInputElement>('country');
  const note = get<HTMLTextAreaElement>('note'), status = get('tip-status');
  const send = get<HTMLButtonElement>('send'), close = get<HTMLButtonElement>('close');
  let request:AbortController | undefined;

  function open(day:string, market:string, fixture?:Fixture) {
    form.reset();
    status.textContent = '';
    send.hidden = form.hidden = send.disabled = false;
    get('tip-privacy').hidden = false;
    close.textContent = 'Cancel';
    kind.value = fixture ? 'channel' : 'missing';
    teams.value = fixture ? fixture.home + ' v ' + fixture.away : '';
    country.value = market ? marketName(market) : '';
    inputDate.min = utcDay(Date.now() - 3*DAY);
    inputDate.max = utcDay(Date.now() + 8*DAY);
    inputDate.value = day;
    dialog.showModal();
    if (fixture) kind.focus(); else teams.focus();
  }
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    request?.abort();
    request = undefined;
    form.reset();
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (request) return;
    const data = {kind:kind.value,date:inputDate.value,match:teams.value.trim(),
      country:country.value.trim(),note:note.value.trim().replace(/\s+/g,' ')};
    if (!cleanText(data.match,190) || cleanText(data.note,280).length < 3 ||
        (data.country && !cleanText(data.country,64)) || /@|(?:\+?\d[ \-()]*){9,}/.test([data.match,data.country,data.note].join(' '))) {
      status.textContent = 'Add the teams and a short suggestion. Leave out links and personal details.';
      return;
    }
    const current = new AbortController();
    request = current;
    const timer = window.setTimeout(() => current.abort(), 12_000);
    send.disabled = true;
    status.textContent = 'Sending…';
    try {
      const result = await fetch(roomRequestUrl(FOOTBALL_FEEDBACK_PATH,origin), {
        method:'POST', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify(data), signal:current.signal,
      });
      if (request !== current) return;
      if (result.status === 429) {
        status.textContent = 'Too many suggestions just now. Please try again later.';
      } else if (result.status === 400 || result.status === 413) {
        status.textContent = 'Check the date and teams, shorten the note and remove any contact details.';
      } else {
        if (result.status !== 202 || (await result.json())?.sent !== true) throw Error();
        if (request !== current) return;
        form.hidden = send.hidden = get('tip-privacy').hidden = true;
        status.textContent = 'Thanks. Your suggestion is waiting for the site owner to review.';
        close.textContent = 'Done';
        close.focus();
      }
    } catch {
      if (request === current) status.textContent = 'We couldn’t confirm delivery. Check your connection and try again.';
    } finally {
      window.clearTimeout(timer);
      if (request === current) { request = undefined; send.disabled = false; }
    }
  });
  return open;
}
