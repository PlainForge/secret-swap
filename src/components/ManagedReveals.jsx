import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase.js';

// After the swap: who each person without a phone drew, for the parents / adder who look after them.
export default function ManagedReveals({ code, uid, onWishlist }) {
  const [list, setList] = useState([]);
  const [shown, setShown] = useState({});
  useEffect(() => {
    const q = query(collection(db, 'groups', code, 'assignments'), where('viewerIds', 'array-contains', uid));
    return onSnapshot(q, (s) => setList(s.docs.map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.giverName || '').localeCompare(b.giverName || ''))), () => {});
  }, [code, uid]);
  if (!list.length) return null;
  return (
    <div className="card managed">
      <p className="reveal-label">You’re also helping</p>
      {list.map((a) => (
        <div key={a.id} className="managed-row">
          <span className="managed-who">{a.giverName} gifts…</span>
          {shown[a.id] ? (
            <span className="managed-to">
              <button className="btn link small" onClick={() => onWishlist(a.receiverUid, a.receiverName)}>{a.receiverName} 📝</button>
              <button className="btn link small" onClick={() => setShown({ ...shown, [a.id]: false })} data-sound="back" aria-label="Hide">🤫</button>
            </span>
          ) : (
            <button className="btn secondary small managed-btn" data-sound="reveal" onClick={() => setShown({ ...shown, [a.id]: true })}>Reveal</button>
          )}
        </div>
      ))}
    </div>
  );
}
