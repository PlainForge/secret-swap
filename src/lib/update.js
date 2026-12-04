// Home-screen apps on iOS can keep running an old version for days, because reopening the app
// usually resumes it instead of reloading. When the app comes back to the foreground on the
// home screen (where there's nothing in progress to lose), check whether a newer build is live
// and reload into it.
const current = document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src');

async function check() {
  if (!current || document.visibilityState !== 'visible' || location.pathname !== '/') return;
  try {
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    const live = html.match(/\/assets\/index-[\w-]+\.js/)?.[0];
    if (live && live !== current) location.reload();
  } catch { /* offline: keep running */ }
}

export function installUpdateCheck() {
  document.addEventListener('visibilitychange', check);
  window.addEventListener('pageshow', (e) => e.persisted && check());
}
