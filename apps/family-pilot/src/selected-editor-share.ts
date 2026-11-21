import {roomLinkPreparationMessage} from './public-room-link';
import {safeOutboundCaption} from './outbound-safe';
import {backgroundSource,pictureUrl,WIKIMEDIA_PICTURE_CSP} from '../background-card.mjs';
import {attachSocialShare,startShareDownload} from './social-share';
import {selectedShareReturn} from './selected-share-return';
import twitterText from 'twitter-text';
import type {CommentaryEntry} from './commentary-room';
import {editorShareCaption,editorShareText} from './editor-share-caption';

const freshnessMs = 30000;

const maxPictureBytes = 2 * 1024 * 1024;
const pictureExtensions = new Map([
  ['image/jpeg','jpg'], ['image/png','png'], ['image/gif','gif'], ['image/webp','webp'],
]);

const picturePaths = WIKIMEDIA_PICTURE_CSP.split(' ');
type BackgroundSource = NonNullable<ReturnType<typeof backgroundSource>>;

async function readSharePicture(source: BackgroundSource, signal: AbortSignal): Promise<File> {
  const url = source.picture;
  if (!url || pictureUrl(source.pictureReference) !== url || !picturePaths.some(prefix => url.startsWith(prefix))) {
    throw new Error('Picture unavailable');
  }
  const parsed = new URL(url);
  if (parsed.href !== url || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error('Picture unavailable');
  }
  const response = await fetch(url, {mode:'cors', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', signal});
  const type = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const extension = pictureExtensions.get(type);
  if (!response.ok || !response.body || !extension || Number(response.headers.get('Content-Length')) > maxPictureBytes) {
    await response.body?.cancel().catch(() => {});
    throw new Error('Picture unavailable');
  }
  const reader = response.body.getReader();
  const parts: ArrayBuffer[] = [];
  let length = 0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxPictureBytes) throw new Error('Picture too large');
      parts.push(value.slice().buffer);
    }
    if (!length) throw new Error('Empty picture');
    return new File(parts, `wikipedia-picture.${extension}`, {type});
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** Share a standing Editor post under the authority of its source sharer. */
export function createSelectedEditorShare(options: {
  current: (entry: CommentaryEntry) => boolean;
  link: (roomId: string, entry: CommentaryEntry) => Promise<string>;
  roomId: () => string;
}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'selected-share';
  const title = document.createElement('h2');
  title.textContent = 'Share this post';
  title.id = 'selected-editor-share-title';
  title.tabIndex = -1;
  dialog.setAttribute('aria-labelledby', title.id);
  const note = document.createElement('p');
  note.textContent = 'The link lets anyone who has it join the room at this post. You can edit the caption before sharing.';
  const label = document.createElement('label');
  const input = document.createElement('textarea');
  input.rows = 7;
  label.textContent = 'Caption';
  label.append(input);
  const pictureTools = document.createElement('div');
  pictureTools.className = 'editor-share-picture';
  pictureTools.hidden = true;
  const pictureCredit = document.createElement('a');
  pictureCredit.textContent = 'Picture credit and licence';
  pictureCredit.target = '_blank';
  pictureCredit.rel = 'noopener noreferrer';
  const loadPicture = document.createElement('button');
  const savePicture = document.createElement('button');
  const copyPictureCaption = document.createElement('button');
  const sharePicture = document.createElement('button');
  for (const button of [loadPicture,savePicture,copyPictureCaption,sharePicture]) button.type = 'button';
  loadPicture.textContent = 'Prepare picture';
  savePicture.textContent = 'Save picture';
  copyPictureCaption.textContent = 'Copy caption with picture credit';
  sharePicture.textContent = 'Share with picture';
  pictureTools.append(pictureCredit,loadPicture,savePicture,copyPictureCaption,sharePicture);
  const fit = document.createElement('p');
  const status = document.createElement('p');
  status.setAttribute('role','status');
  const full = document.createElement('p');
  full.dataset.shareCaption = '';
  full.style.whiteSpace = 'pre-wrap';
  full.hidden = true;
  full.setAttribute('aria-label', 'Full prepared caption');
  const copy = document.createElement('button');
  const prepare = document.createElement('button');
  const native = document.createElement('button');
  const close = document.createElement('button');
  for (const button of [copy,prepare,native,close]) button.type = 'button';
  copy.textContent = 'Copy caption';
  prepare.textContent = 'Prepare share text';
  native.textContent = 'Share text';
  close.textContent = 'Close';
  copy.hidden = native.hidden = true;
  dialog.append(title, note, status, native, label, full, fit, copy, prepare, pictureTools, close);
  const social = attachSocialShare({
    dialog, full, status, valid: () => !!ready(), manualOpen: false, before: label,
    onHandoff: () => {
      const p = prepared;
      if (p) shareReturn.track({entry: p.entry, room: p.room}, p.started + freshnessMs);
    },
  });
  document.body.append(dialog);

  let selected: CommentaryEntry | undefined;
  let generation = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let draftEdited = false;
  let sharing = false;
  let linkResource: { room: string; started: number; result: Promise<string> } | undefined;
  let prepared: { entry: CommentaryEntry; room: string; started: number; text: string; link: string } | undefined;
  let returnFocus: HTMLElement | null = null;
  let pictureLoad: AbortController | undefined;
  let pictureFile: File | undefined;
  const shareReturn = selectedShareReturn(({entry, room}: {entry: CommentaryEntry; room: string}) => {
    if (!dialog.open || selected !== entry || document.activeElement === input) return;
    if (!options.current(entry) || options.roomId() !== room) {
      reset();
      status.textContent = 'Prepare the share again.';
      return;
    }
    void prepareText(true);
  });

  const captionWithPicture = (p: NonNullable<typeof prepared>) => editorShareText(
    draftEdited ? input.value : editorShareCaption(p.entry,p.link,true), p.entry, p.link, true,
  );
  const pictureSource = () => selected?.kind === 'explainer' && !selected.edited ? backgroundSource(selected.text) : undefined;
  function syncPictureTools() {
    const source = pictureSource();
    pictureTools.hidden = !source?.pictureCredit;
    if (source?.pictureCredit) pictureCredit.href = source.pictureCredit;
    else pictureCredit.removeAttribute('href');
    loadPicture.hidden = !source?.picture || !prepared || !!pictureFile;
    savePicture.hidden = copyPictureCaption.hidden = !prepared || !pictureFile;
    sharePicture.hidden = !prepared || !pictureFile || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function' ||
      !navigator.canShare({files:[pictureFile]});
  }

  function measure(text: string, suffix = '') {
    const result = twitterText.parseTweet(text);
    fit.textContent = `X: ${result.weightedLength}/280 weighted characters${suffix}${result.valid ? '' : ' — edit to fit'}`;
  }
  function reset() {
    prepared = undefined;
    full.textContent = '';
    full.hidden = copy.hidden = native.hidden = true;
    prepare.hidden = false;
    social.clear(dialog.open ? prepare : undefined);
    syncPictureTools();
  }
  function ready() {
    const p = prepared;
    if (!dialog.open || !p || selected !== p.entry || !options.current(p.entry) ||
        options.roomId() !== p.room || Date.now() - p.started > freshnessMs) {
      reset();
      status.textContent = 'Prepare the share again.';
      return;
    }
    return p;
  }
  function linkFor(room: string, entry: CommentaryEntry) {
    if (linkResource?.room === room && Date.now() - linkResource.started <= freshnessMs) return linkResource;
    const next = {room, started: Date.now(), result: options.link(room, entry)};
    linkResource = next;
    void next.result.catch(() => { if (linkResource === next) linkResource = undefined; });
    return next;
  }
  async function prepareText(resuming = false) {
    clearTimeout(idle);
    shareReturn.clear();
    const run = ++generation;
    const entry = selected;
    const room = options.roomId();
    const draft = input.value.trim();
    const active = document.activeElement;
    const focusRound = resuming && (active === prepare || !!active?.closest?.('.social-share'));
    reset();
    const focusPrepare = document.activeElement === prepare;
    if (!dialog.open || !entry || !options.current(entry) || !draft) {
      status.textContent = 'Enter a caption for the current post.';
      return;
    }
    if (!safeOutboundCaption(draft)) {
      status.textContent = 'Remove private links, invitation details or credentials before sharing.';
      return;
    }
    status.textContent = 'Preparing the caption and room link…';
    const stillPreparing = () => run === generation && dialog.open && selected === entry &&
      options.current(entry) && options.roomId() === room && input.value.trim() === draft;
    try {
      const resource = linkFor(room, entry);
      const link = await resource.result;
      if (!stillPreparing()) return;
      if (Date.now() - resource.started > freshnessMs) {
        status.textContent = 'The room link took too long to prepare. Try again.';
        return;
      }
      const body = draftEdited ? draft : editorShareCaption(entry, link);
      if (!safeOutboundCaption(body)) {
        status.textContent = 'Remove private links, invitation details or credentials before sharing.';
        return;
      }
      input.value = body;
      const text = editorShareText(body, entry, link);
      prepared = {entry, room, started: resource.started, text, link};
      full.textContent = text;
      full.hidden = copy.hidden = false;
      native.hidden = typeof navigator.share !== 'function';
      native.disabled = sharing;
      const focusNext = focusRound && document.activeElement === prepare;
      prepare.hidden = true;
      if (focusPrepare && !focusNext && document.activeElement === prepare) (native.hidden ? copy : native).focus({preventScroll:true});
      measure(text);
      status.textContent = 'Choose a site or copy the caption with its room link.';
      social.show(focusNext);
      syncPictureTools();
    } catch (error) {
      if (stillPreparing()) status.textContent = roomLinkPreparationMessage(error);
    }
  }
  input.addEventListener('input', () => {
    shareReturn.clear();
    generation++;
    draftEdited = true;
    reset();
    measure(input.value, ' before the room link');
    status.textContent = '';
    clearTimeout(idle);
    idle = setTimeout(() => void prepareText(), 700);
  });
  input.addEventListener('compositionstart', shareReturn.clear);
  prepare.onclick = () => {
    linkResource = undefined;
    void prepareText();
  };
  copy.onclick = async () => {
    const p = ready();
    if (!p) return;
    let message: string;
    try {
      await navigator.clipboard.writeText(p.text);
      message = 'Caption copied.';
    } catch {
      message = 'Could not copy. Select and copy the full prepared caption.';
    }
    if (prepared === p && options.current(p.entry)) status.textContent = message;
  };
  native.onclick = async () => {
    const p = ready();
    if (!p || sharing) return;
    sharing = native.disabled = true;
    let message: string;
    try {
      await navigator.share({text: p.text});
      message = 'Handed to share app.';
    } catch (error) {
      message = (error as Error | null)?.name === 'AbortError'
        ? 'Share cancelled. Your draft is kept.'
        : 'Could not open the share app. Use Copy caption or choose a site.';
    } finally {
      sharing = native.disabled = false;
    }
    if (prepared === p && options.current(p.entry)) status.textContent = message;
  };
  loadPicture.onclick = async () => {
    const current = ready(), source = pictureSource();
    if (!current || !source?.picture || pictureLoad) return;
    const controller = pictureLoad = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    loadPicture.disabled = true;
    status.textContent = 'Loading the picture from Wikimedia…';
    try {
      const file = await readSharePicture(source, controller.signal);
      if (pictureLoad !== controller || !dialog.open || selected !== current.entry || !options.current(current.entry)) return;
      pictureFile = file;
      status.textContent = 'The picture is ready. Save it and copy the credited caption to attach it yourself.';
      syncPictureTools();
      savePicture.focus({preventScroll:true});
    } catch {
      if (pictureLoad === controller) status.textContent = 'The picture could not load. You can still share the caption or open the picture’s credit page.';
    } finally {
      clearTimeout(timer);
      if (pictureLoad === controller) {pictureLoad = undefined;loadPicture.disabled = false}
    }
  };
  savePicture.onclick = () => {
    if (!ready() || !pictureFile) return;
    status.textContent = startShareDownload(pictureFile) ? 'Picture download started.' : 'Could not start the picture download.';
  };
  copyPictureCaption.onclick = async () => {
    const p = ready();
    if (!p || !pictureFile) return;
    const text = captionWithPicture(p);
    try {
      await navigator.clipboard.writeText(text);
      if (prepared === p) status.textContent = 'Caption copied with picture credit.';
    } catch {
      if (prepared === p) {
        full.textContent = text;
        status.textContent = 'Select and copy the full caption with picture credit.';
      }
    }
  };
  sharePicture.onclick = async () => {
    const p = ready(), file = pictureFile;
    if (!p || !file || sharePicture.hidden || sharePicture.disabled) return;
    sharePicture.disabled = true;
    try {
      await navigator.share({files:[file], text: captionWithPicture(p)});
      if (prepared === p) status.textContent = 'Handed the picture and caption to the share app.';
    } catch (error) {
      if (prepared === p) status.textContent = (error as Error | null)?.name === 'AbortError'
        ? 'Share cancelled.' : 'Could not open the share app. Save the picture and copy the credited caption.';
    } finally {
      sharePicture.disabled = false;
    }
  };
  function clearPicture() {
    pictureLoad?.abort();
    pictureLoad = undefined;
    pictureFile = undefined;
    loadPicture.disabled = false;
    syncPictureTools();
  }
  function finishClose() {
    if (dialog.open || !selected) return;
    const previous = returnFocus;
    returnFocus = null;
    generation++;
    clearTimeout(idle);
    shareReturn.clear();
    selected = linkResource = undefined;
    clearPicture();
    reset();
    social.reset();
    if (previous?.isConnected && document.activeElement !== previous) previous.focus();
  }
  function closeDialog() {
    if (!dialog.open) return;
    dialog.close();
    finishClose();
  }
  close.onclick = closeDialog;
  dialog.addEventListener('close', finishClose);

  return {
    open(entry: CommentaryEntry) {
      if (!options.current(entry)) return;
      generation++;
      social.reset();
      selected = entry;
      clearPicture();
      linkResource = undefined;
      draftEdited = false;
      input.value = editorShareCaption(entry);
      measure(input.value, ' before the room link');
      if (!dialog.open) {
        returnFocus = document.activeElement as HTMLElement | null;
        dialog.showModal();
      }
      title.focus();
      void prepareText();
    },
    close: closeDialog,
  };
}
