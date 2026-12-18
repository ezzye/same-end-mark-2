/**
 * About and House rules (ADR-124), Keep a room for longer (ADR-125), the link to the site owner's page, and Report this room. The pages are part of the
 * one document, so they open without a request and read the same offline.
 */
type Config = {contact?:string; ownerPage?:1; report?:1; company?:{number?:string; place?:string; office?:string}};

/** The line a UK company's site must carry, from whichever of its details the coordinator supplied. */
export function companyLine(company:Config['company']):string {
  const said = (value:unknown, limit:number) => typeof value === 'string' && value.length <= limit ? value.replace(/[\x00-\x1f\x7f]+/g, ' ').trim() : '';
  const number = said(company?.number, 8), place = said(company?.place, 20), office = said(company?.office, 200);
  if (!number && !place && !office) return '';
  const registered = place || number ? `Unsigned Media Ltd is a company registered${place ? ` in ${place}` : ''}${number ? `, number ${number}` : ''}.` : '';
  return [registered, office ? `Registered office: ${office}.` : ''].filter(Boolean).join(' ');
}
export function createSitePages(options:{
  pages:Record<string, HTMLDialogElement>;
  openOwner():void; ownerLink:HTMLElement; reportRoom:HTMLButtonElement;
  inRoom():{roomId:string; title:string}|undefined;
  report(room:{roomId:string; title:string}):void;
}) {
  const {pages} = options;
  let canReport = false;
  const show = (name:string) => {
    for (const page of Object.values(pages)) if (page.open) page.close?.();
    if (name === 'owner') return options.openOwner();
    const page = Object.hasOwn(pages, name) ? pages[name] : undefined;
    if (!page) return;
    page.showModal?.();
    (page.querySelector?.('h2') as HTMLElement|null)?.focus?.();
  };
  if (typeof document !== 'undefined') document.addEventListener?.('click', event => {
    const target = event.target as HTMLElement|null;
    // Any press may have opened People or changed rooms, so the room's own Report button is set here.
    options.reportRoom.hidden = !canReport || !options.inRoom();
    const opener = target?.closest?.('[data-open-page]');
    if (opener) { event.preventDefault(); show(opener.getAttribute('data-open-page') ?? ''); return; }
    const closer = target?.closest?.('dialog.site-page [data-close]');
    if (closer) (closer.closest('dialog') as HTMLDialogElement|null)?.close();
  });
  options.reportRoom.onclick = () => { const room = options.inRoom(); if (room && canReport) options.report(room); };
  return {
    show,
    /** Shows the contact address and the owner's link once the coordinator has said what it offers. */
    configure(config:Config) {
      canReport = config.report === 1;
      options.reportRoom.hidden = !canReport || !options.inRoom();
      const contact = typeof config.contact === 'string' && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(config.contact) ? config.contact : undefined;
      if (typeof document !== 'undefined') for (const line of document.querySelectorAll?.<HTMLElement>('.site-contact') ?? []) {
        line.hidden = !contact;
        const link = line.querySelector<HTMLAnchorElement>('.site-contact-link');
        if (link && contact) { link.href = 'mailto:' + contact; link.textContent = contact; }
      }
      // Only offer feedback after participating. No invitation, room title or browser data in the draft.
      const feedback=typeof document!=='undefined'?document.getElementById?.('room-feedback') as HTMLAnchorElement|null:null;
      if(feedback){
        feedback.hidden=!contact;
        if(contact)feedback.href='mailto:'+encodeURIComponent(contact).replace('%40','@')+'?subject=Same%20End%20feedback';
        else feedback.removeAttribute?.('href');
      }
      options.ownerLink.hidden = config.ownerPage !== 1;
      const line = companyLine(config.company);
      if (typeof document !== 'undefined') for (const place of document.querySelectorAll?.<HTMLElement>('.site-company') ?? []) {
        place.hidden = !line;
        place.textContent = line;
      }
    },
    /** Report this room shows only while in a room. */
    room() { options.reportRoom.hidden = !canReport || !options.inRoom(); },
  };
}
