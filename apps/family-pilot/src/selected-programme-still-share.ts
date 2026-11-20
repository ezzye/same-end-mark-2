import {safeOutboundCaption} from './outbound-safe';
import {parseDirectRoomLink, roomLinkPreparationMessage} from './public-room-link';
import type {ProgrammeStillCard} from './programme-still-contract';
import type {ProgrammePicture} from './programme-still-viewer';
import {matchesProgrammeStill} from './shared-post-reference';
import {startShareDownload} from './social-share';

type Options = {
  current: (card: ProgrammeStillCard) => boolean;
  permission: (card: ProgrammeStillCard, signal: AbortSignal) => Promise<boolean>;
  canExport: (card: ProgrammeStillCard) => boolean;
  picture: (id: string) => ProgrammePicture | undefined;
  link: (card: ProgrammeStillCard, signal: AbortSignal) => Promise<string>;
  binding: () => string;
};

const SHARE_FRESH_MS = 30_000;

/** Handoff requires a current grant for the complete signed caption, private
 * post link and verified JPEG. Saving and copying are explicit too. */
export function createSelectedProgrammeStillShare(options: Options) {
  const dialog = document.createElement('dialog');
  dialog.className = 'selected-share';
  const title = document.createElement('h2');
  title.id = 'selected-programme-still-share-title';
  title.textContent = 'Share programme photo';
  title.tabIndex = -1;
  title.autofocus = true;
  dialog.setAttribute('aria-labelledby', title.id);
  const note = document.createElement('p');
  note.textContent = 'Anyone with this private link can join the room while the link is valid.';
  const caption = document.createElement('p');
  caption.dataset.shareCaption = '';
  caption.style.whiteSpace = 'pre-wrap';
  caption.style.userSelect = 'text';
  caption.setAttribute('aria-label', 'Full caption and private room link');
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  function button(label: string) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    return element;
  }
  const prepare = button('Prepare share'), native = button('Share photo and caption');
  const save = button('Save JPEG'), copy = button('Copy caption and link'), close = button('Close');
  dialog.append(title, note, caption, status, prepare, native, save, copy, close);
  document.body.append(dialog);

  let selected: {card: ProgrammeStillCard; picture: ProgrammePicture; binding: string} | undefined;
  let prepared: {data: ShareData; file: File; text: string; expiresAtMs: number} | undefined;
  let pending: {controller: AbortController; linking: boolean} | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let returnFocus: HTMLElement | undefined;
  let sharing = false;

  function allowed(card: ProgrammeStillCard) {
    const picture = options.picture(card.stillId);
    return card.expiresAtMs > Date.now() && options.current(card) && picture?.card === card &&
      picture.blob.type === 'image/jpeg' && picture.blob.size === card.imageDescriptor.lengthBytes;
  }
  const selectionCurrent = () => !!selected && dialog.open && options.binding() === selected.binding &&
    allowed(selected.card) && options.picture(selected.card.stillId) === selected.picture;
  const payloadCurrent = () => !!prepared && selectionCurrent() && options.canExport(selected!.card) && prepared.expiresAtMs > Date.now();

  function clearPayload() {
    pending?.controller.abort();
    pending = undefined;
    clearTimeout(expiry);
    expiry = undefined;
    prepared = undefined;
    caption.textContent = '';
    caption.hidden = native.hidden = save.hidden = copy.hidden = true;
  }

  function authorityChanged() {
    if (!selected) return;
    if (selectionCurrent()) {
      if ((prepared || pending?.linking) && !options.canExport(selected.card)) invalidatePayload();
      return;
    }
    clearPayload();
    selected = undefined;
    prepare.hidden = true;
    status.textContent = 'This share is no longer available. Close this dialog and reopen the photo to try again.';
  }

  function supports(data: ShareData) {
    try { return typeof navigator.share === 'function' && navigator.canShare?.(data) === true; }
    catch { return false; }
  }

  function invalidatePayload() {
    clearPayload();
    if (!selectionCurrent()) { authorityChanged(); return; }
    prepare.hidden = false;
    status.textContent = options.canExport(selected!.card) ? 'Prepare a fresh room link to share this photo.' :
      'Permission to share this photo has expired or been withdrawn. Prepare the share to request permission again.';
    prepare.focus({preventScroll:true});
  }

  async function prepareShare() {
    clearPayload();
    const selection = selected;
    if (!selection || !selectionCurrent()) { authorityChanged(); return; }
    const {card, picture} = selection;
    if (!safeOutboundCaption(card.caption)) {
      status.textContent = 'The signed caption contains private link or credential details and cannot be shared.';
      prepare.hidden = true;
      return;
    }
    const controller = new AbortController(), attempt = {controller, linking:false};
    pending = attempt;
    const current = () => pending === attempt && selected === selection && selectionCurrent();
    prepare.hidden = true;
    status.textContent = 'Checking permission to share this photo…';
    try {
      const granted = await options.permission(card, controller.signal);
      if (!current()) return;
      if (!granted || !options.canExport(card)) {
        prepare.hidden = false;
        status.textContent = 'Sharing permission is unavailable. Ask the room sharer to allow outside sharing, then try again.';
        return;
      }
      attempt.linking = true;
      status.textContent = 'Preparing the private room link…';
      const link = new URL(await options.link(card, controller.signal));
      if (!current()) return;
      if (!options.canExport(card)) { invalidatePayload(); return; }
      const route = parseDirectRoomLink(link.hash);
      if (link.origin !== location.origin || link.pathname !== '/' || link.search || link.username || link.password ||
          route?.roomId !== card.roomId || !route.post || !matchesProgrammeStill(route.post, card)) throw Error('Wrong room link');
      const text = `${card.caption}\n\nJoin our private watchalong: ${link.href}`;
      const file = new File([picture.blob], `same-end-photo-${card.stillId.slice(0, 8)}.jpg`, {type:'image/jpeg'});
      const data: ShareData = {files:[file], text};
      const expiresAtMs = Math.min(card.expiresAtMs, Date.now() + SHARE_FRESH_MS);
      prepared = {data, file, text, expiresAtMs};
      caption.textContent = text;
      caption.hidden = save.hidden = copy.hidden = false;
      native.hidden = !supports(data);
      native.disabled = sharing;
      status.textContent = native.hidden ? 'Save the JPEG, copy the caption and link, then add both in your chosen app.' : '';
      expiry = setTimeout(invalidatePayload, Math.max(0, expiresAtMs - Date.now()));
    } catch (error) {
      if (current()) {
        prepare.hidden = false;
        status.textContent = attempt.linking ? roomLinkPreparationMessage(error) : 'Could not check sharing permission. Try again.';
      }
    } finally {
      if (pending === attempt) pending = undefined;
    }
  }

  function handoff() {
    if (payloadCurrent()) return prepared;
    invalidatePayload();
    return undefined;
  }
  native.onclick = () => {
    if (sharing) return;
    const payload = handoff();
    if (!payload) return;
    if (!supports(payload.data)) {
      native.hidden = true;
      status.textContent = 'Save the JPEG, copy the caption and link, then add both in your chosen app.';
      return;
    }
    const current = () => prepared === payload && payloadCurrent();
    sharing = native.disabled = true;
    void (async () => {
      try { await navigator.share(payload.data); if (current()) status.textContent = 'Photo and caption handed to the share chooser.'; }
      catch (error) {
        if (current() && (!(error instanceof Error) || error.name !== 'AbortError'))
          status.textContent = 'Could not share both items. Save the JPEG and copy the caption and link.';
      } finally { sharing = native.disabled = false; }
    })();
  };
  save.onclick = () => {
    const payload = handoff();
    if (payload) status.textContent = startShareDownload(payload.file) ? 'JPEG download started.' : 'Could not save the JPEG. Try again.';
  };
  copy.onclick = async () => {
    const payload = handoff();
    if (!payload) return;
    const current = () => prepared === payload && payloadCurrent();
    try {
      await navigator.clipboard.writeText(payload.text);
      if (current()) status.textContent = 'Caption and private room link copied.';
    } catch {
      if (current()) status.textContent = 'Select and copy the full caption and link in this dialog.';
    }
  };
  prepare.onclick = () => void prepareShare();
  function reset() {
    clearPayload();
    selected = undefined;
    if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
    returnFocus = undefined;
  }
  function closeShare() {
    if (dialog.open) dialog.close();
    reset();
  }
  close.onclick = closeShare;
  dialog.addEventListener('close', () => { if (!dialog.open) reset(); });
  clearPayload();

  return {allowed, authorityChanged, close:closeShare, open(card: ProgrammeStillCard) {
    const picture = options.picture(card.stillId);
    if (!picture || !allowed(card) || dialog.open) return;
    selected = {card, picture, binding:options.binding()};
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    dialog.showModal();
    void prepareShare();
  }};
}
