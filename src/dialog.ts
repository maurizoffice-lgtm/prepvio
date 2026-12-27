// Keyboard behaviour shared by the dialogs: Tab stays inside, and closing returns focus to where it was.
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled])';
const returnTo = new WeakMap<HTMLElement, HTMLElement>();

/** Call when a dialog becomes visible, before moving focus into it. */
export function dialogOpened(dlg: HTMLElement) {
  const from = document.activeElement;
  if (from instanceof HTMLElement && from !== document.body && !dlg.contains(from)) returnTo.set(dlg, from);
}

/** Call after a dialog was hidden. */
export function dialogClosed(dlg: HTMLElement) {
  const to = returnTo.get(dlg);
  returnTo.delete(dlg);
  if (to?.isConnected) to.focus();
}

/** Keeps Tab and Shift+Tab inside the dialog. Call once per dialog element. */
export function trapFocus(dlg: HTMLElement) {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || dlg.hidden) return;
    const all = [...dlg.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1], cur = document.activeElement;
    if (!dlg.contains(cur) || (e.shiftKey && cur === first) || (!e.shiftKey && cur === last)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  });
}
