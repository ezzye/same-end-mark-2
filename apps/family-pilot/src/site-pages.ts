/**
 * About and House rules (ADR-124), the link to the site owner's page, and Report this room. The pages are part of the
 * one document, so they open without a request and read the same offline.
 */
type Config = {contact?:string; ownerPage?:1};
export function createSitePages(options:{
  pages:Record<'about'|'rules', HTMLDialogElement>;
  openOwner():void; ownerLink:HTMLElement; reportRoom:HTMLButtonElement;
  inRoom():{roomId:string; title:string}|undefined;
  report(room:{roomId:string; title:string}):void;
}) {
  const {pages} = options;
  const show = (name:string) => {
    for (const page of Object.values(pages)) if (page.open) page.close?.();
    if (name === 'owner') return options.openOwner();
    const page = pages[name as 'about'|'rules'];
    if (!page) return;
    page.showModal?.();
    (page.querySelector?.('h2') as HTMLElement|null)?.focus?.();
  };
  if (typeof document !== 'undefined') document.addEventListener?.('click', event => {
    const target = event.target as HTMLElement|null;
    // Any press may have opened People or changed rooms, so the room's own Report button is set here.
    options.reportRoom.hidden = !options.inRoom();
    const opener = target?.closest?.('[data-open-page]');
    if (opener) { event.preventDefault(); show(opener.getAttribute('data-open-page') ?? ''); return; }
    const closer = target?.closest?.('dialog.site-page [data-close]');
    if (closer) (closer.closest('dialog') as HTMLDialogElement|null)?.close();
  });
  options.reportRoom.onclick = () => { const room = options.inRoom(); if (room) options.report(room); };
  return {
    show,
    /** Shows the contact address and the owner's link once the coordinator has said what it offers. */
    configure(config:Config) {
      const contact = typeof config.contact === 'string' && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(config.contact) ? config.contact : undefined;
      if (typeof document !== 'undefined') for (const line of document.querySelectorAll?.<HTMLElement>('.site-contact') ?? []) {
        line.hidden = !contact;
        const link = line.querySelector<HTMLAnchorElement>('.site-contact-link');
        if (link && contact) { link.href = 'mailto:' + contact; link.textContent = contact; }
      }
      options.ownerLink.hidden = config.ownerPage !== 1;
    },
    /** Report this room shows only while in a room. */
    room() { options.reportRoom.hidden = !options.inRoom(); },
  };
}
