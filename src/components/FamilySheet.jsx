import { useEffect, useState } from 'react';
import { ROLE, ROLES, UNPLACED } from '../lib/groupModel.js';
import { Sheet } from './ui.jsx';
import { FamilyCounts, FamilyForm, GuestForm } from './FamilyParts.jsx';
import GuestLinkCard from './GuestLink.jsx';

// One family: who's in it, join requests, and (for its parents / the host / co-hosts) managing it.
// With no familyId it's the "new family" form.
export default function FamilySheet({ open, onClose, m, familyId, act, onMember, onToast, onHelp }) {
  const isNew = !familyId;
  const [view, setView] = useState(isNew ? 'edit' : 'view'); // view | edit | add | delete
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setView(familyId ? 'view' : 'edit'); }, [open, familyId]);

  const f = familyId ? m.family(familyId) : null;
  if (!isNew && !f) return null;
  const { uid, me } = m;
  const runs = !isNew && m.open && me.runsFamily(familyId);
  const run = async (action, data, ok) => {
    setBusy(true);
    const r = await act(action, { familyId, ...data }, ok);
    setBusy(false);
    return r;
  };

  let title = isNew ? '👪 New family' : `👪 ${f.name}`;
  let body;
  if (view === 'edit') {
    title = isNew ? '👪 New family' : `Edit ${f.name}`;
    body = (
      <FamilyForm initial={f} saveLabel={isNew ? 'Create family' : 'Save'}
        onCancel={() => (isNew ? onClose() : setView('view'))}
        onSave={async (data) => {
          const r = await act('saveFamily', { ...data, familyId: familyId || '' }, isNew ? `${data.name} family created` : 'Saved');
          if (r) (isNew ? onClose() : setView('view'));
        }} />
    );
  } else if (view === 'add') {
    // Parents add children and relatives; the host and co-hosts can also add a parent.
    const roles = (me.manager ? ROLES : ['child', 'relative']).filter((r) => m.hasRoom(familyId, r));
    title = `Add to ${f.name}`;
    body = roles.length ? (
      <GuestForm roles={roles} title="For someone without a phone. They'll get a secret link that only this family's parents can get and give them."
        onCancel={() => setView('view')}
        onSave={async ({ name, age, role }) => {
          const r = await run('addGuest', { name, age, role }, `${name} was added to ${f.name}`);
          if (r) setView('view');
        }} />
    ) : (
      <div className="stack">
        <p className="lead">{f.name} is full. {me.manager ? 'Edit the family to make room.' : 'Ask the host to make room.'}</p>
        <button className="btn link" onClick={() => setView('view')} data-sound="back">Back</button>
      </div>
    );
  } else if (view === 'delete') {
    const added = m.membersOf(familyId).filter((id) => m.guest(id)?.viaFamily);
    body = (
      <div className="stack">
        <p className="lead">
          Delete <b>{f.name}</b>? Everyone with an account moves to “{UNPLACED}”.
          {added.length > 0 && <> The {added.length} {added.length === 1 ? 'person' : 'people'} added without a phone ({added.map(m.name).join(', ')}) will be deleted.</>}
        </p>
        <button className="btn primary danger" disabled={busy} onClick={async () => { if (await run('deleteFamily', {}, `${f.name} deleted`)) onClose(); }}>Delete {f.name}</button>
        <button className="btn link" onClick={() => setView('view')} data-sound="back">Cancel</button>
      </div>
    );
  } else {
    const ids = m.sortIds(m.membersOf(familyId));
    const requests = runs ? m.requestsFor(familyId) : [];
    const mine = m.placement(uid);
    const myReq = m.request(uid);
    body = (
      <div className="stack">
        <div className="fam-sheet-counts"><FamilyCounts f={f} /></div>
        {requests.length > 0 && (
          <div className="stack tight">
            <div className="section-h">Asking to join <b>{requests.length}</b></div>
            {requests.map((r) => (
              <div key={r.id} className="request-card">
                <p><b>{m.name(r.id)}</b> as a {ROLE[r.role].label.toLowerCase()}</p>
                <div className="row-2">
                  <button className="btn secondary small" disabled={busy} onClick={() => run('answerRequest', { memberId: r.id, approve: false }, 'Request declined')}>Decline</button>
                  <button className="btn primary small" disabled={busy || !m.hasRoom(familyId, r.role, r.id)} onClick={() => run('answerRequest', { memberId: r.id, approve: true }, `${m.name(r.id)} joined ${f.name}`)}>
                    {m.hasRoom(familyId, r.role, r.id) ? 'Approve' : 'Full'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="fam-members scroll">
          {!ids.length && <p className="fine">Nobody here yet.</p>}
          {ids.map((id) => {
            const p = m.placement(id);
            const guest = m.guest(id);
            return (
              <button key={id} className="fam-member" onClick={() => onMember(id)}>
                <span>{ROLE[p.role].emoji}</span>
                <span className="fm-name">{m.name(id)}{id === uid && ' (you)'}</span>
                <span className="fm-sub">{ROLE[p.role].label}{guest?.age != null ? ` · ${guest.age}` : ''}</span>
              </button>
            );
          })}
        </div>
        {runs && m.open && <button className="btn primary" onClick={() => setView('add')}>＋ Add a child or relative/friend</button>}
        {(() => {
          // Their secret links: only this family's parents (with an account) can get them.
          const noPhone = ids.filter((id) => m.guest(id));
          if (!m.isParentOf(uid, familyId) || !noPhone.length) return null;
          return (
            <div className="stack tight">
              <div className="section-h">🔗 Secret links <b>{noPhone.length}</b></div>
              <p className="fine left">Give each one their own link. It shows who they drew once the swap starts. Only parents in this family can get these.</p>
              {noPhone.map((id) => (
                <GuestLinkCard key={id} compact code={m.g.code} id={id} name={m.name(id)} groupName={m.g.name} onToast={onToast} />
              ))}
            </div>
          );
        })()}
        <button className="btn link small" onClick={onHelp}>❓ How do family members without a phone take part?</button>
        {m.open && !mine && !me.manager && (myReq?.family === familyId
          ? <button className="btn secondary" disabled={busy} onClick={() => run('cancelRequest', {}, 'Request cancelled')}>✖ Cancel my request</button>
          : <div className="stack tight">
              <span className="field-label">Ask to join as…</span>
              <div className="role-btns">
                {ROLES.filter((r) => f[ROLE[r].room] > 0).map((r) => (
                  <button key={r} className="role-btn" disabled={busy || !m.hasRoom(familyId, r, uid)}
                    onClick={() => run('requestFamily', { role: r }, `Asked to join ${f.name}`)}>
                    {ROLE[r].emoji} {ROLE[r].label}{!m.hasRoom(familyId, r, uid) ? ' · full' : ''}
                  </button>
                ))}
              </div>
            </div>)}
        {m.open && me.manager && (
          <div className="row-2">
            <button className="btn secondary small" onClick={() => setView('edit')}>✏️ Edit</button>
            <button className="btn secondary small danger" onClick={() => setView('delete')}>🗑 Delete</button>
          </div>
        )}
        <button className="btn link" onClick={onClose} data-sound="back">Close</button>
      </div>
    );
  }

  return <Sheet open={open} onClose={onClose} title={title}>{body}</Sheet>;
}
