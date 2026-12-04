// End-to-end: real Cloud Functions + Firestore rules in the local emulators (demo project, no real data).
// Run with: npm run test:e2e
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInAnonymously } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, getDoc, updateDoc, terminate } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';

const apps = [];
let n = 0;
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
  const people = await Promise.all(names.map(user));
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

test.after(() => Promise.all(apps.map((db) => terminate(db))));
