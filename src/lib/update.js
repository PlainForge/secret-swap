// Keeping the app fresh.
//
// iOS home-screen apps don't reload when you open them again: iOS resumes the old page, which can
// be hours or days old (stale data, old version). So in the home-screen app, coming back after
// being away for a bit reloads the page, just like opening a website fresh. Quick trips away (e.g.
// to paste a link into Messages) don't, so nothing you were doing is lost.
//
// In a normal browser tab, the app only reloads when a newer version has been published, and only
// on the home page, where there's nothing in progress to lose.
const current = document.querySelector('script[type="module"][src*="/assets/index-"]')?.getAttribute('src');
const standalone = navigator.standalone === true
  || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
const AWAY_MS = 30 * 1000;
let hiddenAt = 0;

// Someone halfway through typing something: don't throw it away.
function typing() {
  const el = document.activeElement;
  return Boolean(el && /^(INPUT|TEXTAREA)$/.test(el.tagName) && el.value);
}

function refresh() {
  if (!typing()) location.reload();
}

async function checkVersion() {
  if (!current || document.visibilityState !== 'visible' || location.pathname !== '/') return;
  try {
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    const live = html.match(/\/assets\/index-[\w-]+\.js/)?.[0];
    if (live && live !== current) location.reload();
  } catch { /* offline: keep running */ }
}

function onVisibility() {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  const away = hiddenAt ? Date.now() - hiddenAt : 0;
  hiddenAt = 0;
  if (standalone && away >= AWAY_MS && navigator.onLine !== false) refresh();
  else checkVersion();
}

export function installUpdateCheck() {
  document.addEventListener('visibilitychange', onVisibility);
  // Restored from the back/forward cache (iOS does this when reopening): always start fresh.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    if (standalone && navigator.onLine !== false) refresh();
    else checkVersion();
  });
}
