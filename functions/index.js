import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { randomInt, timingSafeEqual } from 'node:crypto';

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
    const ids = [...g.memberIds];
    if (ids.length < 3) throw new HttpsError('failed-precondition', 'You need at least 3 people to swap.');

    const profiles = await Promise.all(ids.map((id) => tx.get(db.collection('profiles').doc(id))));
    const names = Object.fromEntries(ids.map((id, i) => [id, profiles[i].data()?.displayName || 'Someone']));

    // Fisher–Yates shuffle, then everyone gives to the next person in the circle.
    // A single cycle guarantees nobody draws themselves.
    for (let i = ids.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    ids.forEach((giver, i) => {
      const receiver = ids[(i + 1) % ids.length];
      tx.set(ref.collection('assignments').doc(giver), {
        receiverUid: receiver,
        receiverName: names[receiver],
        createdAt: FieldValue.serverTimestamp(),
      });
    });
    tx.update(ref, { status: 'swapped', locked: true, swappedAt: FieldValue.serverTimestamp() });
    return { members: ids.map((id, i) => ({ uid: id, name: names[id], receiver: names[ids[(i + 1) % ids.length]] })), g };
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
