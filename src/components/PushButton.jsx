import { useEffect, useState } from 'react';
import { enablePush, pushStatus } from '../lib/push.js';
import { play } from '../lib/sound.js';
import { Spinner } from './ui.jsx';

// Offers swap alerts on this device, or explains why it can't.
export default function PushButton({ label = 'Notify me when the swap starts' }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { pushStatus().then(setStatus).catch(() => setStatus('unsupported')); }, []);

  const turnOn = async () => {
    setBusy(true); setErr('');
    try {
      const s = await enablePush();
      setStatus(s);
      play(s === 'on' ? 'success' : 'error');
    } catch (e) {
      setErr('Could not turn on notifications. Try again.');
      console.error(e);
      play('error');
    }
    setBusy(false);
  };

  if (!status || status === 'unsupported') return null;
  if (status === 'on') return <p className="push-note on">🔔 Swap alerts are on for this device</p>;
  if (status === 'denied') return <p className="push-note">🔕 Notifications are blocked. Turn them on in your settings.</p>;
  if (status === 'needs-install') {
    return <p className="push-note">📲 For swap alerts, tap Share → <b>Add to Home Screen</b>, then open Secret Swap from there.</p>;
  }
  return (
    <>
      <button className="btn tertiary small push-btn" onClick={turnOn} disabled={busy}>
        {busy ? <Spinner /> : <>🔔 {label}</>}
      </button>
      {err && <p className="error">{err}</p>}
    </>
  );
}
