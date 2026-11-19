import {roomLinkPreparationMessage} from './public-room-link';
import {safeOutboundCaption} from './outbound-safe';
import {attachSocialShare} from './social-share';
import twitterText from 'twitter-text';
import type {CommentaryEntry} from './commentary-room';
import {editorShareCaption,editorShareText} from './editor-share-caption';

const freshnessMs = 30000;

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
  dialog.append(title, note, status, native, label, full, fit, copy, prepare, close);
  const social = attachSocialShare({dialog, full, status, valid: () => !!ready(), manualOpen: false, before: label});
  document.body.append(dialog);

  let selected: CommentaryEntry | undefined;
  let generation = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let draftEdited = false;
  let sharing = false;
  let linkResource: { room: string; started: number; result: Promise<string> } | undefined;
  let prepared: { entry: CommentaryEntry; room: string; started: number; text: string } | undefined;
  let returnFocus: HTMLElement | null = null;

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
  async function prepareText() {
    clearTimeout(idle);
    const run = ++generation;
    const entry = selected;
    const room = options.roomId();
    const draft = input.value.trim();
    const focusPrepare = document.activeElement === prepare;
    reset();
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
      prepared = {entry, room, started: resource.started, text};
      full.textContent = text;
      full.hidden = copy.hidden = false;
      native.hidden = typeof navigator.share !== 'function';
      native.disabled = sharing;
      prepare.hidden = true;
      if (focusPrepare) (native.hidden ? copy : native).focus({preventScroll:true});
      measure(text);
      status.textContent = 'Choose a site or copy the caption with its room link.';
      social.show();
    } catch (error) {
      if (stillPreparing()) status.textContent = roomLinkPreparationMessage(error);
    }
  }
  input.addEventListener('input', () => {
    generation++;
    draftEdited = true;
    reset();
    measure(input.value, ' before the room link');
    status.textContent = '';
    clearTimeout(idle);
    idle = setTimeout(() => void prepareText(), 700);
  });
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
  function finishClose() {
    if (dialog.open || !selected) return;
    const previous = returnFocus;
    returnFocus = null;
    generation++;
    clearTimeout(idle);
    selected = linkResource = undefined;
    reset();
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
      selected = entry;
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
