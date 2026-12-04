import { useEffect, useState } from 'react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, auth, api, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';
import { theme } from '../lib/theme.js';
import { useProfiles } from './useProfiles.js';
import { Screen, Sheet, Spinner } from './ui.jsx';
import InviteSheet from './InviteSheet.jsx';
import PushButton from './PushButton.jsx';

export default function GroupView({ go, code, fresh }) {
  const uid = auth.currentUser.uid;
  const [g, setG] = useState(undefined);
  const [pick, setPick] = useState(null);
  const [revealed, setRevealed] = useState(false);
  const [sheet, setSheet] = useState(fresh ? 'created' : null);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const names = useProfiles(g?.memberIds);
  const isHost = g?.hostUid === uid;
  const swapped = g?.status === 'swapped';

  useEffect(() => onSnapshot(doc(db, 'groups', code), (s) => setG(s.exists() ? s.data() : null), () => setG(null)), [code]);
  useEffect(() => {
    if (!swapped) return;
    return onSnapshot(doc(db, 'groups', code, 'assignments', uid), (s) => setPick(s.data() || null), () => {});
  }, [swapped, code, uid]);
  useEffect(() => {
    if (isHost && g?.hasPassword && !password) api.getGroupPassword({ code }).then((r) => setPassword(r.password)).catch(() => {});
  }, [isHost, g?.hasPassword]); // eslint-disable-line
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 1800); return () => clearTimeout(t); }, [toast]);

  if (g === undefined) return <Screen title="" onBack={() => go({ name: 'groups' })}><div className="center-col"><Spinner /></div></Screen>;
  if (g === null) {
    return (
      <Screen title="Group" onBack={() => go({ name: 'groups' })}>
        <div className="center-col stack pop-in">
          <div className="big-emoji">🤔</div>
          <p className="lead">You're not in this group yet.</p>
          <button className="btn primary" onClick={() => go({ name: 'join', code }, { replace: true })}>Join {code}</button>
        </div>
      </Screen>
    );
  }

  const link = `${location.origin}/join/${code}`;
  const shareText = `🎁 Join "${g.name}" on Secret Swap!\nCode: ${code}${password ? `\nPassword: ${password}` : ''}\n${link}`;
  const share = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'Secret Swap', text: shareText });
      else { await navigator.clipboard.writeText(shareText); setToast('Copied invite!'); play('success'); }
    } catch { /* user cancelled */ }
  };
  const copyCode = async () => {
    try { await navigator.clipboard.writeText(code); setToast('Code copied'); play('success'); } catch { /* ignore */ }
  };
  const toggleLock = async () => {
    try { await updateDoc(doc(db, 'groups', code), { locked: !g.locked }); play(g.locked ? 'tap' : 'success'); }
    catch (ex) { setToast(errMsg(ex)); play('error'); }
  };
  const startSwap = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.startSwap({ code });
      play('jingle'); setSheet(null);
      setToast(r.smsEnabled ? 'Swap started — everyone got a text!' : r.pushed ? `Swap started — ${r.pushed} alert${r.pushed === 1 ? '' : 's'} sent!` : 'Swap started!');
    } catch (ex) { setErr(errMsg(ex)); play('error'); }
    setBusy(false);
  };

  const members = g.memberIds.map((id) => ({ id, name: names[id] || '…' }));

  return (
    <Screen
      title={g.name}
      onBack={() => go({ name: 'groups' })}
      right={<span className={`pill ${g.locked ? 'warn' : ''}`} title={g.locked ? 'Locked' : 'Open'}>{g.locked ? '🔒' : '🔓'}</span>}
      className="group"
    >
      {swapped ? (
        <div className={`reveal card ${revealed ? 'open' : ''}`}>
          <p className="reveal-label">Your secret giftee</p>
          {revealed && pick ? (
            <>
              <div className="reveal-name pop-in">{pick.receiverName}</div>
              <button className="btn link" onClick={() => setRevealed(false)} data-sound="back">Hide 🤫</button>
            </>
          ) : (
            <button className="reveal-box" disabled={!pick} data-sound="reveal" onClick={() => setRevealed(true)}>
              <span className="reveal-gift wiggle">{theme.gift}</span>
              <span>{pick ? 'Tap to reveal' : 'Not part of this swap'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="card code-card">
          {g.description && <p className="gp-desc">{g.description}</p>}
          <div className="gp-host">Hosted by {g.hostName}</div>
          <button className="code-big" onClick={copyCode} aria-label="Copy code">
            {[...code].map((c, i) => <span key={i} style={{ animationDelay: `${i * 0.05}s` }}>{c}</span>)}
          </button>
          {isHost && g.hasPassword && (
            <button className="btn link small" onClick={() => setShowPw(!showPw)}>
              🔐 Password: {showPw ? password || '…' : '••••'}
            </button>
          )}
          <button className="btn secondary small" onClick={share}>Share invite ↗</button>
        </div>
      )}

      <div className="section-h">
        Members <b>{g.memberCount}{g.maxUsers ? ` / ${g.maxUsers}` : ''}</b>
      </div>
      <div className="members scroll">
        {members.map((m, i) => (
          <span key={m.id} className={`member rise ${m.id === uid ? 'me' : ''}`} style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }}>
            {m.id === g.hostUid && '👑 '}{m.name}{m.id === uid && ' (you)'}
          </span>
        ))}
      </div>

      {!swapped && !isHost && <PushButton />}

      {!swapped && (isHost ? (
        <div className="actions">
          <button className="btn tertiary" onClick={toggleLock}>{g.locked ? '🔓 Unlock' : '🔒 Lock'}</button>
          <button className="btn secondary" onClick={() => setSheet('invite')}>✉️ Invite</button>
          <button className="btn primary" onClick={() => setSheet('start')}>{theme.gift} Start</button>
        </div>
      ) : (
        <p className="waiting"><span className="dot-pulse" /> Waiting for {g.hostName} to start the swap…</p>
      ))}

      <InviteSheet open={sheet === 'invite'} onClose={() => setSheet(null)} code={code} />

      <Sheet open={sheet === 'start'} onClose={() => setSheet(null)} title="Start the swap?">
        <div className="stack">
          <p className="lead">
            Everyone in <b>{g.name}</b> ({g.memberCount}) gets a secret person to gift. The group will lock and
            this can't be undone. Even you won't see who got who!
          </p>
          {g.memberCount < 3 && <p className="error">You need at least 3 members.</p>}
          {err && <p className="error shake">{err}</p>}
          <button className="btn primary" disabled={busy || g.memberCount < 3} onClick={startSwap} data-sound="none">
            {busy ? <Spinner /> : `Swap! ${theme.emoji}`}
          </button>
          <button className="btn link" onClick={() => setSheet(null)} data-sound="back">Not yet</button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'created'} onClose={() => setSheet(null)} title="🎉 Your group is ready!">
        <div className="stack">
          <p className="lead">Share this code so people can join:</p>
          <div className="code-big static">{[...code].map((c, i) => <span key={i} style={{ animationDelay: `${0.2 + i * 0.06}s` }}>{c}</span>)}</div>
          <div className="row-2">
            <button className="btn secondary" onClick={share}>Share ↗</button>
            <button className="btn primary" onClick={() => setSheet('invite')}>✉️ Invite</button>
          </div>
          <button className="btn link" onClick={() => setSheet(null)} data-sound="back">Done</button>
        </div>
      </Sheet>

      {toast && <div className="toast">{toast}</div>}
    </Screen>
  );
}
