import {readableViewport} from './readable-viewport';

type HomeOptions = {
  dialog: HTMLDialogElement;
  directory: HTMLElement;
  timeline: HTMLElement;
  button: HTMLButtonElement;
  returnButton: HTMLButtonElement;
  status: HTMLElement;
  canOpen(): boolean;
  onBrowse(): void;
  onClose?(): void;
  onReturn(): void;
  cancelEntry(): void;
  committing(): boolean;
};

function readingPlace(timeline: HTMLElement) {
  const bounds = readableViewport(timeline);
  const rows = Array.from(timeline.children) as HTMLElement[];
  const row = rows.find(element => {
    const rect = element.getBoundingClientRect();
    return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom;
  });
  const scrollY = window.scrollY, scrollTop = timeline.scrollTop;
  const offset = row ? row.getBoundingClientRect().top - bounds.top : 0;
  return () => {
    if (!row?.isConnected) {
      window.scrollTo(0, scrollY);
      timeline.scrollTop = scrollTop;
      return;
    }
    const delta = row.getBoundingClientRect().top - readableViewport(timeline).top - offset;
    if (Math.abs(delta) < 2) return;
    if (['auto', 'scroll'].includes(getComputedStyle(timeline).overflowY) && timeline.scrollHeight > timeline.clientHeight)
      timeline.scrollTop += delta;
    else window.scrollBy(0, delta);
  };
}

/** A dialog keeps the joined room, its player and its draft mounted while Home is in front. */
export function createRoomHome(options: HomeOptions) {
  const {dialog, directory, timeline, button, returnButton, status} = options;
  const slot = directory.parentNode!;
  const next = directory.nextSibling;
  let restorePlace: (() => void) | undefined;
  let visit = 0;
  let editor: HTMLInputElement | HTMLTextAreaElement | undefined;
  let selection: [number, number] | undefined;
  button.addEventListener('pointerdown', () => {
    const focused = document.activeElement;
    editor = (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) &&
      focused.closest('#room-feed') && (focused.type === 'text' || focused.type === 'textarea')
      ? focused : undefined;
    selection = editor ? [editor.selectionStart ?? 0, editor.selectionEnd ?? 0] : undefined;
  });
  const clear = (restore: boolean) => {
    if (!dialog.open) return;
    const revision = ++visit;
    const restoreReading = restorePlace;
    restorePlace = undefined;
    dialog.close();
    slot.insertBefore(directory, next);
    document.documentElement.classList.remove('room-browsing-home');
    status.textContent = '';
    options.onClose?.();
    const field = editor;
    const range = selection;
    editor = undefined;
    selection = undefined;
    if (!restore) return;
    const focus = field?.isConnected ? field : button;
    focus.focus({preventScroll:true});
    if (focus === field && range) field.setSelectionRange(...range);
    restoreReading?.();
    requestAnimationFrame(() => { if (revision === visit) restoreReading?.(); });
    options.onReturn();
  };
  const resume = () => {
    if (!dialog.open || options.committing()) return;
    options.cancelEntry();
    clear(true);
  };
  button.onclick = () => {
    if (dialog.open || !options.canOpen()) return;
    ++visit;
    restorePlace = readingPlace(timeline);
    dialog.append(directory);
    document.documentElement.classList.add('room-browsing-home');
    dialog.showModal();
    returnButton.focus({preventScroll:true});
    options.onBrowse();
  };
  returnButton.onclick = resume;
  dialog.addEventListener('cancel', event => { event.preventDefault(); resume(); });
  return {
    get open() { return dialog.open; },
    resume,
    finish() { clear(false); },
  };
}

export function roomTimeLeft(expiry: number, now = Date.now()) {
  if (!Number.isFinite(expiry)) return '';
  const minutes = Math.ceil((expiry - now) / 60000);
  if (minutes <= 0) return 'Scheduled end reached';
  if (minutes < 60) return minutes + ' min left';
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return hours + ' hr' + (rest ? ' ' + rest + ' min' : '') + ' left';
}
