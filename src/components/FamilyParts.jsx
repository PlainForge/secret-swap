import { useEffect, useRef, useState } from 'react';
import { ROLE, ROLES } from '../lib/groupModel.js';
import { Field, Spinner, Stepper } from './ui.jsx';

// "2/3" style room counts for a family, e.g. 🧑 1/2 · 🧒 0/3
export function FamilyCounts({ f }) {
  return (
    <span className="fam-counts">
      {ROLES.filter((r) => f[ROLE[r].room] > 0).map((r) => (
        <span key={r} title={ROLE[r].plural}>{ROLE[r].emoji} {f.used[r]}/{f[ROLE[r].room]}</span>
      ))}
    </span>
  );
}

// Every family with a button for each role that has room. Used to move someone, or to ask to join.
export function FamilyPicker({ m, memberId, roles = ROLES, onPick, busy }) {
  if (!m.families.length) return <p className="fine">No families yet. The host or a co-host can make one.</p>;
  const cur = m.placement(memberId);
  return (
    <div className="fam-pick scroll">
      {m.families.map((f) => {
        const offered = roles.filter((r) => f[ROLE[r].room] > 0);
        return (
          <div key={f.id} className="fam-pick-card">
            <div className="fam-pick-h"><b>👪 {f.name}</b><FamilyCounts f={f} /></div>
            <div className="role-btns">
              {!offered.length && <span className="fine">No room for that here.</span>}
              {offered.map((r) => {
                const here = cur?.family === f.id && cur?.role === r;
                return (
                  <button key={r} type="button" className={`role-btn ${here ? 'on' : ''}`} disabled={busy || here || !m.hasRoom(f.id, r, memberId)}
                    onClick={() => onPick(f.id, r)}>
                    {ROLE[r].emoji} {ROLE[r].label}{here ? ' ✓' : !m.hasRoom(f.id, r, memberId) ? ' · full' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Create or edit a family: its name and how many parents / children / relatives it has room for.
export function FamilyForm({ initial, onSave, onCancel, saveLabel = 'Create family' }) {
  const [name, setName] = useState(initial?.name || '');
  const [parents, setParents] = useState(initial?.parents ?? 2);
  const [children, setChildren] = useState(initial?.children ?? 2);
  const [relatives, setRelatives] = useState(initial?.relatives ?? 0);
  const [busy, setBusy] = useState(false);
  const total = parents + children + relatives;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    await onSave({ name: name.trim(), parents, children, relatives });
    setBusy(false);
  };
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field label="Family name">
        <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="The Garcias" enterKeyHint="done" />
      </Field>
      <Stepper label="Parents" value={parents} onChange={setParents} max={10} />
      <Stepper label="Children" value={children} onChange={setChildren} max={20} />
      <Stepper label="Relatives/Friends" hint="optional" value={relatives} onChange={setRelatives} max={20} />
      <p className="fine">Room for {total} {total === 1 ? 'person' : 'people'} in this family.</p>
      <button className="btn primary" type="submit" disabled={busy || !name.trim() || total < 1}>{busy ? <Spinner /> : saveLabel}</button>
      <button className="btn link" type="button" onClick={onCancel} data-sound="back">Cancel</button>
    </form>
  );
}

// Add someone who has no phone or account. With `roles`, they also pick a role in the family.
export function GuestForm({ roles, onSave, onCancel, title }) {
  const [role, setRole] = useState(roles?.[0] || null);
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const ageOk = age === '' || (/^\d{1,3}$/.test(age) && +age <= 120);
  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !ageOk) return;
    setBusy(true);
    await onSave({ name: name.trim(), age: age === '' ? null : +age, role });
    setBusy(false);
  };
  return (
    <form className="stack" onSubmit={submit} noValidate>
      {title && <p className="lead center">{title}</p>}
      {roles && roles.length > 1 && (
        <div className="seg-pills" role="radiogroup" aria-label="Who are they?">
          {roles.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={role === r} className={`role-btn ${role === r ? 'on' : ''}`} onClick={() => setRole(r)}>
              {ROLE[r].emoji} {ROLE[r].label}
            </button>
          ))}
        </div>
      )}
      <Field label="Name">
        <input ref={ref} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} placeholder="Their name" enterKeyHint="next" autoComplete="off" />
      </Field>
      <Field label="Age" hint="optional — shown instead of a phone number">
        <input value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" pattern="[0-9]*" placeholder="e.g. 8" enterKeyHint="done" />
      </Field>
      {!ageOk && <p className="error">Age must be 0–120.</p>}
      <button className="btn primary" type="submit" disabled={busy || !name.trim() || !ageOk}>{busy ? <Spinner /> : 'Add ✨'}</button>
      <button className="btn link" type="button" onClick={onCancel} data-sound="back">Cancel</button>
    </form>
  );
}
