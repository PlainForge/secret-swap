import { useEffect, useState } from 'react';
import { ROLE, ROLES, UNPLACED } from '../lib/groupModel.js';
import { api, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';
import { Sheet } from './ui.jsx';
import { FamilyPicker } from './FamilyParts.jsx';
import NameSetup from './NameSetup.jsx';

// What you can do with one person in the group. The options depend on who you are (host, co-host,
// parent of their family) and who they are; the server checks all of it again.
export default function MemberSheet({ open, onClose, m, id, act, onWishlist, canAvoid, avoided, onToggleAvoid, onToast }) {
  const [view, setView] = useState('menu'); // menu | move | join | kick | rename
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(null); // secret link for someone the host added without a phone
  useEffect(() => { if (open) setView('menu'); }, [open, id]);
  const linkable = Boolean(open && id && canShareLink(m, id));
  // Fetched as soon as the menu opens: iOS only lets a page share or copy right after a tap, so the
  // link has to be ready before the button is pressed.
  useEffect(() => {
    setLink(null);
    if (!linkable) return;
    let live = true;
    api.guestLink({ code: m.g.code, memberId: id }).then((r) => live && setLink(r.url)).catch((ex) => live && setLink({ error: errMsg(ex) }));
    return () => { live = false; };
  }, [linkable, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!id) return null;

  const { g, uid, me } = m;
  const name = m.name(id);
  const self = id === uid;
  const guest = m.guest(id);
  const place = m.placement(id);
  const fam = place && m.family(place.family);
  const req = m.request(id);
  const reqFam = req && m.family(req.family);
  const famOpen = m.open && m.familyMode;

  const run = async (action, data, ok, close = true) => {
    setBusy(true);
    const r = await act(action, { memberId: id, ...data }, ok);
    setBusy(false);
    if (r && close) onClose();
    return r;
  };

  const canMove = famOpen && me.manager;
  const canDropFromFamily = famOpen && place && !self && !me.manager && m.isParentOf(uid, place.family) && place.role !== 'parent';
  const canAnswer = famOpen && req && reqFam && me.runsFamily(req.family);
  const canAsk = famOpen && self && !place;
  const canCoHost = me.host && !guest && id !== g.hostUid;
  const linkText = typeof link === 'string'
    ? `🎁 ${name}, you're in "${g.name}" on Secret Swap!
This is your secret link. Open it after the swap starts to see who you're gifting (keep it to yourself!):
${link}`
    : '';
  const shareLink = async () => {
    try { await navigator.share({ title: 'Secret Swap', text: linkText }); }
    catch (ex) { if (ex?.name !== 'AbortError') copyLink(); }
  };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(linkText); onToast('Link copied!'); play('success'); }
    catch { onToast("Couldn't copy. Press and hold the link to copy it."); play('error'); }
  };
  const canKick = m.open && me.manager && !self && id !== g.hostUid && (me.host || !m.isCoHost(id));

  const sub = [
    id === g.hostUid ? '👑 Host' : m.isCoHost(id) ? '⭐ Co-host' : null,
    fam ? `${ROLE[place.role].emoji} ${ROLE[place.role].label} in ${fam.name}` : m.familyMode ? UNPLACED : null,
    guest ? (guest.age != null ? `Age ${guest.age}` : 'No phone') : null,
  ].filter(Boolean).join(' · ');

  let body;
  if (view === 'move') {
    body = (
      <div className="stack">
        <p className="fine">Pick a family and a role for {name}.</p>
        <FamilyPicker m={m} memberId={id} busy={busy}
          onPick={(familyId, role) => run('placeMember', { familyId, role }, `${name} is now a ${ROLE[role].label.toLowerCase()} in ${m.family(familyId)?.name}`)} />
        <button className="btn link" onClick={() => setView('menu')} data-sound="back">Back</button>
      </div>
    );
  } else if (view === 'join') {
    body = (
      <div className="stack">
        <p className="fine">Ask to join a family. Its parents (or the host) will say yes or no.</p>
        <FamilyPicker m={m} memberId={id} busy={busy}
          onPick={(familyId, role) => run('requestFamily', { familyId, role }, `Asked to join ${m.family(familyId)?.name}`)} />
        <button className="btn link" onClick={() => setView('menu')} data-sound="back">Back</button>
      </div>
    );
  } else if (view === 'rename') {
    body = (
      <div className="stack">
        <p className="fine">This is the name everyone sees, in all your groups.</p>
        <NameSetup compact current={name} onDone={(v) => { onToast(`You're now ${v}`); onClose(); }} />
        <button className="btn link" onClick={() => setView('menu')} data-sound="back">Back</button>
      </div>
    );
  } else if (view === 'kick') {
    body = (
      <div className="stack">
        <p className="lead">
          Remove <b>{name}</b> from {g.name}?{' '}
          {guest ? 'They will be deleted, along with their wishlist.' : 'Their wishlist will be deleted. They can join again with the code unless you lock the group.'}
        </p>
        <button className="btn primary danger" disabled={busy} onClick={() => run('removeMember', {}, `${name} was removed`)}>Remove {name}</button>
        <button className="btn link" onClick={() => setView('menu')} data-sound="back">Cancel</button>
      </div>
    );
  } else {
    body = (
      <div className="stack">
        {sub && <p className="fine member-sub">{sub}</p>}
        <button className="btn primary" onClick={() => onWishlist(id, name)}>📝 {self ? 'My wishlist' : `${name}'s wishlist`}</button>
        {self && <button className="btn secondary" onClick={() => setView('rename')}>✏️ Change my name</button>}
        {canAvoid && !self && (
          <button className="btn secondary" onClick={() => { onToggleAvoid(id, name); onClose(); }}>
            {avoided ? '↩️ Stop avoiding' : `🚫 Avoid ${name}`}
          </button>
        )}

        {linkable && (
          <div className="link-card">
            <p><b>🔗 {name}'s secret link</b><br />They open it to see who they got and that person's wishlist. You won't see it unless you open the link yourself.</p>
            {link?.error ? <p className="error">{link.error}</p> : (
              <div className="row-2">
                <button className="btn secondary small" disabled={!linkText} onClick={copyLink}>Copy</button>
                <button className="btn primary small" disabled={!linkText} onClick={navigator.share ? shareLink : copyLink}>Share ↗</button>
              </div>
            )}
          </div>
        )}
        {canAnswer && (
          <div className="request-card">
            <p>Wants to join <b>{reqFam.name}</b> as a {ROLE[req.role].label.toLowerCase()}.</p>
            <div className="row-2">
              <button className="btn secondary small" disabled={busy} onClick={() => run('answerRequest', { approve: false }, 'Request declined')}>Decline</button>
              <button className="btn primary small" disabled={busy} onClick={() => run('answerRequest', { approve: true }, `${name} joined ${reqFam.name}`)}>Approve</button>
            </div>
          </div>
        )}
        {canAsk && (req
          ? <button className="btn secondary" disabled={busy} onClick={() => run('cancelRequest', {}, 'Request cancelled')}>✖ Cancel request to join {reqFam?.name || 'a family'}</button>
          : <button className="btn secondary" onClick={() => setView('join')}>👪 Ask to join a family</button>)}

        {canMove && (
          <>
            {place && (
              <div className="role-btns">
                {ROLES.filter((r) => r !== place.role).map((r) => (
                  <button key={r} className="role-btn" disabled={busy || !m.hasRoom(place.family, r, id)}
                    onClick={() => run('placeMember', { familyId: place.family, role: r }, `${name} is now a ${ROLE[r].label.toLowerCase()}`, false)}>
                    {place.role === 'parent' && r !== 'parent' ? 'No longer parent → ' : 'Make '}{ROLE[r].emoji} {ROLE[r].label.toLowerCase()}
                  </button>
                ))}
              </div>
            )}
            <button className="btn secondary" onClick={() => setView('move')}>👪 {place ? 'Move to another family' : 'Move to a family'}</button>
            {place && (
              <button className="btn secondary" disabled={busy} onClick={() => run(guest?.viaFamily ? 'removeFromFamily' : 'placeMember', { familyId: '' }, guest?.viaFamily ? `${name} was removed` : `${name} moved to ${UNPLACED}`)}>
                {guest?.viaFamily ? `✖ Remove ${name}` : `↩️ Move to “${UNPLACED}”`}
              </button>
            )}
          </>
        )}
        {canDropFromFamily && (
          <button className="btn secondary" disabled={busy} onClick={() => run('removeFromFamily', {}, guest?.viaFamily ? `${name} was removed` : `${name} left ${fam.name}`)}>
            ✖ {guest?.viaFamily ? `Remove ${name}` : `Remove from ${fam.name}`}
          </button>
        )}
        {canCoHost && (
          <button className="btn secondary" disabled={busy} onClick={() => run('setCoHost', { on: !m.isCoHost(id) }, m.isCoHost(id) ? `${name} is no longer a co-host` : `${name} is now a co-host ⭐`)}>
            {m.isCoHost(id) ? '✖ Remove co-host' : '⭐ Make co-host'}
          </button>
        )}
        {canKick && <button className="btn link danger-text" onClick={() => setView('kick')}>Remove from group</button>}
        <button className="btn link" onClick={onClose} data-sound="back">Close</button>
      </div>
    );
  }

  return <Sheet open={open} onClose={onClose} title={self ? `${name} (you)` : name}>{body}</Sheet>;
}

// Someone the host added on their own (not into a family) gets a secret link instead of an account.
export function canShareLink(m, id) {
  const guest = m.guest(id);
  return Boolean(guest && !guest.viaFamily && (m.me.manager || guest.addedBy === m.uid));
}

// Is there anything to choose besides the wishlist? If not, tapping someone opens it directly.
export function hasMemberOptions(m, id, canAvoid) {
  const { uid, me, g } = m;
  if (id === uid) return true; // you can always change your own name
  if (canShareLink(m, id)) return true;
  const self = id === uid;
  const place = m.placement(id);
  const req = m.request(id);
  const famOpen = m.open && m.familyMode;
  return Boolean(
    (canAvoid && !self)
    || (famOpen && me.manager)
    || (famOpen && self && !place)
    || (famOpen && req && me.runsFamily(req.family))
    || (famOpen && place && !self && m.isParentOf(uid, place.family) && place.role !== 'parent')
    || (me.host && !m.guest(id) && id !== g.hostUid)
    || (m.open && me.manager && !self && id !== g.hostUid),
  );
}
