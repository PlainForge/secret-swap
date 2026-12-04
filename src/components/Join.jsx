import { useEffect, useState } from 'react';
import { api, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';
import { Screen, Spinner } from './ui.jsx';

export default function Join({ go, initialCode = '' }) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [info, setInfo] = useState(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const find = async (c = code) => {
    if (c.length < 4) return;
    setBusy(true); setErr('');
    try {
      const g = await api.peekGroup({ code: c });
      if (g.isMember) { go({ name: 'group', code: g.code }, { replace: true }); return; }
      setInfo(g); play('whoosh');
    } catch (ex) { setErr(errMsg(ex)); play('error'); }
    setBusy(false);
  };

  useEffect(() => { if (initialCode) find(initialCode.toUpperCase()); }, []); // eslint-disable-line

  const join = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await api.joinGroup({ code: info.code, password });
      play('success');
      go({ name: 'group', code: info.code }, { replace: true });
    } catch (ex) {
      const m = errMsg(ex);
      setErr(m === 'PASSWORD_REQUIRED' ? 'This group needs a password.' : m);
      play('error'); setBusy(false);
    }
  };

  const closed = info && (info.status !== 'open' || info.locked || (info.maxUsers && info.memberCount >= info.maxUsers));

  return (
    <Screen title="Join a swap" onBack={() => (info ? setInfo(null) : go({ name: 'home' }))}>
      <div className="center-col">
        {!info ? (
          <form className="stack pop-in" onSubmit={(e) => { e.preventDefault(); find(); }}>
            <div className="big-emoji">🔑</div>
            <p className="lead">Enter the group code</p>
            <input
              className="code-input" value={code} maxLength={8} autoFocus placeholder="ABC123"
              autoCapitalize="characters" autoComplete="off" spellCheck={false}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            />
            <button className="btn primary" disabled={busy || code.length < 4}>{busy ? <Spinner /> : 'Find group'}</button>
          </form>
        ) : (
          <form className="stack pop-in" onSubmit={join}>
            <div className="card group-preview">
              <div className="gp-name">{info.name}</div>
              <div className="gp-host">Hosted by {info.hostName}</div>
              {info.description && <p className="gp-desc">{info.description}</p>}
              <div className="gp-meta">
                <span className="pill">👥 {info.memberCount}{info.maxUsers ? ` / ${info.maxUsers}` : ''}</span>
                {info.hasPassword && <span className="pill">🔐 Password</span>}
                {info.locked && <span className="pill warn">🔒 Locked</span>}
              </div>
            </div>
            {info.hasPassword && !closed && (
              <input placeholder="Group password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" autoFocus />
            )}
            {closed ? (
              <p className="error">
                {info.status !== 'open' ? 'This swap already started.' : info.locked ? 'The host locked this group.' : 'This group is full.'}
              </p>
            ) : (
              <button className="btn primary" disabled={busy || (info.hasPassword && !password)}>
                {busy ? <Spinner /> : 'Join group 🎉'}
              </button>
            )}
          </form>
        )}
        {err && <p className="error shake">{err}</p>}
      </div>
    </Screen>
  );
}
