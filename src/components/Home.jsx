import { useState } from 'react';
import { theme } from '../lib/theme.js';
import { isMuted, setMuted, play } from '../lib/sound.js';

export default function Home({ go, profile, onProfile }) {
  const [muted, setM] = useState(isMuted);
  const toggle = () => { setMuted(!muted); setM(!muted); if (muted) play('tap'); };

  return (
    <div className="screen home">
      {theme.name === 'christmas' && (
        <div className="lights" aria-hidden="true">
          {Array.from({ length: 14 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 4) * 0.35}s` }} />)}
        </div>
      )}
      <header className="topbar">
        <button className="icon-btn" onClick={toggle} data-sound="none" aria-label={muted ? 'Unmute' : 'Mute'}>
          {muted ? '🔇' : '🔊'}
        </button>
        <div />
        {profile?.displayName ? (
          <button className="chip-btn" onClick={onProfile}>👤 {profile.displayName}</button>
        ) : <span className="icon-btn ghost" />}
      </header>

      <div className="home-hero">
        <div className="home-gift float" aria-hidden="true">{theme.gift}</div>
        <h1 className="logo">Secret<span>Swap</span></h1>
        <p className="tagline">{theme.emoji} {theme.tagline}</p>
      </div>

      <nav className="home-actions">
        <button className="btn big primary rise" style={{ animationDelay: '0.05s' }} onClick={() => go({ name: 'groups' })}>
          <span className="btn-ico">🎁</span>My Groups
        </button>
        <button className="btn big secondary rise" style={{ animationDelay: '0.12s' }} onClick={() => go({ name: 'host' })}>
          <span className="btn-ico">👑</span>Host
        </button>
        <button className="btn big secondary rise" style={{ animationDelay: '0.19s' }} onClick={() => go({ name: 'join' })}>
          <span className="btn-ico">🔑</span>Join
        </button>
      </nav>
    </div>
  );
}
