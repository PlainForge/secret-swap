import { useEffect, useRef, useState } from 'react';
import { RecaptchaVerifier, signInWithPhoneNumber } from 'firebase/auth';
import { auth, errMsg } from '../lib/firebase.js';
import { COUNTRIES, getCountry, saveCountry, toE164, prettyPhone } from '../lib/phone.js';
import { play } from '../lib/sound.js';
import { Screen, Spinner } from './ui.jsx';

export default function Login({ onBack, reason }) {
  const [cc, setCc] = useState(getCountry);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const verifier = useRef(null);
  const codeInput = useRef(null);

  useEffect(() => () => { verifier.current?.clear(); verifier.current = null; }, []);
  useEffect(() => { if (confirm) codeInput.current?.focus(); }, [confirm]);

  const send = async (e) => {
    e?.preventDefault();
    const e164 = toE164(phone, cc);
    if (!e164) { setErr('That phone number looks off.'); play('error'); return; }
    setErr(''); setBusy(true); saveCountry(cc);
    try {
      if (!verifier.current) verifier.current = new RecaptchaVerifier(auth, 'recaptcha-box', { size: 'invisible' });
      setConfirm(await signInWithPhoneNumber(auth, e164, verifier.current));
      play('whoosh');
    } catch (ex) {
      verifier.current?.clear(); verifier.current = null;
      setErr(errMsg(ex)); play('error');
    } finally { setBusy(false); }
  };

  const verify = async (e) => {
    e?.preventDefault();
    if (code.length < 6) return;
    setErr(''); setBusy(true);
    try {
      await confirm.confirm(code);
      play('success'); // App moves on once auth state changes
    } catch {
      setErr('Wrong code — try again.'); play('error'); setBusy(false);
    }
  };

  return (
    <Screen title="Log in" onBack={confirm ? () => { setConfirm(null); setCode(''); } : onBack}>
      <div className="center-col pop-in">
        <div className="big-emoji">{confirm ? '💬' : '📱'}</div>
        {!confirm ? (
          <form className="stack" onSubmit={send}>
            <p className="lead">{reason || 'Enter your phone number'}</p>
            <div className="phone-row">
              <select value={cc} onChange={(e) => setCc(e.target.value)} aria-label="Country code">
                {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} {c.code}</option>)}
              </select>
              <input
                type="tel" inputMode="tel" autoComplete="tel-national" placeholder="Phone number"
                value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus
              />
            </div>
            <button className="btn primary" disabled={busy || !phone}>{busy ? <Spinner /> : 'Send code'}</button>
            <p className="fine">We'll text you a 6-digit code. Msg &amp; data rates may apply.</p>
            <p className="fine recaptcha-note">
              Protected by reCAPTCHA · Google{' '}
              <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Privacy</a> &amp;{' '}
              <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">Terms</a>
            </p>
          </form>
        ) : (
          <form className="stack" onSubmit={verify}>
            <p className="lead">Code sent to <b>{prettyPhone(toE164(phone, cc))}</b></p>
            <input
              ref={codeInput} className="code-input" type="text" inputMode="numeric" autoComplete="one-time-code"
              maxLength={6} placeholder="••••••" value={code}
              onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setCode(v); }}
            />
            <button className="btn primary" disabled={busy || code.length < 6}>{busy ? <Spinner /> : 'Verify'}</button>
            <button type="button" className="btn link" onClick={send} disabled={busy}>Resend code</button>
          </form>
        )}
        {err && <p className="error shake">{err}</p>}
        <div id="recaptcha-box" />
      </div>
    </Screen>
  );
}
