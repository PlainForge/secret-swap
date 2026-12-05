import { useEffect } from 'react';
import { theme } from '../lib/theme.js';
import { play } from '../lib/sound.js';

const WORDS = ['Secret', 'Swap'];

const start = (onDone) => { play('jingle'); onDone(); };
const pc = typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

// Stays until the person taps, clicks or presses a key: no timer.
export default function Intro({ onDone }) {
  useEffect(() => {
    const key = (e) => { if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) start(onDone); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onDone]);

  let i = 0;
  return (
    <div
      className="intro"
      onClick={() => start(onDone)}
      role="button"
      tabIndex={0}
      data-sound="none"
      aria-label="Start"
    >
      <div className="intro-gift" aria-hidden="true">{theme.gift}</div>
      <h1 className="intro-title">
        {WORDS.map((w) => (
          <span className="intro-word" key={w}>
            {[...w].map((ch) => (
              <span className="intro-letter" style={{ animationDelay: `${0.25 + i++ * 0.07}s` }} key={i}>
                {ch}
              </span>
            ))}
          </span>
        ))}
      </h1>
      <p className="intro-tag">{theme.tagline}</p>
      <div className="intro-hint"><span>{pc ? 'Click to start' : 'Tap to start'}</span></div>
    </div>
  );
}
