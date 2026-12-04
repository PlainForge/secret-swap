// Tiny Web Audio synth: no audio files to download, near-zero latency.
let ctx = null;
let muted = localStorage.getItem('ss-muted') === '1';

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, { at = 0, dur = 0.12, type = 'sine', vol = 0.12, slide = 0 } = {}) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const bell = (f, at, vol = 0.08) => {
  tone(f, { at, dur: 0.5, type: 'sine', vol });
  tone(f * 2.76, { at, dur: 0.25, type: 'sine', vol: vol * 0.3 });
};

const SOUNDS = {
  tap: () => tone(660, { dur: 0.07, type: 'triangle', vol: 0.08, slide: 1.25 }),
  back: () => tone(520, { dur: 0.08, type: 'triangle', vol: 0.07, slide: 0.75 }),
  success: () => [523, 659, 784].forEach((f, i) => tone(f, { at: i * 0.08, dur: 0.18, type: 'triangle', vol: 0.09 })),
  error: () => { tone(220, { dur: 0.15, type: 'square', vol: 0.05 }); tone(180, { at: 0.12, dur: 0.2, type: 'square', vol: 0.05 }); },
  whoosh: () => tone(300, { dur: 0.3, type: 'sawtooth', vol: 0.025, slide: 3 }),
  // "Jingle" for reveals and the intro
  jingle: () => [659, 659, 659, 0, 659, 659, 659, 0, 659, 784, 523, 587, 659]
    .forEach((f, i) => f && bell(f, i * 0.11)),
  reveal: () => [523, 659, 784, 1047].forEach((f, i) => bell(f, i * 0.09, 0.1)),
};

export function play(name) {
  if (muted) return;
  try { SOUNDS[name]?.(); } catch { /* audio is best-effort */ }
}
export const isMuted = () => muted;
export function setMuted(v) {
  muted = v;
  localStorage.setItem('ss-muted', v ? '1' : '0');
}

// Every <button> gets a tap sound unless it opts out with data-sound="none" or names its own.
export function installButtonSounds() {
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest?.('button, [role="button"]');
    if (!b || b.disabled) return;
    const s = b.dataset.sound;
    if (s !== 'none') play(s || 'tap');
  }, { passive: true });
}
