import { useEffect } from 'react';
import { theme } from '../lib/theme.js';
import { play } from '../lib/sound.js';

const WORDS = ['Secret', 'Swap'];

export default function Intro({ onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 2600);
    return () => clearTimeout(t);
  }, [onDone]);

  let i = 0;
  return (
    <div
      className="intro"
      onPointerDown={() => { play('jingle'); onDone(); }}
      role="button"
      data-sound="none"
      aria-label="Skip intro"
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
      <div className="intro-hint">tap to start</div>
    </div>
  );
}
