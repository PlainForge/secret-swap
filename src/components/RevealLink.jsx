import { useEffect, useState } from 'react';
import { api, errMsg } from '../lib/firebase.js';
import { theme } from '../lib/theme.js';
import { Screen, Spinner } from './ui.jsx';

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

// The page behind a secret link the host sends to someone without a phone or an account.
// No login: the link itself is the key, and only the server can read the result.
export default function RevealLink({ token }) {
  const [r, setR] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(false);
  const load = () => { setErr(''); api.revealLink({ token }).then(setR).catch((ex) => setErr(errMsg(ex))); };
  useEffect(load, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (err) {
    return (
      <Screen title="Secret Swap">
        <div className="center-col stack pop-in">
          <div className="big-emoji">🔗</div>
          <p className="lead">{err}</p>
          <button className="btn secondary" onClick={load}>Try again</button>
        </div>
      </Screen>
    );
  }
  if (!r) return <Screen title="Secret Swap"><div className="center-col"><Spinner /></div></Screen>;

  return (
    <Screen title={r.groupName}>
      <div className="center-col stack pop-in reveal-page">
        <p className="lead">Hi <b>{r.name}</b>! 👋</p>
        {!r.ready ? (
          <>
            <div className="big-emoji">⏳</div>
            <p className="lead">{r.hostName} hasn't started the swap yet.</p>
            <p className="fine">Keep this link. Open it again after the swap starts to see who you're gifting.</p>
            <button className="btn secondary" onClick={load}>Check again</button>
          </>
        ) : !r.receiverName ? (
          <p className="lead">You're not part of this swap.</p>
        ) : (
          <div className={`reveal card ${open ? 'open' : ''}`}>
            <p className="reveal-label">Your secret giftee</p>
            {open ? (
              <>
                <div className="reveal-name pop-in">{r.receiverName}</div>
                <button className="btn link" onClick={() => setOpen(false)} data-sound="back">Hide 🤫</button>
              </>
            ) : (
              <button className="reveal-box" data-sound="reveal" onClick={() => setOpen(true)}>
                <span className="reveal-gift wiggle">{theme.gift}</span>
                <span>Tap to reveal</span>
              </button>
            )}
          </div>
        )}
        {open && r.receiverName && (
          <div className="stack reveal-wishes">
            <div className="section-h">📝 Their wishlist <b>{r.wishlist?.length || 0}</b></div>
            {!r.wishlist?.length && <p className="fine">{r.receiverName} hasn't added any wishes yet.</p>}
            {r.wishlist?.map((w, i) => (
              <div className="wish-row" key={i}>
                <div className="wish-main">
                  <div className="wish-title">{w.title}</div>
                  {w.url && <a className="wish-link" href={w.url} target="_blank" rel="noopener noreferrer">🔗 {hostOf(w.url)}</a>}
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="fine">Keep it secret! 🤫 Only this link shows who you got.</p>
      </div>
    </Screen>
  );
}
