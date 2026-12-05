import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db, errMsg } from './firebase.js';

// Live wishlists, shared by every screen and kept open for a while after they're last used, so a
// list opens instantly the second time. prefetchWishlist() starts loading before the sheet opens
// (e.g. on touching someone's name), which hides most of the network wait.
const KEEP_MS = 5 * 60 * 1000;
const lists = new Map(); // key -> { items, error, listeners:Set, unsub, timer }

const keyOf = (code, owner) => `${code}/${owner}`;

function entry(code, owner) {
  const key = keyOf(code, owner);
  let e = lists.get(key);
  if (e) return e;
  e = { items: null, error: '', listeners: new Set(), unsub: null, timer: null };
  lists.set(key, e);
  const emit = () => e.listeners.forEach((fn) => fn(e));
  e.unsub = onSnapshot(collection(db, 'groups', code, 'wishlists', owner, 'items'), (s) => {
    const list = s.docs.map((d) => ({ id: d.id, ...d.data() }));
    // Pending writes have no server time yet: keep them at the end, in the order they were added.
    list.sort((a, b) => (a.createdAt?.toMillis?.() ?? Infinity) - (b.createdAt?.toMillis?.() ?? Infinity));
    e.items = list; e.error = '';
    emit();
  }, (ex) => { e.items = e.items || []; e.error = errMsg(ex); emit(); release(key); });
  return e;
}

function release(key) {
  const e = lists.get(key);
  if (!e) return;
  e.unsub?.();
  clearTimeout(e.timer);
  lists.delete(key);
}

function idle(key) {
  const e = lists.get(key);
  if (!e || e.listeners.size) return;
  clearTimeout(e.timer);
  e.timer = setTimeout(() => { if (!e.listeners.size) release(key); }, KEEP_MS);
}

export function prefetchWishlist(code, owner) {
  if (!code || !owner) return;
  entry(code, owner);
  idle(keyOf(code, owner));
}

// { items: [...] | null while loading, error }
export function useWishlist(code, owner) {
  const key = code && owner ? keyOf(code, owner) : '';
  const [state, setState] = useState(() => {
    const e = key && lists.get(key);
    return { items: e?.items ?? null, error: e?.error || '' };
  });
  useEffect(() => {
    if (!key) { setState({ items: null, error: '' }); return; }
    const e = entry(code, owner);
    clearTimeout(e.timer);
    const fn = (x) => setState({ items: x.items, error: x.error });
    e.listeners.add(fn);
    fn(e);
    return () => { e.listeners.delete(fn); idle(key); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}
