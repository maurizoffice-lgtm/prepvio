/** "Zur Startseite", the logo and "Angebote ansehen" lead to the landing page, also in a tab that was training. */
export function leaveAppOnHomeLinks() {
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a || new URL(a.href, location.href).origin !== location.origin || new URL(a.href, location.href).pathname !== '/') return;
    try { sessionStorage.removeItem('prepvio.inApp'); } catch { /* storage blocked */ }
  });
}
