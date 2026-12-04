// Keeps the full-screen app matched to the part of the screen that is actually visible.
//
// On iOS (especially as a home-screen app) the on-screen keyboard shrinks the *visual* viewport and
// scrolls the page to reveal the focused input. Because the app is a fixed, non-scrolling screen,
// that scroll just pushes the top of the UI off-screen, and iOS often leaves it there after the
// keyboard closes. Here we size the app to the visible area and undo that page scroll.
export function installViewportFix() {
  const vv = window.visualViewport;
  const root = document.documentElement;
  let frame = 0;

  const update = () => {
    frame = 0;
    const height = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    root.style.setProperty('--app-h', `${Math.round(height)}px`);
    root.style.setProperty('--app-top', `${Math.round(top)}px`);
    const keyboard = vv ? vv.height < window.innerHeight * 0.8 : false;
    root.classList.toggle('kb-open', keyboard);

    // Keep the field being typed in visible inside the (now smaller) screen.
    const el = document.activeElement;
    if (keyboard && el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
      el.scrollIntoView({ block: 'nearest' });
    }
    // Undo iOS scrolling the page itself; the app scrolls inside its own screens instead.
    if (window.scrollY || window.scrollX) window.scrollTo(0, 0);
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };

  update();
  vv?.addEventListener('resize', schedule);
  vv?.addEventListener('scroll', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('orientationchange', () => setTimeout(update, 300));
  // When the keyboard closes, iOS animates for a moment; re-check after it settles.
  document.addEventListener('focusout', () => { schedule(); setTimeout(update, 350); });
  document.addEventListener('focusin', () => setTimeout(update, 350));
}
