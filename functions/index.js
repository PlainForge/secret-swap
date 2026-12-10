import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { randomInt, timingSafeEqual } from 'node:crypto';
import { findAssignment, diagnose } from './assign.js';

initializeApp();
setGlobalOptions({ maxInstances: 10 });
const db = getFirestore();

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PHONE_RE = /^\+[1-9]\d{7,14}$/;
const appUrl = () => (process.env.APP_URL || 'https://secret-swap.web.app').replace(/\/$/, '');

// ---------- helpers ----------
function requireAuth(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Please log in first.');
  return req.auth.uid;
}
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const normCode = (c) => str(c, 12).toUpperCase().replace(/[^A-Z0-9]/g, '');

function makeCode(len = 6) {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

function samePassword(a, b) {
  const x = Buffer.from(a || '');
  const y = Buffer.from(b || '');
  return x.length === y.length && timingSafeEqual(x, y);
}

function smsEnabled() {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM);
}

async function sendSms(to, body) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: process.env.TWILIO_FROM, Body: body }),
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}: ${await res.text()}`);
}

// Push notifications through Firebase Cloud Messaging to every device each user turned alerts on for.
// `build(uid)` returns { title, body, url, tag }. All values must be strings.
const DEAD_TOKEN = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);
async function pushToUsers(uids, build) {
  const snaps = await Promise.all(uids.map((uid) => db.collection('users').doc(uid).collection('pushTokens').get()));
  const messages = [];
  const refs = [];
  snaps.forEach((snap, i) => snap.docs.forEach((d) => {
    messages.push({
      token: d.id,
      data: build(uids[i]),
      webpush: { headers: { Urgency: 'high', TTL: String(60 * 60 * 24 * 3) } },
    });
    refs.push(d.ref);
  }));

  let sent = 0;
  if (!messages.length) return sent;
  // Loaded only when there's something to send: keeps every function's cold start shorter.
  const { getMessaging } = await import('firebase-admin/messaging');
  for (let i = 0; i < messages.length; i += 500) {
    const res = await getMessaging().sendEach(messages.slice(i, i + 500));
    res.responses.forEach((r, j) => {
      if (r.success) sent++;
      else if (DEAD_TOKEN.has(r.error?.code)) refs[i + j].delete().catch(() => {}); // device uninstalled / unsubscribed
      else logger.warn('push failed', r.error?.code, r.error?.message);
    });
  }
  return sent;
}

async function loadHostGroup(uid, code) {
  const ref = db.collection('groups').doc(code);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Group not found.');
  const g = snap.data();
  if (g.hostUid !== uid) throw new HttpsError('permission-denied', 'Only the host can do that.');
  return { ref, g };
}

// ---------- createGroup ----------
export const createGroup = onCall(async (req) => {
  const uid = requireAuth(req);
  const d = req.data || {};
  const hostName = str(d.hostName, 30);
  const name = str(d.name, 40);
  const description = str(d.description, 140);
  const password = str(d.password, 30);
  let maxUsers = d.maxUsers ? parseInt(d.maxUsers, 10) : null;
  if (!hostName || !name) throw new HttpsError('invalid-argument', 'Host name and group name are required.');
  if (maxUsers !== null && (!Number.isFinite(maxUsers) || maxUsers < 3 || maxUsers > 200)) {
    throw new HttpsError('invalid-argument', 'Max users must be between 3 and 200.');
  }

  for (let attempt = 0; attempt < 6; attempt++) {
    const code = makeCode();
    const ref = db.collection('groups').doc(code);
    try {
      await db.runTransaction(async (tx) => {
        if ((await tx.get(ref)).exists) throw new Error('collision');
        tx.create(ref, {
          code, name, description, hostName, hostUid: uid,
          maxUsers, hasPassword: Boolean(password),
          allowExclusions: d.allowExclusions === true,
          locked: false, status: 'open',
          memberIds: [uid], memberCount: 1,
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(db.collection('groupSecrets').doc(code), { password });
      });
      return { code };
    } catch (e) {
      if (e.message !== 'collision') throw e;
    }
  }
  throw new HttpsError('internal', 'Could not create a group code, please try again.');
});

// ---------- joinGroup ----------
export const joinGroup = onCall(async (req) => {
  const uid = requireAuth(req);
  const code = normCode(req.data?.code);
  const password = str(req.data?.password, 30);
  if (!code) throw new HttpsError('invalid-argument', 'Enter a group code.');
  const ref = db.collection('groups').doc(code);
  const secretRef = db.collection('groupSecrets').doc(code);
  const phone = req.auth.token.phone_number;

  return db.runTransaction(async (tx) => {
    const inviteRef = phone ? ref.collection('invites').doc(phone) : null;
    const [snap, secret, inv] = await Promise.all([
      tx.get(ref), tx.get(secretRef), inviteRef ? tx.get(inviteRef) : Promise.resolve(null),
    ]);
    if (!snap.exists) throw new HttpsError('not-found', 'No group with that code.');
    const g = snap.data();
    if (g.memberIds.includes(uid)) return { code, already: true };
    if (g.status !== 'open') throw new HttpsError('failed-precondition', 'This swap has already started.');
    if (g.locked) throw new HttpsError('failed-precondition', 'This group is locked by the host.');
    if (g.maxUsers && g.memberCount >= g.maxUsers) throw new HttpsError('resource-exhausted', 'This group is full.');
    if (g.hasPassword) {
      if (!password) throw new HttpsError('permission-denied', 'PASSWORD_REQUIRED');
      if (!samePassword(password, secret.data()?.password)) throw new HttpsError('permission-denied', 'Wrong password.');
    }
    tx.update(ref, { memberIds: FieldValue.arrayUnion(uid), memberCount: FieldValue.increment(1) });
    if (inv?.exists) tx.update(inviteRef, { joined: true });
    return { code };
  });
});

// ---------- manageGroup: co-hosts, kicking, modes, families, people without a phone ----------
// Everything that changes who is in the group, or how it is organised, goes through here so the
// permission checks live in one place. The group document holds:
//   coHostIds: [uid]                      co-hosts (picked by the host) can kick and change modes
//   familyMode: bool
//   families: { fid: { name, parents, children, relatives } }   the numbers are the room for each role
//   familyOf: { memberId: { family: fid, role: 'parent'|'child'|'relative' } }
//   familyRequests: { uid: { family: fid, role, at } }
//   guests: { guestId: { name, age, addedBy, viaFamily } }       members without an account; they are
//           in memberIds like everyone else, so they show in the list and take part in the swap.
const ROLES = ['parent', 'child', 'relative'];
const ROOM = { parent: 'parents', child: 'children', relative: 'relatives' };
const ROLE_NAME = { parent: 'parent', child: 'child', relative: 'relative/friend' };
const ROLE_PLURAL = { parent: 'parents', child: 'children', relative: 'relatives/friends' };
const fail = (code, msg) => { throw new HttpsError(code, msg); };
const isGuestId = (id) => typeof id === 'string' && id.startsWith('guest_');
const isManager = (g, uid) => uid === g.hostUid || (g.coHostIds || []).includes(uid);
function newGuestId() {
  let s = 'guest_';
  for (let i = 0; i < 20; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[randomInt(36)];
  return s;
}
function count(v, min, max, label) {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail('invalid-argument', `${label} must be between ${min} and ${max}.`);
  return n;
}

// Who may get the secret link of someone without a phone (it shows who they drew):
//  - in a family: only that family's parents who have an account. Not the host or co-hosts.
//  - not in a family: the host, co-hosts, or whoever added them.
// Nobody can read their result in the app: only the server can, for whoever opens the link.
function canGetGuestLink(g, uid, id) {
  const guest = g.guests?.[id];
  if (!guest) return false;
  const fam = g.familyMode ? g.familyOf?.[id]?.family : null;
  if (fam) return !isGuestId(uid) && g.familyOf?.[uid]?.family === fam && g.familyOf[uid].role === 'parent';
  return isManager(g, uid) || guest.addedBy === uid;
}

export const manageGroup = onCall(async (req) => {
  const uid = requireAuth(req);
  const d = req.data || {};
  const ref = db.collection('groups').doc(normCode(d.code));
  let removed = [];

  const result = await db.runTransaction(async (tx) => {
    removed = [];
    const snap = await tx.get(ref);
    if (!snap.exists) fail('not-found', 'Group not found.');
    const g = snap.data();
    if (!g.memberIds.includes(uid)) fail('permission-denied', 'You are not in this group.');

    // Working copy; written back as a whole at the end.
    const s = {
      memberIds: [...g.memberIds],
      coHostIds: [...(g.coHostIds || [])],
      families: { ...(g.families || {}) },
      familyOf: { ...(g.familyOf || {}) },
      familyRequests: { ...(g.familyRequests || {}) },
      guests: { ...(g.guests || {}) },
      locked: Boolean(g.locked),
      allowExclusions: Boolean(g.allowExclusions),
      familyMode: Boolean(g.familyMode),
    };
    const manager = isManager(g, uid);
    const needManager = () => { if (!manager) fail('permission-denied', 'Only the host or a co-host can do that.'); };
    const needOpen = () => { if (g.status !== 'open') fail('failed-precondition', 'The swap already started.'); };
    const needFamilies = () => { if (!s.familyMode) fail('failed-precondition', 'Family mode is off.'); };
    const isParentOf = (who, fid) => s.familyOf[who]?.family === fid && s.familyOf[who]?.role === 'parent';
    const family = (fid) => s.families[fid] || fail('not-found', 'That family no longer exists.');
    const member = (id) => { if (!s.memberIds.includes(id)) fail('not-found', "That person isn't in this group anymore."); return id; };
    const drop = (id) => {
      s.memberIds = s.memberIds.filter((x) => x !== id);
      s.coHostIds = s.coHostIds.filter((x) => x !== id);
      delete s.familyOf[id]; delete s.familyRequests[id]; delete s.guests[id];
      removed.push(id);
    };
    const checkRoom = (fid, role, id) => {
      const f = family(fid);
      if (!ROLES.includes(role)) fail('invalid-argument', 'Pick parent, child or relative/friend.');
      const taken = Object.entries(s.familyOf).filter(([m, x]) => m !== id && x.family === fid && x.role === role).length;
      if (taken >= (f[ROOM[role]] || 0)) {
        fail('resource-exhausted', `${f.name} has no room for another ${ROLE_NAME[role]}.`);
      }
    };
    const readFamily = () => {
      const name = str(d.name, 30);
      if (!name) fail('invalid-argument', 'Give the family a name.');
      const f = {
        name,
        parents: count(d.parents, 0, 10, 'Parents'),
        children: count(d.children, 0, 20, 'Children'),
        relatives: count(d.relatives, 0, 20, 'Relatives/friends'),
      };
      if (f.parents + f.children + f.relatives < 1) fail('invalid-argument', 'A family needs room for at least one person.');
      return f;
    };
    let out = {};

    switch (d.action) {
      case 'setLock': needManager(); s.locked = d.on === true; break;
      case 'setAvoids': needManager(); needOpen(); s.allowExclusions = d.on === true; break;

      case 'setFamilyMode': {
        needManager(); needOpen();
        if (d.on === true) { s.familyMode = true; break; }
        // Turning it off forgets every family, and deletes everyone who was added into a family.
        for (const [id, guest] of Object.entries(s.guests)) if (guest.viaFamily) drop(id);
        s.families = {}; s.familyOf = {}; s.familyRequests = {}; s.familyMode = false;
        break;
      }

      case 'setCoHost': {
        if (uid !== g.hostUid) fail('permission-denied', 'Only the host can pick co-hosts.');
        const id = member(str(d.memberId, 128));
        if (id === g.hostUid || isGuestId(id)) fail('invalid-argument', "They can't be a co-host.");
        s.coHostIds = s.coHostIds.filter((x) => x !== id);
        if (d.on === true) s.coHostIds.push(id);
        break;
      }

      case 'removeMember': {
        needManager(); needOpen();
        const id = member(str(d.memberId, 128));
        if (id === uid) fail('invalid-argument', "You can't remove yourself.");
        if (id === g.hostUid) fail('permission-denied', "The host can't be removed.");
        if (s.coHostIds.includes(id) && uid !== g.hostUid) fail('permission-denied', 'Only the host can remove a co-host.');
        drop(id);
        break;
      }

      case 'saveFamily': {
        needManager(); needOpen(); needFamilies();
        const f = readFamily();
        let fid = str(d.familyId, 40);
        if (fid) {
          family(fid);
          for (const role of ROLES) {
            const used = Object.values(s.familyOf).filter((x) => x.family === fid && x.role === role).length;
            if (used > f[ROOM[role]]) fail('failed-precondition', `${f.name} already has ${used} ${ROLE_PLURAL[role]}. Move someone out first.`);
          }
        } else {
          if (Object.keys(s.families).length >= 50) fail('resource-exhausted', 'That is a lot of families! The limit is 50.');
          fid = `f${Date.now().toString(36)}${randomInt(1000)}`;
        }
        s.families[fid] = f;
        out = { familyId: fid };
        break;
      }

      case 'deleteFamily': {
        needManager(); needOpen(); needFamilies();
        const fid = str(d.familyId, 40);
        family(fid);
        for (const [id, x] of Object.entries(s.familyOf)) {
          if (x.family !== fid) continue;
          if (s.guests[id]?.viaFamily) drop(id); else delete s.familyOf[id];
        }
        for (const [id, r] of Object.entries(s.familyRequests)) if (r.family === fid) delete s.familyRequests[id];
        delete s.families[fid];
        break;
      }

      case 'placeMember': {
        needManager(); needOpen(); needFamilies();
        const id = member(str(d.memberId, 128));
        const fid = str(d.familyId, 40);
        if (!fid) { delete s.familyOf[id]; break; }
        const role = str(d.role, 10);
        checkRoom(fid, role, id);
        s.familyOf[id] = { family: fid, role };
        delete s.familyRequests[id];
        break;
      }

      case 'removeFromFamily': {
        needOpen(); needFamilies();
        const id = member(str(d.memberId, 128));
        const x = s.familyOf[id];
        if (!x) fail('failed-precondition', "They aren't in a family.");
        if (!manager && !(isParentOf(uid, x.family) && x.role !== 'parent' && id !== uid)) {
          fail('permission-denied', 'Only parents of this family, the host or a co-host can do that.');
        }
        // People added into a family have nowhere else to go, so they're removed from the group.
        if (s.guests[id]?.viaFamily) drop(id); else delete s.familyOf[id];
        break;
      }

      case 'addGuest': {
        needOpen();
        const name = str(d.name, 30);
        if (!name) fail('invalid-argument', 'Enter their name.');
        const age = d.age === undefined || d.age === null || d.age === '' ? null : count(d.age, 0, 120, 'Age');
        const fid = str(d.familyId, 40) || null;
        let role = null;
        if (fid) {
          needFamilies();
          role = str(d.role, 10);
          if (!manager) {
            if (!isParentOf(uid, fid)) fail('permission-denied', 'Only parents of this family can add people to it.');
            if (!['child', 'relative'].includes(role)) fail('invalid-argument', 'Parents can add children or relatives/friends.');
          }
        } else needManager();
        if (g.maxUsers && s.memberIds.length >= g.maxUsers) fail('resource-exhausted', 'This group is full.');
        if (Object.keys(s.guests).length >= 100) fail('resource-exhausted', 'The limit is 100 people without a phone.');
        const id = newGuestId();
        if (fid) checkRoom(fid, role, id);
        s.guests[id] = { name, age, addedBy: uid, viaFamily: Boolean(fid) };
        s.memberIds.push(id);
        if (fid) s.familyOf[id] = { family: fid, role };
        out = { memberId: id };
        break;
      }

      case 'requestFamily': {
        needOpen(); needFamilies();
        const fid = str(d.familyId, 40);
        const role = str(d.role, 10);
        if (s.familyOf[uid]) fail('failed-precondition', "You're already in a family.");
        checkRoom(fid, role, uid);
        s.familyRequests[uid] = { family: fid, role, at: Date.now() };
        break;
      }

      case 'cancelRequest': delete s.familyRequests[uid]; break;

      case 'answerRequest': {
        needOpen(); needFamilies();
        const id = str(d.memberId, 128);
        const r = s.familyRequests[id] || fail('not-found', 'That request is gone.');
        if (!manager && !isParentOf(uid, r.family)) fail('permission-denied', 'Only parents of this family can answer.');
        delete s.familyRequests[id];
        if (d.approve === true) {
          member(id);
          if (s.familyOf[id]) fail('failed-precondition', "They're already in a family.");
          checkRoom(r.family, r.role, id);
          s.familyOf[id] = { family: r.family, role: r.role };
        }
        break;
      }

      default: fail('invalid-argument', 'Unknown action.');
    }

    // Anyone no longer a member can't be a parent, co-host or requester.
    for (const id of Object.keys(s.familyOf)) if (!s.memberIds.includes(id)) delete s.familyOf[id];
    tx.update(ref, { ...s, memberCount: s.memberIds.length });
    for (const id of removed) tx.delete(ref.collection('exclusions').doc(id));
    return out;
  });

  // Removed people's wishlists and secret links go too (outside the transaction: it can be many documents).
  await Promise.all(removed.map((id) => db.recursiveDelete(ref.collection('wishlists').doc(id)).catch((e) => logger.warn('wishlist cleanup', e.message))));
  if (removed.some(isGuestId)) await dropGuestLinks(ref.id, removed).catch((e) => logger.warn('link cleanup', e.message));
  return { ok: true, ...result };
});

// ---------- secret links for people without a phone ----------
// groupSecrets/{code}.guestTokens maps guestId -> token, and revealTokens/{token} points back at the
// group and guest. Both are server-only, so the link is the only way to see that person's result.
async function dropGuestLinks(code, ids) {
  const secretRef = db.collection('groupSecrets').doc(code);
  const tokens = (await secretRef.get()).data()?.guestTokens || {};
  const batch = db.batch();
  for (const id of ids) {
    if (!tokens[id]) continue;
    batch.delete(db.collection('revealTokens').doc(tokens[id]));
    batch.set(secretRef, { guestTokens: { [id]: FieldValue.delete() } }, { merge: true });
  }
  await batch.commit();
}

export const guestLink = onCall(async (req) => {
  const uid = requireAuth(req);
  const code = normCode(req.data?.code);
  const id = str(req.data?.memberId, 128);
  const ref = db.collection('groups').doc(code);
  const secretRef = db.collection('groupSecrets').doc(code);
  const token = await db.runTransaction(async (tx) => {
    const [snap, secret] = await Promise.all([tx.get(ref), tx.get(secretRef)]);
    if (!snap.exists) fail('not-found', 'Group not found.');
    const g = snap.data();
    const guest = g.guests?.[id];
    if (!guest || !g.memberIds.includes(id)) fail('not-found', "That person isn't in this group anymore.");
    if (!canGetGuestLink(g, uid, id)) {
      fail('permission-denied', g.familyMode && g.familyOf?.[id]
        ? 'Only parents in their family can get their link.'
        : 'Only the host, a co-host or whoever added them can get their link.');
    }
    const existing = secret.data()?.guestTokens?.[id];
    if (existing) return existing;
    const t = newToken();
    tx.set(secretRef, { guestTokens: { [id]: t } }, { merge: true });
    tx.set(db.collection('revealTokens').doc(t), { code, guestId: id, createdAt: FieldValue.serverTimestamp() });
    return t;
  });
  return { token, url: `${appUrl()}/r/${token}` };
});

function newToken() {
  let t = '';
  for (let i = 0; i < 32; i++) t += 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(56)];
  return t;
}

// ---------- allGuestLinks (host only, after the swap, right after re-confirming their phone) ----------
// Every secret link in the group, so the host can make sure everyone without a phone gets theirs.
// Co-hosts can't use this. The host must have just confirmed a fresh code texted to their phone:
// the server checks the sign-in time on their token, so skipping that step in the app doesn't help.
const REAUTH_WINDOW_S = 5 * 60;
export const allGuestLinks = onCall(async (req) => {
  const uid = requireAuth(req);
  const code = normCode(req.data?.code);
  const ref = db.collection('groups').doc(code);
  const secretRef = db.collection('groupSecrets').doc(code);
  const t = req.auth.token;
  const fresh = t.firebase?.sign_in_provider === 'phone' && Date.now() / 1000 - (t.auth_time || 0) <= REAUTH_WINDOW_S;

  const result = await db.runTransaction(async (tx) => {
    const [snap, secret] = await Promise.all([tx.get(ref), tx.get(secretRef)]);
    if (!snap.exists) fail('not-found', 'Group not found.');
    const g = snap.data();
    if (g.hostUid !== uid) fail('permission-denied', 'Only the host can see every link.');
    if (g.status !== 'swapped') fail('failed-precondition', 'Links are available here once the swap has started.');
    if (!fresh) fail('unauthenticated', 'REAUTH_REQUIRED');
    const tokens = secret.data()?.guestTokens || {};
    const added = {};
    const links = g.memberIds.filter((id) => g.guests?.[id]).map((id) => {
      let tok = tokens[id];
      if (!tok) {
        tok = newToken();
        added[id] = tok;
        tx.set(db.collection('revealTokens').doc(tok), { code, guestId: id, createdAt: FieldValue.serverTimestamp() });
      }
      const fam = g.familyOf?.[id]?.family;
      return {
        id, name: g.guests[id].name, age: g.guests[id].age ?? null,
        family: fam ? g.families?.[fam]?.name || null : null,
        url: `${appUrl()}/r/${tok}`,
      };
    });
    if (Object.keys(added).length) tx.set(secretRef, { guestTokens: added }, { merge: true });
    return links;
  });
  logger.info('host viewed all guest links', { code, count: result.length });
  return { links: result };
});

// Opened by the person themselves: no account needed, the link is the key.
export const revealLink = onCall(async (req) => {
  const token = str(req.data?.token, 64);
  const nope = () => fail('not-found', "This link doesn't work anymore. Ask the host for a new one.");
  if (!/^[A-Za-z0-9]{32}$/.test(token)) nope();
  const t = await db.collection('revealTokens').doc(token).get();
  if (!t.exists) nope();
  const { code, guestId } = t.data();
  const ref = db.collection('groups').doc(code);
  const snap = await ref.get();
  const g = snap.data();
  if (!g || !g.memberIds.includes(guestId) || !g.guests?.[guestId]) nope();
  const base = { groupName: g.name, hostName: g.hostName, name: g.guests[guestId].name };
  if (g.status !== 'swapped') return { ...base, ready: false };
  const a = (await ref.collection('assignments').doc(guestId).get()).data();
  if (!a) return { ...base, ready: true, receiverName: null };
  // Their giftee's wishlist, so they know what to get.
  const items = g.memberIds.includes(a.receiverUid)
    ? (await ref.collection('wishlists').doc(a.receiverUid).collection('items').limit(100).get()).docs
      .map((d) => ({ title: d.data().title, url: d.data().url || '', at: d.data().createdAt?.toMillis?.() || 0 }))
      .sort((x, y) => x.at - y.at).map(({ title, url }) => ({ title, url }))
    : [];
  return { ...base, ready: true, receiverName: a.receiverName, wishlist: items };
});

// ---------- groupPhones (members only) ----------
// Verified phone numbers of everyone in a group, read from Firebase Auth so they're never stored in
// Firestore and are always current. Only members of the group can ask.
export const groupPhones = onCall(async (req) => {
  const uid = requireAuth(req);
  const snap = await db.collection('groups').doc(normCode(req.data?.code)).get();
  const ids = snap.exists ? snap.data().memberIds : [];
  if (!ids.includes(uid)) throw new HttpsError('permission-denied', 'You are not in this group.');
  const phones = {};
  const accounts = ids.filter((id) => !isGuestId(id)); // people without an account have no number
  for (let i = 0; i < accounts.length; i += 100) { // getUsers takes at most 100 ids per call
    const { users } = await getAuth().getUsers(accounts.slice(i, i + 100).map((id) => ({ uid: id })));
    users.forEach((u) => { if (u.phoneNumber) phones[u.uid] = u.phoneNumber; });
  }
  return { phones };
});

// ---------- syncMyName: groups show the host's current name ----------
// Groups store the host's name for screens that don't load profiles (My Groups, the join preview,
// invite texts, secret links). Called after someone changes their name; reads the name from their
// profile, so it can only ever copy the real one.
export const syncMyName = onCall(async (req) => {
  const uid = requireAuth(req);
  const name = (await db.collection('profiles').doc(uid).get()).data()?.displayName;
  if (!name) return { updated: 0 };
  const snap = await db.collection('groups').where('hostUid', '==', uid).get();
  const stale = snap.docs.filter((d) => d.data().hostName !== name);
  for (let i = 0; i < stale.length; i += 400) {
    const batch = db.batch();
    stale.slice(i, i + 400).forEach((d) => batch.update(d.ref, { hostName: name }));
    await batch.commit();
  }
  return { updated: stale.length };
});

// ---------- groupInfo (does a code need a password? used before joining) ----------
export const peekGroup = onCall(async (req) => {
  requireAuth(req);
  const code = normCode(req.data?.code);
  const snap = await db.collection('groups').doc(code).get();
  if (!snap.exists) throw new HttpsError('not-found', 'No group with that code.');
  const g = snap.data();
  return {
    code, name: g.name, hostName: g.hostName, description: g.description,
    hasPassword: g.hasPassword, memberCount: g.memberCount, maxUsers: g.maxUsers,
    locked: g.locked, status: g.status, isMember: g.memberIds.includes(req.auth.uid),
  };
});

// ---------- getGroupPassword (host only) ----------
export const getGroupPassword = onCall(async (req) => {
  const uid = requireAuth(req);
  const { ref } = await loadHostGroup(uid, normCode(req.data?.code));
  const s = await db.collection('groupSecrets').doc(ref.id).get();
  return { password: s.data()?.password || '' };
});

// ---------- inviteNumbers (host only) ----------
export const inviteNumbers = onCall(async (req) => {
  const uid = requireAuth(req);
  const code = normCode(req.data?.code);
  const { ref, g } = await loadHostGroup(uid, code);
  if (g.status !== 'open') throw new HttpsError('failed-precondition', 'The swap already started.');

  const phones = [...new Set((req.data?.phones || []).map((p) => str(p, 20)))].filter((p) => PHONE_RE.test(p));
  if (!phones.length) throw new HttpsError('invalid-argument', 'No valid phone numbers.');
  if (phones.length > 50) throw new HttpsError('invalid-argument', 'Max 50 numbers at a time.');

  const pw = (await db.collection('groupSecrets').doc(code).get()).data()?.password || '';
  const body =
    `🎁 ${g.hostName} invited you to "${g.name}" on Secret Swap!\n` +
    `Code: ${code}\n` +
    (pw ? `Password: ${pw}\n` : '') +
    `Join: ${appUrl()}/join/${code}`;

  const live = smsEnabled();
  const results = await Promise.all(
    phones.map(async (phone) => {
      let status = 'manual';
      if (live) {
        try { await sendSms(phone, body); status = 'sent'; }
        catch (e) { logger.error('invite sms failed', phone, e.message); status = 'failed'; }
      }
      await ref.collection('invites').doc(phone).set(
        { phone, status, invitedAt: FieldValue.serverTimestamp(), joined: false },
        { merge: true },
      );
      return { phone, status };
    }),
  );
  return { smsEnabled: live, results, body };
});

// ---------- swap inputs: members, names, avoid choices ----------
// `get` is tx.get inside a transaction or a plain doc.get() outside one.
async function loadSwapInputs(get, ref, g) {
  const ids = [...g.memberIds];
  const memberSet = new Set(ids);
  const [profiles, exclusions] = await Promise.all([
    Promise.all(ids.map((id) => get(db.collection('profiles').doc(id)))),
    // Avoids only count while the host has the option on.
    g.allowExclusions ? Promise.all(ids.map((id) => get(ref.collection('exclusions').doc(id)))) : [],
  ]);
  const names = Object.fromEntries(ids.map((id, i) => [id, g.guests?.[id]?.name || profiles[i].data()?.displayName || 'Someone']));
  const avoid = {};
  const block = (giver, receiver) => (avoid[giver] ||= new Set()).add(receiver);
  exclusions.forEach((snap, i) => {
    // Ignore anyone who has since left the group, and yourself.
    (snap.data()?.avoid || []).filter((x) => memberSet.has(x) && x !== ids[i]).forEach((x) => block(ids[i], x));
  });
  const avoiders = Object.keys(avoid).length;
  // Family mode: nobody draws someone from their own family.
  const families = familyGroups(g).filter((f) => f.ids.length > 1);
  for (const f of families) for (const a of f.ids) for (const b of f.ids) if (a !== b) block(a, b);
  return { ids, names, avoid, avoiders, families };
}

// Members of each family (family mode only), largest first.
function familyGroups(g) {
  if (!g.familyMode) return [];
  const by = {};
  for (const [id, x] of Object.entries(g.familyOf || {})) {
    if (g.memberIds.includes(id) && g.families?.[x.family]) (by[x.family] ||= []).push(id);
  }
  return Object.entries(by).map(([fid, ids]) => ({ fid, name: g.families[fid].name, ids })).sort((a, b) => b.ids.length - a.ids.length);
}

function explainImpossible(ids, names, avoid, families = []) {
  // Everyone in a family needs someone outside it to draw, so no family can be more than half the group.
  const big = families.find((f) => f.ids.length * 2 > ids.length);
  if (big) {
    return {
      message: `${big.name} has ${big.ids.length} of the ${ids.length} people, and family members can't draw each other. ` +
        'No family can be more than half the group: add more people or move someone out of that family.',
      avoidsEveryone: [], avoidedByEveryone: 0,
    };
  }
  const { avoidsEveryone, avoidedByEveryone } = diagnose(ids, avoid);
  const parts = [];
  if (avoidsEveryone.length) {
    const who = avoidsEveryone.map((id) => names[id]).join(', ');
    parts.push(families.length
      ? `${who} ${avoidsEveryone.length === 1 ? 'has' : 'have'} nobody left to draw outside their family.`
      : `${who} ${avoidsEveryone.length === 1 ? 'is' : 'are'} avoiding everyone.`);
  }
  if (avoidedByEveryone) {
    parts.push(`${avoidedByEveryone === 1 ? 'Someone has' : `${avoidedByEveryone} people have`} been avoided by everyone else.`);
  }
  if (!parts.length) parts.push('The avoid choices leave no way to match everyone.');
  parts.push(families.length ? 'Ask members to remove some avoids, turn avoids off, or rearrange the families.' : 'Ask members to remove some avoids, or turn avoids off.');
  return { message: parts.join(' '), avoidsEveryone: avoidsEveryone.map((id) => names[id]), avoidedByEveryone };
}

