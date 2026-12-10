// End-to-end: real Cloud Functions + Firestore rules in the local emulators (demo project, no real data).
// Run with: npm run test:e2e
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, collection, query, where, terminate } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';

const apps = [];
let n = 0;
// Someone who just signed in with a text code (emulated), like the app's phone login. The Node build
// of the Firebase SDK has no phone sign-in, so this uses the emulator's API and calls functions directly.
async function phoneUser(phone) {
  const post = async (url, body, headers = {}) => (await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  })).json();
  const authApi = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
  const { sessionInfo } = await post(`${authApi}/accounts:sendVerificationCode?key=demo-key`, { phoneNumber: phone, recaptchaToken: 'test' });
  const { verificationCodes } = await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-secret-swap/verificationCodes')).json();
  const { code } = verificationCodes.filter((c) => c.sessionInfo === sessionInfo).pop();
  const { idToken, localId } = await post(`${authApi}/accounts:signInWithPhoneNumber?key=demo-key`, { sessionInfo, code });
  const call = async (fn, data) => {
    const r = await post(`http://127.0.0.1:5001/demo-secret-swap/us-central1/${fn}`, { data }, { Authorization: `Bearer ${idToken}` });
    if (r.error) throw new Error(r.error.message);
    return r.result;
  };
  return { uid: localId, call };
}

