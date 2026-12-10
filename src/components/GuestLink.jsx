import { useEffect, useState } from 'react';
import { api, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';

// Who may get the secret link of someone without a phone (mirrors canGetGuestLink on the server):
//  - in a family: only that family's parents (with an account). Not the host or co-hosts.
//  - not in a family: the host, co-hosts, or whoever added them.
export function canShareLink(m, id) {
  const guest = m.guest(id);
  if (!guest) return false;
  const place = m.placement(id);
  if (place) return m.isParentOf(m.uid, place.family);
  return m.me.manager || guest.addedBy === m.uid;
}

// A person's secret link with Copy / Share buttons. The link is fetched as soon as this shows:
// iOS only lets a page share or copy right after a tap, so it has to be ready before the press.
export default function GuestLinkCard({ code, id, name, groupName, onToast, compact, url, note }) {
  const [link, setLink] = useState(null);
  useEffect(() => {
    setLink(url || null);
    if (url) return; // already have it (e.g. the host's list of every link)
    let live = true;
    api.guestLink({ code, memberId: id }).then((r) => live && setLink(r.url)).catch((ex) => live && setLink({ error: errMsg(ex) }));
    return () => { live = false; };
  }, [code, id, url]);

  const text = typeof link === 'string'
    ? `🎁 ${name}, you're in "${groupName}" on Secret Swap!\nThis is your secret link. Open it after the swap starts to see who you're gifting (keep it to yourself!):\n${link}`
    : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); onToast('Link copied!'); play('success'); }
    catch { onToast("Couldn't copy. Press and hold the link to copy it."); play('error'); }
  };
  const share = async () => {
    try { await navigator.share({ title: 'Secret Swap', text }); }
    catch (ex) { if (ex?.name !== 'AbortError') copy(); }
  };

  return (
    <div className={`link-card ${compact ? 'compact' : ''}`}>
      {compact
        ? <p><b>🔗 {name}</b>{note && <span className="link-note"> · {note}</span>}</p>
        : <p><b>🔗 {name}'s secret link</b><br />They open it to see who they got and that person's wishlist. Nobody else in the group can see it.</p>}
      {link?.error ? <p className="error">{link.error}</p> : (
        <div className="row-2">
          <button className="btn secondary small" disabled={!text} onClick={copy}>Copy</button>
          <button className="btn primary small" disabled={!text} onClick={navigator.share ? share : copy}>Share ↗</button>
        </div>
      )}
    </div>
  );
}
