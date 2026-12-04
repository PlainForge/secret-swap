import { useState } from 'react';
import { api, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';
import { Screen, Field, Spinner } from './ui.jsx';

export default function HostForm({ go, profile }) {
  const [f, setF] = useState({ hostName: profile?.displayName || '', name: '', description: '', maxUsers: '', password: '', allowExclusions: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const { code } = await api.createGroup({ ...f, maxUsers: f.maxUsers ? Number(f.maxUsers) : null });
      play('success');
      go({ name: 'group', code, fresh: true }, { replace: true });
    } catch (ex) { setErr(errMsg(ex)); play('error'); setBusy(false); }
  };

  return (
    <Screen title="Host a swap" onBack={() => go({ name: 'home' })}>
      <form className="form pop-in" onSubmit={submit}>
        <Field label="Host name">
          <input value={f.hostName} onChange={set('hostName')} maxLength={30} required placeholder="Your name" />
        </Field>
        <Field label="Group name">
          <input value={f.name} onChange={set('name')} maxLength={40} required placeholder="Office Holiday Swap" />
        </Field>
        <Field label="Small description" hint="optional">
          <textarea rows={2} value={f.description} onChange={set('description')} maxLength={140}
            placeholder="$25 limit · exchange on Dec 20 🎄" />
        </Field>
        <div className="row-2">
          <Field label="Max users" hint="optional">
            <input type="number" inputMode="numeric" min={3} max={200} value={f.maxUsers} onChange={set('maxUsers')} placeholder="∞" />
          </Field>
          <Field label="Password" hint="optional">
            <input value={f.password} onChange={set('password')} maxLength={30} placeholder="None" autoComplete="off" />
          </Field>
        </div>
        <label className="toggle-row">
          <span>
            <b>Let members avoid people</b>
            <em>They can tap names they'd rather not get. Optional.</em>
          </span>
          <input
            type="checkbox" className="switch" checked={f.allowExclusions}
            onChange={(e) => setF({ ...f, allowExclusions: e.target.checked })}
          />
        </label>
        {err && <p className="error shake">{err}</p>}
        <button className="btn primary" disabled={busy || !f.hostName.trim() || !f.name.trim()}>
          {busy ? <Spinner /> : 'Create group ✨'}
        </button>
      </form>
    </Screen>
  );
}
