import { useEffect, useState } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, auth, api, errMsg } from '../lib/firebase.js';
import { play } from '../lib/sound.js';
import { prettyPhone } from '../lib/phone.js';
import { theme } from '../lib/theme.js';
import { groupModel, ROLE, UNPLACED } from '../lib/groupModel.js';
import { useProfiles } from './useProfiles.js';
import { Screen, Sheet, Spinner, Tabs, Toast } from './ui.jsx';
import MemberSheet, { hasMemberOptions } from './MemberSheet.jsx';
import FamilySheet from './FamilySheet.jsx';
import HostLinksSheet from './HostLinksSheet.jsx';
import { FamilyCounts, GuestForm } from './FamilyParts.jsx';
import InviteSheet from './InviteSheet.jsx';
import PushButton from './PushButton.jsx';
import WishlistSheet, { WishlistPanel } from './WishlistSheet.jsx';
import { prefetchWishlist, useWishlist } from '../lib/wishlists.js';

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
  const [avoid, setAvoid] = useState([]); // uids I don't want to draw (private to me)
  const [check, setCheck] = useState(null); // host's pre-start check result
  const [memberSearch, setMemberSearch] = useState('');
  const [tab, setTab] = useState('people'); // people | wishlist | manage
  // uid -> phone number. Remembered on this device so the list shows numbers instantly, then refreshed.
  const [phones, setPhones] = useState(() => { try { return JSON.parse(localStorage.getItem(`ss-phones-${code}`)) || {}; } catch { return {}; } });
  const [picked, setPicked] = useState(null); // { id, name } of the member whose menu or wishlist is open
  const [famId, setFamId] = useState(null); // family whose sheet is open (null = new family)
  const names = useProfiles(g?.memberIds);
  const isHost = g?.hostUid === uid;
  const swapped = g?.status === 'swapped';

  useEffect(() => onSnapshot(doc(db, 'groups', code), (s) => setG(s.exists() ? s.data() : null), () => setG(null)), [code]);
  useEffect(() => {
    if (!g?.allowExclusions || swapped) return;
    return onSnapshot(doc(db, 'groups', code, 'exclusions', uid), (s) => setAvoid(s.data()?.avoid || []), () => {});
  }, [g?.allowExclusions, swapped, code, uid]);
  useEffect(() => {
    if (!swapped) return;
    return onSnapshot(doc(db, 'groups', code, 'assignments', uid), (s) => setPick(s.data() || null), () => {});
  }, [swapped, code, uid]);
  useEffect(() => {
    if (isHost && g?.hasPassword && !password) api.getGroupPassword({ code }).then((r) => setPassword(r.password)).catch(() => {});
  }, [isHost, g?.hasPassword]); // eslint-disable-line
  const isMember = !!g?.memberIds?.includes(uid);
  // Refetch when the member list changes so new members' numbers show up too.
  const memberKey = isMember ? g.memberIds.join(',') : '';
  useEffect(() => {
    if (!memberKey) return;
    let live = true;
    api.groupPhones({ code }).then((r) => {
      if (!live) return;
      setPhones(r.phones || {});
      try { localStorage.setItem(`ss-phones-${code}`, JSON.stringify(r.phones || {})); } catch { /* storage full or off */ }
    }).catch(() => {});
    return () => { live = false; };
  }, [memberKey, code]);
  const myName = names[uid];
  useEffect(() => {
    if (isHost && myName && g?.hostName && g.hostName !== myName) api.syncMyName().catch(() => {});
  }, [isHost, myName, g?.hostName]);
  const myWishes = useWishlist(isMember ? code : null, uid).items;
  // Start loading the wishlists you're most likely to open, before you tap.
  useEffect(() => { if (isMember) prefetchWishlist(code, uid); }, [isMember, code, uid]);
  useEffect(() => { if (pick?.receiverUid) prefetchWishlist(code, pick.receiverUid); }, [pick?.receiverUid, code]);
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
  // Host / co-host / parent actions all go through the server, which checks who may do what.
  const act = async (action, data = {}, ok) => {
    try {
      const r = await api.manageGroup({ code, action, ...data });
      if (ok) setToast(ok);
      play('success');
      return r || {};
    } catch (ex) { setToast(errMsg(ex)); play('error'); return null; }
  };
  const toggleLock = () => act('setLock', { on: !g.locked }, g.locked ? 'Group unlocked' : 'Group locked');
  const toggleAvoids = () => act('setAvoids', { on: !g.allowExclusions }, g.allowExclusions ? 'Avoids off' : 'Avoids on');
  const toggleFamilies = () => (g.familyMode ? setSheet('familyOff') : act('setFamilyMode', { on: true }, 'Family mode on 👪'));
  const toggleAvoid = async (id, name) => {
    const others = g.memberIds.filter((m) => m !== uid);
    const current = avoid.filter((a) => others.includes(a));
    const on = current.includes(id);
    if (!on && current.length >= others.length - 1) {
      setToast('Leave at least one person you could get'); play('error'); return;
    }
    const next = on ? current.filter((a) => a !== id) : [...current, id];
    setAvoid(next); // instant feedback; the snapshot confirms it
    try {
      await setDoc(doc(db, 'groups', code, 'exclusions', uid), { avoid: next, updatedAt: serverTimestamp() });
      setToast(on ? `You might get ${name} again` : `You won't get ${name}`);
    } catch (ex) { setAvoid(current); setToast(errMsg(ex)); play('error'); }
  };
  const openStart = async () => {
    setSheet('start'); setErr(''); setCheck({ loading: true });
    try { setCheck(await api.checkSwap({ code })); }
    catch (ex) { setCheck({ ok: false, message: errMsg(ex) }); }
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

  const m = groupModel(g, names, uid);
  const hostName = names[g.hostUid] || g.hostName; // live profile name, so renames show at once
  const manager = m.me.manager;
  const q = memberSearch.trim().toLowerCase();
  const matches = (id) => !q || m.name(id).toLowerCase().includes(q);
  const canAvoid = g.allowExclusions && !swapped;
  const avoiding = avoid.filter((a) => g.memberIds.includes(a) && a !== uid);

  const openWishlist = (id, name) => {
    if (id === uid) { setSheet(null); setTab('wishlist'); return; } // your own list has its own tab
    setPicked({ id, name: name || m.name(id) }); setSheet('wishlist');
  };
  const openMember = (id) => {
    if (hasMemberOptions(m, id, canAvoid)) { setPicked({ id, name: m.name(id) }); setSheet('member'); }
    else openWishlist(id); // nothing else to choose, so go straight to their list
  };
  const openFamily = (id) => { setFamId(id); setSheet('family'); };

  const row = (id, i) => {
    const me = id === uid;
    const off = canAvoid && !me && avoiding.includes(id);
    const guest = m.guest(id);
    const place = m.placement(id);
    const req = m.request(id);
    const name = m.name(id);
    return (
      <button key={id} className={`member-row rise ${me ? 'me' : ''} ${off ? 'avoided' : ''}`}
        style={{ animationDelay: `${Math.min(i, 12) * 0.03}s` }} onClick={() => openMember(id)}
        onPointerDown={() => prefetchWishlist(code, id)}
        aria-label={`${name}${me ? ' (you)' : ''}${off ? ' (avoided)' : ''}`}>
        <span className={`avatar ${guest ? 'guest' : ''}`} aria-hidden="true">{off ? '🚫' : [...name][0]?.toUpperCase()}</span>
        <span className="mr-main">
          <span className="mr-name">
            <span className="mr-text">{name}</span>
            {id === g.hostUid && <span className="mr-tag">👑 Host</span>}
            {m.isCoHost(id) && <span className="mr-tag">⭐ Co-host</span>}
            {place && <span className="mr-tag role">{ROLE[place.role].emoji} {ROLE[place.role].label}</span>}
            {me && <span className="mr-tag">You</span>}
          </span>
          <span className="mr-phone">
            {guest ? (guest.age != null ? `Age ${guest.age}` : 'No phone') : phones[id] ? prettyPhone(phones[id]) : '—'}
            {req && (me || m.me.runsFamily(req.family)) && <span className="mr-req"> · {me ? 'Asked to join' : 'Wants to join'} {m.family(req.family)?.name}</span>}
          </span>
        </span>
        <span className="mr-chev" aria-hidden="true">›</span>
      </button>
    );
  };

  // With family mode on, the list is grouped by family, then everyone not in one yet.
  let listBody;
  let n = 0;
  if (m.familyMode) {
    const placed = new Set();
    const blocks = m.families.map((f) => {
      const ids = m.sortIds(m.membersOf(f.id));
      ids.forEach((id) => placed.add(id));
      const shown = f.name.toLowerCase().includes(q) ? ids : ids.filter(matches);
      if (q && !shown.length && !f.name.toLowerCase().includes(q)) return null;
      const asking = m.me.runsFamily(f.id) ? m.requestsFor(f.id).length : 0;
      return (
        <div key={f.id} className="fam-block">
          <button className="fam-head" onClick={() => openFamily(f.id)}>
            <span className="fam-name">👪 {f.name}</span>
            {asking > 0 && <span className="mr-tag req">{asking} asking</span>}
            <FamilyCounts f={f} />
            <span className="mr-chev" aria-hidden="true">›</span>
          </button>
          {shown.map((id) => row(id, n++))}
          {!ids.length && <p className="fine fam-empty">Nobody here yet</p>}
        </div>
      );
    });
    const rest = m.sortIds(g.memberIds.filter((id) => !placed.has(id) && matches(id)));
    listBody = (
      <>
        {blocks}
        {(rest.length > 0 || !q) && (
          <div className="fam-block">
            <div className="fam-head plain"><span className="fam-name">{UNPLACED}</span><span className="fam-counts">{rest.length}</span></div>
            {rest.map((id) => row(id, n++))}
            {!rest.length && <p className="fine fam-empty">Everyone has a family 🎉</p>}
          </div>
        )}
        {q && !blocks.some(Boolean) && !rest.length && <p className="fine members-empty">Nobody matches “{memberSearch.trim()}”.</p>}
      </>
    );
  } else {
    const ids = m.sortIds(g.memberIds.filter(matches));
    listBody = ids.length ? ids.map(row) : <p className="fine members-empty">Nobody matches “{memberSearch.trim()}”.</p>;
  }

  const asking = m.familyMode ? m.families.reduce((n, f) => n + (m.me.runsFamily(f.id) ? m.requestsFor(f.id).length : 0), 0) : 0;
  const tabs = [
    { id: 'people', label: <>👥 People{asking ? <span className="tab-badge">{asking}</span> : null}</> },
    { id: 'wishlist', label: <>📝 Wishlist{myWishes?.length ? <b>{myWishes.length}</b> : null}</> },
    ...(manager && !swapped ? [{ id: 'manage', label: <>⚙️ Manage</> }] : []),
  ];

  const current = tabs.some((t) => t.id === tab) ? tab : 'people';
  const status = swapped ? { cls: 'good', text: '🎁 Swapped' } : g.locked ? { cls: 'warn', text: '🔒 Locked' } : { cls: '', text: '🔓 Open to join' };

  const footer = swapped ? null : isHost ? (
    <button className="btn primary" onClick={openStart}>{theme.gift} Start the swap</button>
  ) : (
    <p className="waiting"><span className="dot-pulse" /> Waiting for {hostName} to start the swap…</p>
  );

  return (
    <Screen
      title={g.name}
      onBack={() => go({ name: 'groups' })}
      right={isHost && swapped && g.memberIds.some((id) => m.guest(id)) ? (
        // Host only (not co-hosts): every secret link, behind a fresh phone code.
        <button className="icon-btn links-btn" onClick={() => setSheet('hostLinks')} aria-label="Everyone's secret links">🔗</button>
      ) : <span className={`pill ${g.locked ? 'warn' : ''}`} title={g.locked ? 'Locked' : 'Open'}>{g.locked ? '🔒' : '🔓'}</span>}
      className="group"
      footer={footer}
    >
      {swapped ? (
        <div className={`reveal card ${revealed ? 'open' : ''}`}>
          <p className="reveal-label">Your secret giftee</p>
          {revealed && pick ? (
            <>
              <div className="reveal-name pop-in">{pick.receiverName}</div>
              {g.memberIds.includes(pick.receiverUid) && (
                <button className="btn secondary small" onClick={() => openWishlist(pick.receiverUid, pick.receiverName)}>📝 See their wishlist</button>
              )}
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
        <div className="card group-info">
          <div className="gi-top">
            <div className="gi-meta">
              <span className="gi-host">👑 Hosted by <b>{hostName}</b></span>
              <span className="gi-sub">{g.memberCount}{g.maxUsers ? ` / ${g.maxUsers}` : ''} {g.memberCount === 1 ? 'member' : 'members'}{m.isCoHost(uid) ? ' · ⭐ You\'re a co-host' : ''}</span>
            </div>
            <span className={`pill ${status.cls}`}>{status.text}</span>
          </div>
          {g.description && <p className="gp-desc">{g.description}</p>}
          <div className="gi-code-row">
            <button className="gi-code" onClick={copyCode} aria-label={`Copy code ${code}`}>
              <span className="gi-code-label">Code</span>
              <span className="gi-code-val">{code}</span>
              <span className="gi-code-copy">⧉</span>
            </button>
            <button className="btn secondary small gi-share" onClick={share}>Share ↗</button>
          </div>
          {isHost && g.hasPassword && (
            <button className="btn link small" onClick={() => setShowPw(!showPw)}>
              🔐 Password: {showPw ? password || '…' : '••••'}
            </button>
          )}
        </div>
      )}
      {(() => {
        // Parents: a nudge to give each family member without a phone their secret link.
        const fam = m.placement(uid);
        if (!fam || !m.isParentOf(uid, fam.family)) return null;
        const noPhone = m.membersOf(fam.family).filter((id) => m.guest(id));
        if (!noPhone.length) return null;
        return (
          <div className="card family-links">
            <p>
              🔗 <b>{noPhone.length === 1 ? `${m.name(noPhone[0])} doesn't` : `${noPhone.length} people in your family don't`} have a phone.</b>{' '}
              {swapped ? 'Give them their secret link so they can see who they drew.' : 'Each gets a secret link to see who they draw.'}
            </p>
            <div className="row-2">
              <button className="btn secondary small" onClick={() => go({ name: 'help' })}>❓ How it works</button>
              <button className="btn primary small" onClick={() => openFamily(fam.family)}>Get their links</button>
            </div>
          </div>
        );
      })()}
      {!swapped && !isHost && <PushButton />}

      <Tabs tabs={tabs} value={current} onChange={setTab} />

      {current === 'people' && (
        <section className="panel" key="people">
          <input className="search" type="search" value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)}
            placeholder={`🔍 Search ${g.memberCount} ${g.memberCount === 1 ? 'person' : 'people'}`} aria-label="Search members" enterKeyHint="search" />
          <p className="hint">
            {m.familyMode && !swapped && <>👪 Family members never draw each other. Tap a family to see it or ask to join.{' '}
              <button className="inline-link" onClick={() => go({ name: 'help' })}>Family without a phone?</button><br /></>}
            {canAvoid ? <>Tap someone to see their wishlist or avoid them (only you see who you avoid).{avoiding.length > 0 && <b> Avoiding {avoiding.length}.</b>}</> : 'Tap someone to see their wishlist.'}
          </p>
          <div className="member-list">{listBody}</div>
        </section>
      )}

      {current === 'wishlist' && (
        <section className="panel" key="wishlist">
          <WishlistPanel code={code} ownerUid={uid} ownerName={m.name(uid)} editable mine />
        </section>
      )}

      {current === 'manage' && (
        <section className="panel manage" key="manage">
          <h3 className="panel-title">Group settings</h3>
          <label className="toggle-row">
            <span><b>🔒 Lock the group</b><em>Nobody new can join with the code.</em></span>
            <input type="checkbox" className="switch" checked={!!g.locked} onChange={toggleLock} />
          </label>
          <label className="toggle-row">
            <span><b>🚫 Let people avoid others</b><em>Members can pick people they'd rather not draw. Only they can see it.</em></span>
            <input type="checkbox" className="switch" checked={!!g.allowExclusions} onChange={toggleAvoids} />
          </label>
          <label className="toggle-row">
            <span><b>👪 Family mode</b><em>Put people into families. Family members never draw each other.</em></span>
            <input type="checkbox" className="switch" checked={!!g.familyMode} onChange={toggleFamilies} />
          </label>

          <h3 className="panel-title">Add people</h3>
          {isHost && <button className="btn secondary" onClick={() => setSheet('invite')}>✉️ Invite by text</button>}
          <button className="btn secondary" onClick={() => setSheet('addGuest')}>＋ Add someone without a phone</button>
          {m.familyMode && <button className="btn secondary" onClick={() => openFamily(null)}>👪 Create a family</button>}
          <p className="fine">To make someone a co-host, move them to a family or remove them, tap their name in People.</p>
        </section>
      )}

      {isHost && swapped && (
        <HostLinksSheet open={sheet === 'hostLinks'} onClose={() => setSheet(null)} code={code} groupName={g.name} onToast={setToast} />
      )}

      <InviteSheet open={sheet === 'invite'} onClose={() => setSheet(null)} code={code} />

      <WishlistSheet open={sheet === 'wishlist'} onClose={() => setSheet(null)} code={code}
        ownerUid={picked?.id} ownerName={picked?.name} mine={picked?.id === uid}
        editable={picked?.id === uid || (!!picked && m.me.keepsGuest(picked.id))} />

      <MemberSheet open={sheet === 'member'} onClose={() => setSheet(null)} m={m} id={picked?.id} act={act}
        onWishlist={openWishlist} canAvoid={canAvoid} avoided={!!picked && avoiding.includes(picked.id)}
        onToggleAvoid={toggleAvoid} onToast={setToast} />

      <FamilySheet open={sheet === 'family'} onClose={() => setSheet(null)} m={m} familyId={famId} act={act}
        onMember={openMember} onToast={setToast} onHelp={() => { setSheet(null); go({ name: 'help' }); }} />

      <Sheet open={sheet === 'addGuest'} onClose={() => setSheet(null)} title="Add someone">
        <GuestForm title="For someone without a phone or an account. You'll get a secret link to send them: it shows who they drew, and you won't see it."
          onCancel={() => setSheet(null)}
          onSave={async ({ name, age }) => {
            const r = await act('addGuest', { name, age }, `${name} was added`);
            if (r?.memberId) { setPicked({ id: r.memberId, name }); setSheet('member'); } // straight to their link
          }} />
      </Sheet>

      <Sheet open={sheet === 'familyOff'} onClose={() => setSheet(null)} title="Turn off family mode?">
        <div className="stack">
          <div className="check bad">
            ⚠️ Every family will be deleted and nothing will be saved. Everyone who was added to a family
            without a phone ({g.memberIds.filter((id) => m.guest(id)?.viaFamily).length}) will be deleted too, with their wishlists.
          </div>
          <p className="fine">People with an account stay in the group.</p>
          <button className="btn primary danger" onClick={async () => { if (await act('setFamilyMode', { on: false }, 'Family mode off')) setSheet(null); }}>
            Turn off and delete families
          </button>
          <button className="btn link" onClick={() => setSheet(null)} data-sound="back">Keep families</button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'start'} onClose={() => setSheet(null)} title="Start the swap?">
        <div className="stack">
          <p className="lead">
            Everyone in <b>{g.name}</b> ({g.memberCount}) gets a secret person to gift. The group will lock and
            this can't be undone. Even you won't see who got who!
          </p>
          <div className={`check ${check?.loading ? '' : check?.ok ? 'good' : 'bad'}`}>
            {check?.loading ? <><Spinner /> Checking everyone can be matched…</>
              : check?.ok ? <>✅ Everyone can be matched{[
                check.familiesApart ? 'nobody gets their own family' : '',
                check.avoiders ? `${check.avoiders} member${check.avoiders === 1 ? "'s" : "s'"} avoids respected` : '',
              ].filter(Boolean).map((t) => `, ${t}`).join('')}.</>
              : <>⚠️ {check?.message || "Can't start yet."}</>}
          </div>
          {err && <p className="error shake">{err}</p>}
          <button className="btn primary" disabled={busy || !check?.ok} onClick={startSwap} data-sound="none">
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

      <Toast text={toast} />
    </Screen>
  );
}
