import { useEffect, useState } from 'react';
import { collection, documentId, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase.js';

// Live display names for a list of uids (Firestore "in" queries take up to 30 ids).
export function useProfiles(ids) {
  const [names, setNames] = useState({});
  const key = (ids || []).join(',');
  useEffect(() => {
    if (!key) return;
    const all = key.split(',');
    const unsubs = [];
    for (let i = 0; i < all.length; i += 30) {
      const q = query(collection(db, 'profiles'), where(documentId(), 'in', all.slice(i, i + 30)));
      unsubs.push(onSnapshot(q, (s) => setNames((prev) => {
        const next = { ...prev };
        s.docs.forEach((d) => { next[d.id] = d.data().displayName; });
        return next;
      })));
    }
    return () => unsubs.forEach((u) => u());
  }, [key]);
  return names;
}
