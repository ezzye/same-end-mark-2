/**
 * Report (ADR-124). Anyone can tell the site owner about a room, a post or a person. A report says which room, and
 * perhaps which person and post, with a reason and a short note. It never carries the content, and it does not say
 * who sent it.
 */
export const REPORT_REASONS = [
  ['child', 'A child at risk, or sexual content involving a child'],
  ['threat', 'Threats, harassment or bullying'],
  ['sexual', 'Sexual or violent content'],
  ['hate', 'Hate'],
  ['illegal', 'Something else illegal'],
  ['other', 'Something else'],
] as const;
export type ReportReason = typeof REPORT_REASONS[number][0];
export type ReportSubject = {kind:'room'|'post'|'person'; roomId?:string; title?:string; person?:string; name?:string; post?:string};

export const reportCopy = {
  button: 'Report',
  about: (subject:ReportSubject) => subject.kind === 'person' ? `Report ${subject.name || 'this person'}`
    : subject.kind === 'post' ? `Report a post in ${subject.title || 'this room'}` : `Report ${subject.title || 'this room'}`,
  choose: 'Choose a reason.',
  sending: 'Sending…',
  sent: 'Sent to the site owner. Thank you.',
  child: 'Sent to the site owner. If a child is in danger now, call 999. Do not save or send on what you saw.',
  failed: 'Could not send the report. Try again, or use the contact address on the About page.',
} as const;

type Parts = {dialog:HTMLDialogElement; heading:HTMLElement; form:HTMLFormElement; reasons:HTMLElement; note:HTMLTextAreaElement;
  send:HTMLButtonElement; close:HTMLButtonElement; status:HTMLElement};

export function createReporter(options:Parts & {request(body:object):Promise<unknown>}) {
  const {dialog, heading, form, reasons, note, send, close, status} = options;
  let subject:ReportSubject|undefined, opener:Element|null = null;
  reasons.replaceChildren?.(...REPORT_REASONS.map(([value, words]) => {
    const label = document.createElement('label'), input = document.createElement('input');
    input.type = 'radio';
    input.name = 'report-reason';
    input.value = value;
    const said = document.createElement('span');
    said.textContent = words;
    label.append(input, said);
    return label;
  }));
  const chosen = () => (form.querySelector?.('input[name=report-reason]:checked') as HTMLInputElement|null)?.value as ReportReason|undefined;
  const shut = () => { dialog.close?.(); (opener as HTMLElement|null)?.focus?.(); };
  close.onclick = shut;
  form.onchange = () => { if (status.textContent === reportCopy.choose) status.textContent = ''; };
  form.onsubmit = event => {
    event.preventDefault?.();
    return (async () => {
      const reason = chosen(), about = subject;
      if (!about) return;
      if (!reason) { status.textContent = reportCopy.choose; return; }
      send.disabled = true;
      status.textContent = reportCopy.sending;
      try {
        const words = note.value.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 300);
        await options.request({action:'report', kind:about.kind, reason, ...(about.roomId ? {roomId:about.roomId} : {}),
          ...(about.person ? {person:about.person} : {}), ...(about.name ? {name:about.name.slice(0, 40)} : {}),
          ...(about.post ? {post:about.post} : {}), ...(words ? {note:words} : {})});
        status.textContent = reason === 'child' ? reportCopy.child : reportCopy.sent;
        form.hidden = true;
        subject = undefined;
      } catch (error) {
        status.textContent = (error as Error).message || reportCopy.failed;
      } finally { send.disabled = false; }
    })();
  };
  return {
    /** Opens the form for a room, a post or a person. */
    open(about:ReportSubject) {
      subject = about;
      opener = typeof document === 'undefined' ? null : document.activeElement;
      heading.textContent = reportCopy.about(about);
      form.hidden = false;
      form.reset?.();
      note.value = '';
      status.textContent = '';
      if (!dialog.open) dialog.showModal?.();
      heading.focus?.();
    },
  };
}

/** A name for a post that says what kind it is and when it was shared, and nothing of what it holds. */
export function postReference(card:{dataset:DOMStringMap; querySelector(selector:string):{textContent:string|null}|null}):string {
  const kind = card.dataset.reportKind || card.dataset.entryType || card.querySelector('.card-kind')?.textContent || 'post';
  const when = card.dataset.reportTime || card.dataset.sharedAt || '';
  return `${kind}.${when}`.replace(/[^A-Za-z0-9_.:-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'post';
}

/** Puts a quiet Report button on every post in the feed, as posts arrive. */
export function reportPosts(feed:HTMLElement, report:(post:string) => void, enabled:() => boolean) {
  let hasReportButtons = false;
  const addCard = (card:HTMLElement) => {
    if (card.querySelector(':scope > .card-report')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card-report';
    button.textContent = reportCopy.button;
    button.setAttribute('aria-label', 'Report this post');
    card.append(button);
    hasReportButtons = true;
  };
  const add = () => {
    if (enabled()) for (const card of feed.querySelectorAll<HTMLElement>('.story-card')) addCard(card);
    else if (hasReportButtons) {
      for (const button of feed.querySelectorAll('.story-card > .card-report')) button.remove();
      hasReportButtons = false;
    }
  };
  feed.addEventListener('click', event => {
    const button = (event.target as HTMLElement|null)?.closest?.('.card-report');
    const card = button?.closest<HTMLElement>('.story-card');
    if (card) { event.stopPropagation(); report(postReference(card)); }
  });
  if (typeof MutationObserver !== 'undefined') new MutationObserver(records => {
    if (!enabled()) return;
    for (const record of records) for (const node of record.addedNodes) {
      if (!(node instanceof HTMLElement)) continue;
      if (node.matches('.story-card')) addCard(node);
      for (const card of node.querySelectorAll<HTMLElement>('.story-card')) addCard(card);
      const parent = node.closest<HTMLElement>('.story-card');
      if (parent) addCard(parent);
    }
  }).observe(feed, {childList:true, subtree:true});
  add();
  return {refresh:add};
}
