import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, auth } from '../lib/firebase.js';
import { Screen, Spinner } from './ui.jsx';

export default function MyGroups({ go }) {
  const [groups, setGroups] = useState(null);
  const [tab, setTab] = useState('open');

  useEffect(() => {
    const q = query(collection(db, 'groups'), where('memberIds', 'array-contains', auth.currentUser.uid));
    return onSnapshot(q, (s) => {
      const list = s.docs.map((d) => d.data());
      list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setGroups(list);
    }, () => setGroups([]));
  }, []);

  const open = groups?.filter((g) => g.status === 'open') || [];
  const done = groups?.filter((g) => g.status !== 'open') || [];
  const shown = tab === 'open' ? open : done;

  return (
    <Screen title="My Groups" onBack={() => go({ name: 'home' })}>
      <div className="seg">
        <button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>Ongoing <b>{open.length}</b></button>
        <button className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>Swapped <b>{done.length}</b></button>
        <span className="seg-thumb" style={{ transform: `translateX(${tab === 'open' ? 0 : 100}%)` }} />
      </div>

      <div className="list scroll">
        {groups === null && <div className="center-col"><Spinner /></div>}
        {groups && !shown.length && (
          <div className="empty pop-in">
            <div className="big-emoji">{tab === 'open' ? '🎈' : '🎁'}</div>
            <p>{tab === 'open' ? 'No ongoing groups yet.' : 'No swaps have started yet.'}</p>
            {tab === 'open' && (
              <div className="row-2">
                <button className="btn secondary" onClick={() => go({ name: 'host' })}>Host</button>
                <button className="btn secondary" onClick={() => go({ name: 'join' })}>Join</button>
              </div>
            )}
          </div>
        )}
        {shown.map((g, i) => (
          <button key={g.code} className="card group-card rise" style={{ animationDelay: `${Math.min(i, 8) * 0.04}s` }}
            onClick={() => go({ name: 'group', code: g.code })}>
            <div className="gc-main">
              <div className="gc-name">{g.name}</div>
              <div className="gc-sub">
                {g.hostUid === auth.currentUser.uid ? '👑 You host' : `by ${g.hostName}`}
              </div>
            </div>
            <div className="gc-side">
              <span className="pill">👥 {g.memberCount}{g.maxUsers ? `/${g.maxUsers}` : ''}</span>
              {g.status === 'open'
                ? g.locked && <span className="pill warn">🔒</span>
                : <span className="pill good">Swapped</span>}
            </div>
          </button>
        ))}
      </div>
    </Screen>
  );
}
