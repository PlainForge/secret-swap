import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, api, errMsg } from '../lib/firebase.js';
import { COUNTRIES, getCountry, saveCountry, toE164, prettyPhone, smsLink } from '../lib/phone.js';
import { play } from '../lib/sound.js';
import { Sheet, Spinner } from './ui.jsx';

const STATUS = { sent: '✅ Texted', manual: '📲 Via your phone', failed: '⚠️ Failed' };

export default function InviteSheet({ open, onClose, code }) {
  const [cc, setCc] = useState(getCountry);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [manual, setManual] = useState(null); // { href } when server SMS isn't set up
  const [invites, setInvites] = useState([]);

  useEffect(() => {
    if (!open) return;
    const q = query(collection(db, 'groups', code, 'invites'), orderBy('invitedAt', 'desc'));
    return onSnapshot(q, (s) => setInvites(s.docs.map((d) => d.data())), () => {});
  }, [open, code]);

  const parsed = useMemo(() => text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)
    .map((raw) => ({ raw, e164: toE164(raw, cc) })), [text, cc]);
  const valid = [...new Set(parsed.filter((p) => p.e164).map((p) => p.e164))];

  const send = async () => {
    setBusy(true); setErr(''); setManual(null); saveCountry(cc);
    try {
      const r = await api.inviteNumbers({ code, phones: valid });
      play('success');
      setText('');
      if (!r.smsEnabled) setManual({ href: smsLink(valid, r.body), count: valid.length });
    } catch (ex) { setErr(errMsg(ex)); play('error'); }
    setBusy(false);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Invite by text">
      <div className="stack">
        <div className="phone-row">
          <select value={cc} onChange={(e) => setCc(e.target.value)} aria-label="Default country code">
            {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.code}</option>)}
          </select>
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} inputMode="tel"
            placeholder="Phone numbers — one per line or comma separated" />
        </div>
        {parsed.length > 0 && (
          <div className="chips">
            {parsed.map((p, i) => (
              <span key={i} className={`chip ${p.e164 ? '' : 'bad'}`}>{p.e164 ? prettyPhone(p.e164) : `✗ ${p.raw}`}</span>
            ))}
          </div>
        )}
        <button className="btn primary" disabled={busy || !valid.length} onClick={send}>
          {busy ? <Spinner /> : `Send ${valid.length || ''} invite${valid.length === 1 ? '' : 's'} ✉️`}
        </button>
        {manual && (
          <a className="btn secondary pop-in" href={manual.href} onClick={() => setManual(null)}>
            📲 Open Messages to text {manual.count}
          </a>
        )}
        {err && <p className="error shake">{err}</p>}

        <div className="invited">
          <div className="section-h">Invited <b>{invites.length}</b></div>
          <div className="invited-list scroll">
            {!invites.length && <p className="fine">Nobody invited by text yet.</p>}
            {invites.map((v) => (
              <div className="invited-row" key={v.phone}>
                <span>{prettyPhone(v.phone)}</span>
                <span className={`pill ${v.joined ? 'good' : ''}`}>{v.joined ? '🎉 Joined' : STATUS[v.status] || v.status}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
