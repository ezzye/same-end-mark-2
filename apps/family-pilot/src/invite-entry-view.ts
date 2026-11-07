export type InviteEntryState = 'off' | 'joining' | 'failed';

/** Own the temporary entry screen, without leaving hidden controls focusable. */
export function createInviteEntryView(panel: HTMLElement, cancel: () => void) {
  const doc = panel.ownerDocument, body = doc.body;
  const savedInert = new Map<HTMLElement, boolean>();
  let state: InviteEntryState = 'off', previousFocus: HTMLElement | null = null, pendingFocus: HTMLElement | null = null;
  const focus = (element: HTMLElement | null) => {
    if (!element?.isConnected || !element.matches('button,a[href],input,select,textarea,[tabindex]') || element.matches(':disabled') || element.closest('[inert],.hidden,[hidden]') || !element.getClientRects().length) return false;
    element.focus({preventScroll: true});
    return doc.activeElement === element;
  };
  const restoreFocus = () => {
    if (state !== 'off' || !pendingFocus) return;
    if (focus(pendingFocus) || focus(previousFocus) || focus(doc.getElementById('join'))) pendingFocus = null;
  };
  panel.querySelector('#tune-in-cancel')?.addEventListener('click', cancel);
  panel.addEventListener('keydown', event => {
    if (state === 'joining' && event.key === 'Escape') { event.preventDefault(); cancel(); }
  });
  return {
    get state() { return state; },
    restoreFocus,
    set(next: InviteEntryState, joinedFocus?: HTMLElement) {
      const changed = next !== state;
      if (next === 'joining' && state !== 'joining') { previousFocus = doc.activeElement as HTMLElement | null; pendingFocus = null; }
      state = next;
      panel.classList.toggle('hidden', next === 'off');
      panel.dataset.state = next === 'failed' ? 'failed' : 'joining';
      body.classList.toggle('tuning-in', next === 'joining');
      body.classList.toggle('invite-failed', next === 'failed');
      if (next === 'joining') {
        panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
        for (const node of body.children) if (node instanceof HTMLElement && node !== panel) {
          if (!savedInert.has(node)) savedInert.set(node, node.inert);
          node.inert = true;
        }
      } else {
        panel.removeAttribute('role'); panel.removeAttribute('aria-modal');
        for (const [node, inert] of savedInert) node.inert = inert;
        savedInert.clear();
      }
      if (changed && next !== 'off') focus(panel.querySelector<HTMLElement>('#tune-in-title'));
      else if (changed) { pendingFocus = joinedFocus ?? previousFocus ?? doc.getElementById('join'); restoreFocus(); }
    },
  };
}
