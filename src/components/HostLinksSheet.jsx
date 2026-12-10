import { useEffect, useRef, useState } from 'react';
import { RecaptchaVerifier, reauthenticateWithPhoneNumber } from 'firebase/auth';
import { auth, api, errMsg } from '../lib/firebase.js';
import { prettyPhone } from '../lib/phone.js';
import { play } from '../lib/sound.js';
import { Sheet, Spinner } from './ui.jsx';
import GuestLinkCard from './GuestLink.jsx';

// Host only, after the swap: every secret link for people without a phone. Each time it opens, the
// host confirms a fresh code texted to their phone first. The server checks that too (allGuestLinks
// only answers right after a phone confirmation), and the links are forgotten when it closes.
export default function HostLinksSheet({ open, onClose, code, groupName, onToast }) {
  const [step, setStep] = useState('start'); // start | code | links
  const [confirm, setConfirm] = useState(null);
  const [otp, setOtp] = useState('');
  const [links, setLinks] = useState(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const box = useRef(null);
  const verifier = useRef(null);
  const otpInput = useRef(null);
  const phone = auth.currentUser?.phoneNumber;

  const clearVerifier = () => { try { verifier.current?.clear(); } catch { /* already gone */ } verifier.current = null; };
  useEffect(() => {
    // Every time it opens it starts over: nothing from last time is kept.
    setStep('start'); setConfirm(null); setOtp(''); setLinks(null); setSearch(''); setErr(''); setBusy(false);
    if (!open) clearVerifier();
  }, [open]);
  useEffect(() => () => clearVerifier(), []);
  useEffect(() => { if (step === 'code') otpInput.current?.focus(); }, [step]);

  const send = async () => {
    if (!phone) { setErr('Your account has no phone number to send a code to.'); return; }
    setErr(''); setBusy(true);
    try {
      clearVerifier();
      verifier.current = new RecaptchaVerifier(auth, box.current, { size: 'invisible' });
      setConfirm(await reauthenticateWithPhoneNumber(auth.currentUser, phone, verifier.current));
      setStep('code'); play('whoosh');
    } catch (ex) { clearVerifier(); setErr(errMsg(ex)); play('error'); }
    setBusy(false);
  };

  const verify = async (e) => {
    e?.preventDefault();
    if (otp.length < 6) return;
    setErr(''); setBusy(true);
    try {
      await confirm.confirm(otp);
      await auth.currentUser.getIdToken(true); // so the server sees the fresh confirmation
    } catch { setErr('Wrong code. Try again.'); play('error'); setBusy(false); return; }
    try {
      const r = await api.allGuestLinks({ code });
      setLinks(r.links || []); setStep('links'); play('success');
    } catch (ex) {
      setErr(/REAUTH_REQUIRED/.test(ex.message) ? 'Please confirm your phone again.' : errMsg(ex)); play('error');
      setStep('start');
    }
    setBusy(false);
  };

  const q = search.trim().toLowerCase();
  const shown = (links || []).filter((l) => !q || l.name.toLowerCase().includes(q) || (l.family || '').toLowerCase().includes(q));

  return (
    <Sheet open={open} onClose={onClose} title="🔗 Everyone's secret links" className={step === 'links' ? 'tall' : ''}>
      <div className="stack">
        {step === 'start' && (
          <>
            <p className="lead center">
              These links show who each person without a phone drew. To keep them safe, confirm it's you first.
            </p>
            <div className="check">🔐 Only you, the host, can open this. Co-hosts can't.</div>
            <button className="btn primary" disabled={busy || !phone} onClick={send}>
              {busy ? <Spinner /> : `Text a code to ${prettyPhone(phone) || 'my phone'}`}
            </button>
          </>
        )}
        {step === 'code' && (
          <form className="stack" onSubmit={verify}>
            <p className="lead center">Code sent to <b>{prettyPhone(phone)}</b></p>
            <input ref={otpInput} className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code"
              maxLength={6} placeholder="••••••" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
            <button className="btn primary" disabled={busy || otp.length < 6}>{busy ? <Spinner /> : 'Confirm'}</button>
            <button type="button" className="btn link" onClick={send} disabled={busy}>Resend code</button>
          </form>
        )}
        {step === 'links' && (
          <>
            <p className="fine left">Give each person only their own link. Anyone with a link can see who that person drew.</p>
            {links.length > 4 && (
              <input className="search" type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="🔍 Find someone" aria-label="Search links" enterKeyHint="search" />
            )}
            <div className="wish-list scroll">
              {!links.length && <p className="fine">Everyone in this group has a phone, so there are no links.</p>}
              {links.length > 0 && !shown.length && <p className="fine">Nobody matches “{search.trim()}”.</p>}
              {shown.map((l) => (
                <GuestLinkCard key={l.id} compact code={code} id={l.id} url={l.url} name={l.name} groupName={groupName} onToast={onToast}
                  note={[l.family && `👪 ${l.family}`, l.age != null && `Age ${l.age}`].filter(Boolean).join(' · ')} />
              ))}
            </div>
          </>
        )}
        {err && <p className="error shake">{err}</p>}
        <button className="btn link" onClick={onClose} data-sound="back">Close</button>
        <div ref={box} />
      </div>
    </Sheet>
  );
}
