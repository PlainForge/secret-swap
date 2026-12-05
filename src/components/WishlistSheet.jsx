import { useEffect, useMemo, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { db, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';
import { useWishlist } from '../lib/wishlists.js';
import { Field, Sheet, Spinner } from './ui.jsx';

// Accepts "amazon.com/x" as well as full links; returns '' for blank, null for something that isn't a web link.
function cleanUrl(raw) {
  const s = raw.trim();
  if (!s) return '';
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null;
  } catch { return null; }
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

// The wishlist itself: search, add, remove. Shown in the group's "My wishlist" tab, and inside a
// sheet for anyone else's list.
export function WishlistPanel({ active = true, code, ownerUid, ownerName, editable, mine, onAddingChange, inSheet }) {
  const { items, error: loadErr } = useWishlist(active ? code : null, ownerUid);
  const [search, setSearch] = useState('');
  const [adding, setAddingRaw] = useState(false);
  const [title, setTitle] = useState('');
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const titleRef = useRef(null);
  const setAdding = (v) => { setAddingRaw(v); onAddingChange?.(v); };

  useEffect(() => { if (active) { setSearch(''); setAdding(false); setErr(''); } }, [active, ownerUid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (adding) titleRef.current?.focus(); }, [adding]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return !items ? [] : q ? items.filter((w) => w.title.toLowerCase().includes(q) || (w.url || '').toLowerCase().includes(q)) : items;
  }, [items, search]);

  const startAdd = () => { setTitle(''); setLink(''); setErr(''); setAdding(true); };

  const save = (e) => {
    e.preventDefault();
    const t = title.trim();
    const url = cleanUrl(link);
    if (!t) { setErr('Give your wish a name'); play('error'); return; }
    if (url === null) { setErr("That link doesn't look right"); play('error'); return; }
    setErr('');
    // Shows in the list straight away (Firestore applies it locally first) and syncs in the
    // background, so there's no waiting on the network. If the server refuses it, it disappears
    // again and the error is shown.
    addDoc(collection(db, 'groups', code, 'wishlists', ownerUid, 'items'), { title: t, url, createdAt: serverTimestamp() })
      .catch((ex) => { setErr(errMsg(ex)); play('error'); });
    play('success'); setAdding(false); setSearch('');
  };

  const remove = (id) => {
    deleteDoc(doc(db, 'groups', code, 'wishlists', ownerUid, 'items', id)).catch((ex) => { setErr(errMsg(ex)); play('error'); });
  };

  if (adding) {
    return (
      <form className="stack" onSubmit={save} noValidate>
        {!inSheet && <h3 className="panel-title">Add a wish</h3>}
        <Field label="What is it?">
          <input ref={titleRef} value={title} enterKeyHint="next" maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="Cozy socks, a good book…" />
        </Field>
        <Field label="Link" hint="optional">
          <input type="url" value={link} maxLength={1000} enterKeyHint="done" onChange={(e) => setLink(e.target.value)} inputMode="url" autoCapitalize="off" autoCorrect="off" placeholder="https://…" />
        </Field>
        {err && <p className="error shake">{err}</p>}
        <button className="btn primary" disabled={!title.trim()} type="submit">{mine ? 'Add to my list ✨' : `Add to ${ownerName}'s list ✨`}</button>
        <button className="btn link" type="button" onClick={() => { setAdding(false); setErr(''); }} data-sound="back">Cancel</button>
      </form>
    );
  }

  return (
    <div className="stack wish-panel">
      <div className="search-row">
        <input className="search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="🔍 Search wishes" aria-label="Search wishes" enterKeyHint="search" />
        {editable && <button className="btn primary add-btn" onClick={startAdd} aria-label="Add a wish">＋ Add</button>}
      </div>
      {(err || loadErr) && <p className="error shake">{err || loadErr}</p>}
      <div className={`wish-list ${inSheet ? 'scroll' : ''}`}>
        {items === null ? <div className="center-col"><Spinner /></div>
          : !items.length ? (
            <div className="empty-note">
              <div className="empty-emoji">📝</div>
              <p>{mine ? 'Your list is empty. Add things you’d love so your Secret Santa knows what to get!' : editable ? `${ownerName}'s list is empty. Add something they'd love!` : `${ownerName} hasn't added any wishes yet.`}</p>
              {editable && <button className="btn primary small" onClick={startAdd}>＋ Add your first wish</button>}
            </div>
          )
          : !shown.length ? <p className="fine">No wishes match “{search.trim()}”.</p>
          : shown.map((w) => (
            <div className="wish-row" key={w.id}>
              <div className="wish-main">
                <div className="wish-title">{w.title}</div>
                {w.url && <a className="wish-link" href={w.url} target="_blank" rel="noopener noreferrer">🔗 {hostOf(w.url)}</a>}
              </div>
              {editable && <button className="wish-del" onClick={() => remove(w.id)} aria-label={`Remove ${w.title}`} data-sound="back">✕</button>}
            </div>
          ))}
      </div>
    </div>
  );
}

export default function WishlistSheet({ open, onClose, code, ownerUid, ownerName, editable, mine }) {
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (open) setAdding(false); }, [open, ownerUid]);
  const heading = adding ? 'Add a wish' : mine ? '📝 My wishlist' : `📝 ${ownerName}'s wishlist`;
  return (
    <Sheet open={open} onClose={onClose} title={heading} className={adding ? '' : 'tall'}>
      <WishlistPanel active={open} inSheet code={code} ownerUid={ownerUid} ownerName={ownerName}
        editable={editable} mine={mine} onAddingChange={setAdding} />
      {!adding && <button className="btn link" onClick={onClose} data-sound="back">Close</button>}
    </Sheet>
  );
}