// ---------- checkSwap (host only): can the swap start right now? ----------
export const checkSwap = onCall(async (req) => {
  const uid = requireAuth(req);
  const { ref, g } = await loadHostGroup(uid, normCode(req.data?.code));
  if (g.status !== 'open') return { ok: false, message: 'The swap already started.' };
  if (g.memberIds.length < 3) return { ok: false, message: 'You need at least 3 people to swap.' };
  const { ids, names, avoid, avoiders, families } = await loadSwapInputs((d) => d.get(), ref, g);
  const familiesApart = families.length;
  if (findAssignment(ids, avoid)) return { ok: true, avoiders, familiesApart };
  return { ok: false, avoiders, familiesApart, ...explainImpossible(ids, names, avoid, families) };
});

// ---------- startSwap (host only) ----------
export const startSwap = onCall(async (req) => {
  const uid = requireAuth(req);
  const code = normCode(req.data?.code);
  const ref = db.collection('groups').doc(code);

  const { members, g } = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Group not found.');
    const g = snap.data();
    if (g.hostUid !== uid) throw new HttpsError('permission-denied', 'Only the host can start the swap.');
    if (g.status !== 'open') throw new HttpsError('failed-precondition', 'The swap already started.');
    if (g.memberIds.length < 3) throw new HttpsError('failed-precondition', 'You need at least 3 people to swap.');

    // All reads (profiles + avoids) happen before any write, as transactions require.
    const { ids, names, avoid, families } = await loadSwapInputs((d) => tx.get(d), ref, g);
    // Nobody draws themselves, anyone they chose to avoid, or their own family (see assign.js).
    const pairs = findAssignment(ids, avoid);
    if (!pairs) throw new HttpsError('failed-precondition', explainImpossible(ids, names, avoid, families).message);

    ids.forEach((giver) => {
      const receiver = pairs[giver];
      // Only the giver can read this. People without a phone see theirs through their secret link.
      tx.set(ref.collection('assignments').doc(giver), {
        receiverUid: receiver,
        receiverName: names[receiver],
        createdAt: FieldValue.serverTimestamp(),
      });
    });
    tx.update(ref, { status: 'swapped', locked: true, swappedAt: FieldValue.serverTimestamp() });
    return { members: ids.filter((id) => !isGuestId(id)).map((id) => ({ uid: id, name: names[id], receiver: names[pairs[id]] })), g };
  });

  // Push alert to everyone except the host, who just pressed Start and is looking at the result.
  // It doesn't name the giftee, so nothing is given away on a lock screen.
  const pushing = pushToUsers(members.map((m) => m.uid).filter((id) => id !== uid), () => ({
    title: `🎁 ${g.name}: the swap is on!`,
    body: "Tap to see who you're getting a gift for 🤫",
    url: `/g/${code}`,
    tag: `swap-${code}`,
  })).catch((e) => { logger.error('push failed', e.message); return 0; });

  if (!smsEnabled()) return { ok: true, smsEnabled: false, pushed: await pushing };

  // Text everyone their match. Phone numbers come from Firebase Auth, not Firestore.
  const users = await getAuth().getUsers(members.map((m) => ({ uid: m.uid })));
  const phoneOf = Object.fromEntries(users.users.map((u) => [u.uid, u.phoneNumber]));
  const sends = await Promise.allSettled(
    members
      .filter((m) => phoneOf[m.uid])
      .map((m) =>
        sendSms(
          phoneOf[m.uid],
          `🎁 Secret Swap: ${g.name}\nHi ${m.name}! You're getting a gift for… ${m.receiver} 🤫\n` +
            `Keep it secret! See it anytime: ${appUrl()}/g/${code}`,
        ),
      ),
  );
  sends.filter((s) => s.status === 'rejected').forEach((s) => logger.error('swap sms failed', s.reason?.message));
  return { ok: true, smsEnabled: true, pushed: await pushing };
});