async function user(name) {
  const app = initializeApp({ projectId: 'demo-secret-swap', apiKey: 'demo-key', authDomain: 'localhost' }, `u${n++}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const fns = getFunctions(app);
  connectFunctionsEmulator(fns, '127.0.0.1', 5001);
  await signInAnonymously(auth);
  const uid = auth.currentUser.uid;
  await setDoc(doc(db, 'profiles', uid), { displayName: name });
  apps.push(db);
  return { name, uid, db, call: async (fn, data) => (await httpsCallable(fns, fn)(data)).data };
}

const denied = (p) => assert.rejects(p, (e) => /permission|PERMISSION_DENIED|insufficient/i.test(e.code + e.message));
const avoidRef = (u, code, owner = u.uid) => doc(u.db, 'groups', code, 'exclusions', owner);
const setAvoid = (u, code, list) => setDoc(avoidRef(u, code), { avoid: list.map((x) => x.uid || x) });

async function makeGroup(names, opts = {}) {
  const people = await Promise.all(names.map((name) => user(name)));
  const [host, ...rest] = people;
  const { code } = await host.call('createGroup', { hostName: host.name, name: 'Test swap', ...opts });
  for (const p of rest) await p.call('joinGroup', { code, password: opts.password });
  return { code, host, people };
}

async function assignments(people, code) {
  const out = {};
  for (const p of people) out[p.uid] = (await getDoc(doc(p.db, 'groups', code, 'assignments', p.uid))).data().receiverUid;
  return out;
}
function assertValidSwap(people, pairs) {
  const ids = people.map((p) => p.uid).sort();
  assert.deepEqual(Object.keys(pairs).sort(), ids);
  assert.deepEqual(Object.values(pairs).sort(), ids, 'everyone receives exactly once');
  for (const [g, r] of Object.entries(pairs)) assert.notEqual(g, r, 'nobody draws themselves');
}

test('avoids are off by default; members cannot save avoids then', async () => {
  const { code, people: [host, bea, cal] } = await makeGroup(['Ana', 'Bea', 'Cal']);
  const g = (await getDoc(doc(host.db, 'groups', code))).data();
  assert.equal(g.allowExclusions, false);
  await denied(setAvoid(bea, code, [cal]));
});

test('only the host can switch avoids on; then members can save their own (private) avoids', async () => {
  const { code, people: [host, bea, cal, dan] } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan']);
  await denied(updateDoc(doc(bea.db, 'groups', code), { allowExclusions: true }));
  await updateDoc(doc(host.db, 'groups', code), { allowExclusions: true });

  await setAvoid(bea, code, [cal]);
  assert.deepEqual((await getDoc(avoidRef(bea, code))).data().avoid, [cal.uid]);
  await denied(getDoc(avoidRef(cal, code, bea.uid)));   // other members can't read it
  await denied(getDoc(avoidRef(host, code, bea.uid)));  // neither can the host
  await denied(setDoc(avoidRef(cal, code, bea.uid), { avoid: [] })); // or overwrite it
  await denied(setAvoid(bea, code, [bea]));             // can't list yourself
  await denied(setDoc(avoidRef(dan, code), { avoid: [], sneaky: 1 })); // no extra fields
});

test('wishlists: members can read each other\'s, only the owner can change theirs, outsiders see nothing', async () => {
  const { code, people: [host, bea] } = await makeGroup(['Ana', 'Bea']);
  const outsider = await user('Zed');
  const items = (u, owner = u.uid) => collection(u.db, 'groups', code, 'wishlists', owner, 'items');
  const wish = (u, id, data, owner = u.uid) => setDoc(doc(items(u, owner), id), data);

  await wish(bea, 'w1', { title: 'Cozy socks', url: '' });
  await wish(bea, 'w2', { title: 'A book', url: 'https://example.com/book' });
  const seen = (await getDocs(items(host, bea.uid))).docs.map((d) => d.data().title).sort();
  assert.deepEqual(seen, ['A book', 'Cozy socks']);                       // other members can read it

  await denied(wish(host, 'x', { title: 'Hijack', url: '' }, bea.uid));     // can't add to someone else's
  await denied(deleteDoc(doc(items(host, bea.uid), 'w1')));                // or delete from it
  await denied(getDocs(items(outsider, bea.uid)));                         // non-members can't read
  await denied(wish(outsider, 'w', { title: 'Hi', url: '' }));              // or write in a group they're not in
  await denied(wish(bea, 'bad1', { title: '', url: '' }));                  // title required
  await denied(wish(bea, 'bad2', { title: 'x', url: 'javascript:alert(1)' })); // only web links
  await denied(wish(bea, 'bad3', { title: 'x', url: '', sneaky: 1 }));     // no extra fields
  await deleteDoc(doc(items(bea), 'w1'));                                   // owner can delete
  assert.equal((await getDocs(items(bea))).size, 1);
});

test('groupPhones: only members can ask for the group phone numbers', async () => {
  const { code, host } = await makeGroup(['Ana', 'Bea']);
  const outsider = await user('Zed');
  assert.equal(typeof (await host.call('groupPhones', { code })).phones, 'object');
  await assert.rejects(outsider.call('groupPhones', { code }), /not in this group|permission/i);
});

test('only the host can run checkSwap', async () => {
  const { code, people: [, bea] } = await makeGroup(['Ana', 'Bea', 'Cal']);
  await assert.rejects(bea.call('checkSwap', { code }), /host/i);
});

test('someone avoiding everyone blocks the swap, and the host is told who', async () => {
  const { code, host, people: [, bea, cal, dan] } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan'], { allowExclusions: true });
  await setAvoid(bea, code, [host, cal, dan]);
  const check = await host.call('checkSwap', { code });
  assert.equal(check.ok, false);
  assert.deepEqual(check.avoidsEveryone, ['Bea']);
  assert.match(check.message, /Bea is avoiding everyone/);
  await assert.rejects(host.call('startSwap', { code }), /avoiding everyone/);
  assert.equal((await getDoc(doc(host.db, 'groups', code))).data().status, 'open', 'swap did not start');
});

test('someone avoided by everyone blocks the swap without naming them', async () => {
  const { code, host, people: [, bea, cal, dan] } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan'], { allowExclusions: true });
  for (const p of [host, bea, cal]) await setAvoid(p, code, [dan]);
  const check = await host.call('checkSwap', { code });
  assert.equal(check.ok, false);
  assert.equal(check.avoidedByEveryone, 1);
  assert.doesNotMatch(check.message, /Dan/);
  await assert.rejects(host.call('startSwap', { code }));
});

test('turning avoids off makes the server ignore saved avoids', async () => {
  const { code, host, people: [, bea, cal, dan] } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan'], { allowExclusions: true });
  await setAvoid(bea, code, [host, cal, dan]);
  assert.equal((await host.call('checkSwap', { code })).ok, false);
  await updateDoc(doc(host.db, 'groups', code), { allowExclusions: false });
  assert.equal((await host.call('checkSwap', { code })).ok, true);
});

test('swap respects avoids, keeps results private, and locks avoids afterwards', async () => {
  const { code, host, people } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan', 'Eve'], { allowExclusions: true });
  const [, bea, cal, dan, eve] = people;
  await setAvoid(bea, code, [cal, dan]);
  await setAvoid(eve, code, [host]);
  const check = await host.call('checkSwap', { code });
  assert.deepEqual([check.ok, check.avoiders], [true, 2]);

  await host.call('startSwap', { code });
  const pairs = await assignments(people, code);
  assertValidSwap(people, pairs);
  assert.ok(![cal.uid, dan.uid].includes(pairs[bea.uid]), 'Bea did not get someone she avoided');
  assert.notEqual(pairs[eve.uid], host.uid, 'Eve did not get the host');

  await denied(getDoc(doc(host.db, 'groups', code, 'assignments', bea.uid))); // host can't peek
  await denied(setAvoid(cal, code, [dan]));                                    // avoids frozen after swap
  const g = (await getDoc(doc(host.db, 'groups', code))).data();
  assert.deepEqual([g.status, g.locked], ['swapped', true]);
});

test('finds a swap even when only two separate pairs are possible (x10)', async () => {
  for (let i = 0; i < 10; i++) {
    const { code, host, people } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan'], { allowExclusions: true });
    const [a, b, c, d] = people;
    await setAvoid(a, code, [c, d]); await setAvoid(b, code, [c, d]);
    await setAvoid(c, code, [a, b]); await setAvoid(d, code, [a, b]);
    await host.call('startSwap', { code });
    const pairs = await assignments(people, code);
    assert.deepEqual([pairs[a.uid], pairs[b.uid], pairs[c.uid], pairs[d.uid]], [b.uid, a.uid, d.uid, c.uid]);
  }
});

test('swap without avoids still works for a normal group (regression)', async () => {
  const { code, host, people } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan', 'Eve', 'Fay'], { password: 'elf' });
  await assert.rejects((await user('Gus')).call('joinGroup', { code, password: 'nope' }), /Wrong password/);
  await host.call('startSwap', { code });
  assertValidSwap(people, await assignments(people, code));
});

const manage = (u, code, action, data = {}) => u.call('manageGroup', { code, action, ...data });
const groupDoc = async (u, code) => (await getDoc(doc(u.db, 'groups', code))).data();
const rejects = (p, re) => assert.rejects(p, (e) => re.test(e.message));

test('co-hosts: only the host picks them; they can kick and change modes but not kick the host', async () => {
  const { code, people: [host, bea, cal, dan] } = await makeGroup(['Ana', 'Bea', 'Cal', 'Dan']);
  await rejects(manage(bea, code, 'setLock', { on: true }), /host or a co-host/);
  await rejects(manage(bea, code, 'setCoHost', { memberId: cal.uid, on: true }), /Only the host/);
  await manage(host, code, 'setCoHost', { memberId: bea.uid, on: true });
  await manage(bea, code, 'setLock', { on: true });
  await manage(bea, code, 'setAvoids', { on: true });
  let g = await groupDoc(host, code);
  assert.equal(g.locked, true); assert.equal(g.allowExclusions, true);
  await rejects(manage(bea, code, 'removeMember', { memberId: host.uid }), /host can't be removed/);
  await manage(bea, code, 'removeMember', { memberId: dan.uid });
  g = await groupDoc(host, code);
  assert.ok(!g.memberIds.includes(dan.uid)); assert.equal(g.memberCount, 3);
  await denied(getDoc(doc(dan.db, 'groups', code)));                         // kicked: can't see it anymore
  await manage(host, code, 'setCoHost', { memberId: cal.uid, on: true });
  await rejects(manage(bea, code, 'removeMember', { memberId: cal.uid }), /Only the host can remove a co-host/);
});

test('families: rooms, moving people, parents adding children, requests, and turning it off', async () => {
  const { code, people: [host, pam, kid, eve] } = await makeGroup(['Ana', 'Pam', 'Kid', 'Eve']);
  await rejects(manage(host, code, 'saveFamily', { name: 'Smith', parents: 1, children: 2 }), /Family mode is off/);
  await manage(host, code, 'setFamilyMode', { on: true });
  const { familyId } = await manage(host, code, 'saveFamily', { name: 'Smith', parents: 1, children: 2, relatives: 0 });
  await manage(host, code, 'placeMember', { memberId: pam.uid, familyId, role: 'parent' });
  await rejects(manage(host, code, 'placeMember', { memberId: eve.uid, familyId, role: 'parent' }), /no room/);
  await rejects(manage(host, code, 'placeMember', { memberId: eve.uid, familyId, role: 'relative' }), /no room/);

  // A parent adds a child without a phone, and keeps their wishlist.
  const { memberId: tim } = await manage(pam, code, 'addGuest', { familyId, role: 'child', name: 'Tim', age: 7 });
  await rejects(manage(pam, code, 'addGuest', { familyId, role: 'parent', name: 'X' }), /children or relatives/);
  await rejects(manage(eve, code, 'addGuest', { familyId, role: 'child', name: 'X' }), /Only parents/);
  await setDoc(doc(pam.db, 'groups', code, 'wishlists', tim, 'items', 'w'), { title: 'Lego', url: '' });
  await denied(setDoc(doc(eve.db, 'groups', code, 'wishlists', tim, 'items', 'w2'), { title: 'Nope', url: '' }));
  let g = await groupDoc(host, code);
  assert.equal(g.guests[tim].age, 7); assert.ok(g.memberIds.includes(tim)); assert.equal(g.memberCount, 5);

  // Requests: no room for relatives, room for a child; parents approve, others can't.
  await rejects(manage(kid, code, 'requestFamily', { familyId, role: 'relative' }), /no room/);
  await manage(kid, code, 'requestFamily', { familyId, role: 'child' });
  await rejects(manage(eve, code, 'answerRequest', { memberId: kid.uid, approve: true }), /Only parents/);
  await manage(pam, code, 'answerRequest', { memberId: kid.uid, approve: true });
  g = await groupDoc(host, code);
  assert.deepEqual(g.familyOf[kid.uid], { family: familyId, role: 'child' });
  // Parents remove a child with an account from the family (stays in the group), but not other parents.
  await manage(pam, code, 'removeFromFamily', { memberId: kid.uid });
  await rejects(manage(eve, code, 'removeFromFamily', { memberId: pam.uid }), /Only parents/);
  // Host makes the parent not a parent anymore (after making room for a relative).
  await manage(host, code, 'saveFamily', { familyId, name: 'Smith', parents: 1, children: 2, relatives: 1 });
  await manage(host, code, 'placeMember', { memberId: pam.uid, familyId, role: 'relative' });
  assert.equal((await groupDoc(host, code)).familyOf[pam.uid].role, 'relative');
  await rejects(manage(host, code, 'saveFamily', { familyId, name: 'Smith', parents: 1, children: 0, relatives: 1 }), /already has 1 children/);

  // Turning family mode off deletes families and the people added into them.
  await manage(host, code, 'setFamilyMode', { on: false });
  g = await groupDoc(host, code);
  assert.equal(g.familyMode, false); assert.deepEqual(g.families, {}); assert.deepEqual(g.familyOf, {});
  assert.ok(!g.memberIds.includes(tim)); assert.equal(g.memberCount, 4);
});

test('family mode: nobody draws their own family; a family over half the group is explained', async () => {
  for (let run = 0; run < 5; run++) {
    const { code, host, people } = await makeGroup(['Ana', 'Ben', 'Cy', 'Di', 'Ed', 'Flo']);
    await manage(host, code, 'setFamilyMode', { on: true });
    const { familyId: a } = await manage(host, code, 'saveFamily', { name: 'Ames', parents: 2, children: 1 });
    const { familyId: b } = await manage(host, code, 'saveFamily', { name: 'Bell', parents: 2 });
    const famOf = {};
    for (const [p, f, role] of [[people[0], a, 'parent'], [people[1], a, 'parent'], [people[2], a, 'child'], [people[3], b, 'parent'], [people[4], b, 'parent']]) {
      await manage(host, code, 'placeMember', { memberId: p.uid, familyId: f, role }); famOf[p.uid] = f;
    }
    const check = await host.call('checkSwap', { code });
    assert.equal(check.ok, true); assert.equal(check.familiesApart, 2);
    await host.call('startSwap', { code });
    const pairs = await assignments(people, code);
    assertValidSwap(people, pairs);
    for (const [giver, receiver] of Object.entries(pairs)) {
      if (famOf[giver]) assert.notEqual(famOf[giver], famOf[receiver], 'drew someone from their own family');
    }
  }
  const { code, host, people } = await makeGroup(['Ana', 'Ben', 'Cy', 'Di']);
  await manage(host, code, 'setFamilyMode', { on: true });
  const { familyId } = await manage(host, code, 'saveFamily', { name: 'Big', parents: 3 });
  for (const p of people.slice(0, 3)) await manage(host, code, 'placeMember', { memberId: p.uid, familyId, role: 'parent' });
  const check = await host.call('checkSwap', { code });
  assert.equal(check.ok, false); assert.match(check.message, /Big has 3 of the 4 people/);
});

test('people the host adds without a phone get a secret link; nobody in the group can read their result', async () => {
  const { code, host, people: [, bea] } = await makeGroup(['Ana', 'Bea']);
  const outsider = await user('Zed');
  const { memberId: gus } = await manage(host, code, 'addGuest', { name: 'Gus' });
  await rejects(manage(bea, code, 'addGuest', { name: 'Nope' }), /host or a co-host/);
  await rejects(bea.call('guestLink', { code, memberId: gus }), /Only the host/);
  const { token, url } = await host.call('guestLink', { code, memberId: gus });
  assert.match(url, new RegExp(`/r/${token}$`));
  assert.equal((await host.call('guestLink', { code, memberId: gus })).token, token); // same link every time
  assert.deepEqual(await outsider.call('revealLink', { token }), { groupName: 'Test swap', hostName: 'Ana', name: 'Gus', ready: false });

  await setDoc(doc(bea.db, 'groups', code, 'wishlists', bea.uid, 'items', 'w'), { title: 'Tea', url: '' });
  await host.call('startSwap', { code });
  await denied(getDoc(doc(host.db, 'groups', code, 'assignments', gus)));     // not even the host
  await denied(getDocs(collection(host.db, 'groups', code, 'assignments')));      // nor by listing them
  const r = await outsider.call('revealLink', { token });
  assert.equal(r.ready, true); assert.ok(['Ana', 'Bea'].includes(r.receiverName));
  if (r.receiverName === 'Bea') assert.deepEqual(r.wishlist, [{ title: 'Tea', url: '' }]);
  await rejects(outsider.call('revealLink', { token: 'x'.repeat(32) }), /doesn't work/);
});

test('children added into a family: only that family\'s parents can get their link; nobody reads it in the app', async () => {
  const { code, host, people: [, pam, rel, cal] } = await makeGroup(['Ana', 'Pam', 'Rel', 'Cal', 'Dan']);
  await manage(host, code, 'setFamilyMode', { on: true });
  const { familyId } = await manage(host, code, 'saveFamily', { name: 'Smith', parents: 1, children: 1, relatives: 1 });
  await manage(host, code, 'placeMember', { memberId: pam.uid, familyId, role: 'parent' });
  await manage(host, code, 'placeMember', { memberId: rel.uid, familyId, role: 'relative' });
  const { memberId: tim } = await manage(pam, code, 'addGuest', { familyId, role: 'child', name: 'Tim' });

  const { token } = await pam.call('guestLink', { code, memberId: tim });        // a parent: yes
  await rejects(rel.call('guestLink', { code, memberId: tim }), /Only parents in their family/);  // family, not a parent
  await rejects(host.call('guestLink', { code, memberId: tim }), /Only parents in their family/); // the host: no
  await rejects(cal.call('guestLink', { code, memberId: tim }), /Only parents in their family/);

  await host.call('startSwap', { code });
  for (const u of [pam, rel, host, cal]) await denied(getDoc(doc(u.db, 'groups', code, 'assignments', tim)));
  const r = await cal.call('revealLink', { token });                              // whoever has the link
  assert.equal(r.name, 'Tim'); assert.equal(r.ready, true);
  assert.ok(!['Pam', 'Rel', 'Tim'].includes(r.receiverName), 'drew someone from his own family');
});

test('host-only list of every secret link: after the swap, right after confirming a phone code', async () => {
  const host = await phoneUser('+15555550101');                                    // just signed in with a text code
  const [bea, cal] = await Promise.all([user('Bea'), user('Cal')]);
  const { code } = await host.call('createGroup', { hostName: 'Ana', name: 'Links' });
  for (const p of [bea, cal]) await p.call('joinGroup', { code });
  await manage(host, code, 'setCoHost', { memberId: bea.uid, on: true });
  await manage(host, code, 'setFamilyMode', { on: true });
  const { familyId } = await manage(host, code, 'saveFamily', { name: 'Ito', parents: 1, children: 1 });
  await manage(host, code, 'placeMember', { memberId: cal.uid, familyId, role: 'parent' });
  const { memberId: kid } = await manage(cal, code, 'addGuest', { familyId, role: 'child', name: 'Kai', age: 6 });
  const { memberId: gus } = await manage(host, code, 'addGuest', { name: 'Gus' });
  const { token: calsToken } = await cal.call('guestLink', { code, memberId: kid });

  await rejects(host.call('allGuestLinks', { code }), /once the swap has started/);   // not before the swap
  await host.call('startSwap', { code });
  await rejects(bea.call('allGuestLinks', { code }), /Only the host/);                 // a co-host can't
  await rejects(cal.call('allGuestLinks', { code }), /Only the host/);

  const { links } = await host.call('allGuestLinks', { code });
  assert.deepEqual(links.map((l) => l.name).sort(), ['Gus', 'Kai']);
  const kai = links.find((l) => l.id === kid);
  assert.equal(kai.family, 'Ito'); assert.equal(kai.age, 6);
  assert.ok(kai.url.endsWith(`/r/${calsToken}`), 'same link the parent already has');
  assert.ok(links.find((l) => l.id === gus).url.includes('/r/'));
  for (const l of links) assert.equal((await cal.call('revealLink', { token: l.url.split('/r/')[1] })).ready, true);
});

test('host-only links refuse a host who has not just confirmed a phone code', async () => {
  const { code, host } = await makeGroup(['Ana', 'Bea', 'Cal']);                    // anonymous: no phone confirmation
  await manage(host, code, 'addGuest', { name: 'Gus' });
  await host.call('startSwap', { code });
  await rejects(host.call('allGuestLinks', { code }), /REAUTH_REQUIRED/);
});

test('renaming yourself updates the host name on every group you host', async () => {
  const { code, host, people: [, bea] } = await makeGroup(['Ana', 'Bea']);
  await setDoc(doc(host.db, 'profiles', host.uid), { displayName: 'Anabel' });
  assert.equal((await host.call('syncMyName', {})).updated, 1);
  assert.equal((await groupDoc(bea, code)).hostName, 'Anabel');
  assert.equal((await host.call('peekGroup', { code })).hostName, 'Anabel');
  assert.equal((await bea.call('syncMyName', {})).updated, 0);                  // Bea hosts nothing
  await denied(updateDoc(doc(host.db, 'groups', code), { hostName: 'Fake' }));  // only via the server
});

test.after(() => Promise.all(apps.map((db) => terminate(db))));
