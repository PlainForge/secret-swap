import { useState } from 'react';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth, api, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';
import { Spinner } from './ui.jsx';

// Used both for first-time setup and for changing the display name later.
export default function NameSetup({ current = '', onDone, compact }) {
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const save = async (e) => {
    e.preventDefault();
    const v = name.trim().slice(0, 30);
    if (!v) return;
    setBusy(true); setErr('');
    try {
      await setDoc(doc(db, 'profiles', auth.currentUser.uid), { displayName: v, updatedAt: serverTimestamp() });
      play('success');
      api.syncMyName().catch(() => {}); // groups you host show the new name too
      onDone?.(v);
    } catch (ex) { setErr(errMsg(ex)); play('error'); setBusy(false); }
  };

  return (
    <form className={`stack ${compact ? '' : 'center-col pop-in'}`} onSubmit={save}>
      {!compact && <div className="big-emoji">👋</div>}
      {!compact && <p className="lead">What should everyone call you?</p>}
      <input
        placeholder="Display name" value={name} maxLength={30} autoFocus
        onChange={(e) => setName(e.target.value)} autoComplete="nickname"
      />
      <button className="btn primary" disabled={busy || !name.trim()}>{busy ? <Spinner /> : 'Save'}</button>
      {err && <p className="error shake">{err}</p>}
    </form>
  );
}
