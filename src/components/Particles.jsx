import { useEffect, useRef } from 'react';
import { theme } from '../lib/theme.js';

// One lightweight canvas for falling snow / confetti / hearts. Pauses when the tab is hidden
// and is skipped entirely for users who prefer reduced motion.
const COLORS = {
  snow: ['#ffffff'],
  confetti: ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#ffffff'],
  hearts: ['#ff8fab', '#ffc2d1', '#ffffff'],
  leaves: ['#f77f00', '#fcbf49', '#d62828'],
  sparkles: ['#ffffff', '#ffe8a3'],
};

export default function Particles() {
  const ref = useRef(null);

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const kind = theme.particles;
    const cv = ref.current;
    const c = cv.getContext('2d');
    const dpr = Math.min(devicePixelRatio || 1, 2);
    let w, h, raf, parts;

    const count = () => Math.round(Math.min(70, (innerWidth * innerHeight) / 14000));
    const make = (top) => ({
      x: Math.random() * w,
      y: top ? -10 : Math.random() * h,
      r: (kind === 'snow' ? 1 + Math.random() * 2.6 : 2 + Math.random() * 3) * dpr,
      vy: (0.25 + Math.random() * 0.8) * dpr,
      vx: (Math.random() - 0.5) * 0.3 * dpr,
      ph: Math.random() * 6.28,
      rot: Math.random() * 6.28,
      col: COLORS[kind][(Math.random() * COLORS[kind].length) | 0],
      a: 0.35 + Math.random() * 0.6,
    });
    const resize = () => {
      w = cv.width = innerWidth * dpr;
      h = cv.height = innerHeight * dpr;
      parts = Array.from({ length: count() }, () => make(false));
    };

    const draw = (p, t) => {
      c.globalAlpha = p.a;
      c.fillStyle = p.col;
      if (kind === 'snow') {
        c.beginPath(); c.arc(p.x, p.y, p.r, 0, 6.283); c.fill();
      } else if (kind === 'sparkles') {
        const s = p.r * (0.6 + 0.4 * Math.sin(t / 400 + p.ph));
        c.globalAlpha = p.a * 0.7;
        c.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      } else if (kind === 'hearts') {
        const s = p.r * 1.2;
        c.beginPath();
        c.moveTo(p.x, p.y + s * 0.3);
        c.bezierCurveTo(p.x - s, p.y - s * 0.6, p.x - s * 0.2, p.y - s * 1.2, p.x, p.y - s * 0.4);
        c.bezierCurveTo(p.x + s * 0.2, p.y - s * 1.2, p.x + s, p.y - s * 0.6, p.x, p.y + s * 0.3);
        c.fill();
      } else {
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot + t / 700);
        c.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); c.restore();
      }
    };

    const tick = (t) => {
      c.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.y += p.vy;
        p.x += p.vx + Math.sin(t / 1500 + p.ph) * 0.25 * dpr;
        if (p.y > h + 10) Object.assign(p, make(true));
        draw(p, t);
      }
      raf = requestAnimationFrame(tick);
    };
    const vis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };

    resize();
    raf = requestAnimationFrame(tick);
    addEventListener('resize', resize);
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  return <canvas ref={ref} className="particles" aria-hidden="true" />;
}
