// Read-only helpers over a group document: roles, families and people without an account ("guests").
// The server (functions/index.js → manageGroup) enforces all of this; the UI only uses it to decide
// which options to show.

export const ROLES = ['parent', 'child', 'relative'];
export const ROLE = {
  parent: { label: 'Parent', plural: 'Parents', emoji: '🧑', room: 'parents' },
  child: { label: 'Child', plural: 'Children', emoji: '🧒', room: 'children' },
  // Stored as 'relative'; shown as Relative/Friend so friends of the family fit too.
  relative: { label: 'Relative/Friend', plural: 'Relatives/Friends', emoji: '🤝', room: 'relatives' },
};
// The list of people who aren't in a family yet. Kept neutral on purpose.
export const UNPLACED = 'Not placed yet';

export const isGuestId = (id) => typeof id === 'string' && id.startsWith('guest_');
const byName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

export function groupModel(g, names, uid) {
  const guests = g.guests || {};
  const familyOf = g.familyOf || {};
  const requests = g.familyRequests || {};
  const coHosts = g.coHostIds || [];
  const familyMode = Boolean(g.familyMode);
  const open = g.status === 'open';

  const name = (id) => guests[id]?.name || names[id] || '…';
  const isManager = (id) => id === g.hostUid || coHosts.includes(id);
  const placement = (id) => (familyMode ? familyOf[id] || null : null);
  const isParentOf = (who, fid) => familyOf[who]?.family === fid && familyOf[who]?.role === 'parent';

  const families = Object.entries(familyMode ? g.families || {} : {})
    .map(([id, f]) => {
      const used = { parent: 0, child: 0, relative: 0 };
      for (const x of Object.values(familyOf)) if (x.family === id && used[x.role] !== undefined) used[x.role]++;
      return { id, ...f, used };
    })
    .sort((a, b) => byName(a.name, b.name));
  const family = (fid) => families.find((f) => f.id === fid) || null;
  const hasRoom = (fid, role, movingId) => {
    const f = family(fid);
    if (!f) return false;
    const cur = familyOf[movingId];
    const mine = cur && cur.family === fid && cur.role === role ? 1 : 0;
    return f.used[role] - mine < (f[ROLE[role].room] || 0);
  };

  const me = {
    manager: isManager(uid),
    host: uid === g.hostUid,
    // Can I answer this family's join requests / add children and relatives to it?
    runsFamily: (fid) => isManager(uid) || isParentOf(uid, fid),
    // Can I keep this guest's wishlist (they have no account to do it themselves)?
    keepsGuest: (id) => {
      const guest = guests[id];
      if (!guest) return false;
      const f = familyOf[id]?.family;
      return isManager(uid) || guest.addedBy === uid || Boolean(f && isParentOf(uid, f));
    },
  };

  return {
    g, uid, open, familyMode, families, family, hasRoom, name, isManager, isParentOf, placement, me,
    guest: (id) => guests[id] || null,
    isCoHost: (id) => coHosts.includes(id),
    request: (id) => (familyMode ? requests[id] || null : null),
    requestsFor: (fid) => Object.entries(requests).filter(([, r]) => r.family === fid).map(([id, r]) => ({ id, ...r })),
    membersOf: (fid) => g.memberIds.filter((id) => familyOf[id]?.family === fid),
    sortIds: (ids) => [...ids].sort((a, b) => byName(name(a), name(b))),
  };
}
