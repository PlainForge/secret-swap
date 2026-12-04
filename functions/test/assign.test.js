import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAssignment, diagnose } from '../assign.js';

const ids = (n) => Array.from({ length: n }, (_, i) => `u${i}`);
const av = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, new Set(v)]));

// Deterministic PRNG so failures are reproducible.
function seeded(seed) {
  let s = seed >>> 0;
  return (n) => { s = (s * 1664525 + 1013904223) >>> 0; return s % n; };
}

function assertValid(people, avoid, result) {
  assert.ok(result, 'expected an assignment');
  assert.deepEqual(Object.keys(result).sort(), [...people].sort(), 'everyone gives exactly once');
  assert.deepEqual(Object.values(result).sort(), [...people].sort(), 'everyone receives exactly once');
  for (const [g, r] of Object.entries(result)) {
    assert.notEqual(g, r, `${g} drew themselves`);
    assert.ok(!avoid[g]?.has(r), `${g} drew avoided ${r}`);
  }
}

// Brute force: does any valid permutation exist?
function feasible(people, avoid) {
  const used = new Set();
  const go = (i) => {
    if (i === people.length) return true;
    for (const r of people) {
      if (used.has(r) || r === people[i] || avoid[people[i]]?.has(r)) continue;
      used.add(r);
      if (go(i + 1)) return true;
      used.delete(r);
    }
    return false;
  };
  return go(0);
}

test('no avoids: valid single circle for every group size 3..60', () => {
  for (let n = 3; n <= 60; n++) {
    const p = ids(n);
    const r = findAssignment(p, {});
    assertValid(p, {}, r);
    // single cycle: walking from anyone visits everybody
    let cur = p[0], steps = 0;
    do { cur = r[cur]; steps++; } while (cur !== p[0]);
    assert.equal(steps, n, 'should be one circle');
  }
});

test('avoids are respected', () => {
  const p = ids(5);
  const avoid = av({ u0: ['u1', 'u2'], u3: ['u4'], u4: ['u0'] });
  for (let i = 0; i < 300; i++) assertValid(p, avoid, findAssignment(p, avoid));
});

test('someone avoiding everyone is impossible and is named by diagnose', () => {
  const p = ids(4);
  const avoid = av({ u2: ['u0', 'u1', 'u3'] });
  assert.equal(findAssignment(p, avoid), null);
  assert.deepEqual(diagnose(p, avoid), { avoidsEveryone: ['u2'], avoidedByEveryone: 0 });
});

test('someone avoided by everyone is impossible and only counted', () => {
  const p = ids(4);
  const avoid = av({ u0: ['u3'], u1: ['u3'], u2: ['u3'] });
  assert.equal(findAssignment(p, avoid), null);
  assert.deepEqual(diagnose(p, avoid), { avoidsEveryone: [], avoidedByEveryone: 1 });
});

test('finds a swap when only two separate pairs work (no single circle possible)', () => {
  const p = ids(4);
  // u0<->u1 and u2<->u3 are the only options
  const avoid = av({ u0: ['u2', 'u3'], u1: ['u2', 'u3'], u2: ['u0', 'u1'], u3: ['u0', 'u1'] });
  const r = findAssignment(p, avoid);
  assertValid(p, avoid, r);
  assert.deepEqual(r, { u0: 'u1', u1: 'u0', u2: 'u3', u3: 'u2' });
});

test('matches brute force on 4000 random small groups', () => {
  const rnd = seeded(42);
  let possible = 0, impossible = 0;
  for (let t = 0; t < 4000; t++) {
    const p = ids(3 + rnd(5)); // 3..7 people
    const density = rnd(80) / 100; // up to 80% of pairs avoided
    const avoid = {};
    for (const g of p) for (const r of p) if (g !== r && rnd(100) < density * 100) (avoid[g] ||= new Set()).add(r);
    const expected = feasible(p, avoid);
    const r = findAssignment(p, avoid, rnd);
    if (expected) { possible++; assertValid(p, avoid, r); } else { impossible++; assert.equal(r, null); }
  }
  assert.ok(possible > 300 && impossible > 300, `both cases exercised (${possible}/${impossible})`);
});

test('large group with many avoids stays fast and valid', () => {
  const p = ids(200);
  const rnd = seeded(7);
  const avoid = {};
  for (const g of p) for (let k = 0; k < 60; k++) (avoid[g] ||= new Set()).add(p[rnd(200)]);
  const t0 = Date.now();
  const r = findAssignment(p, avoid);
  assertValid(p, avoid, r);
  assert.ok(Date.now() - t0 < 2000, 'under 2s');
});

test('results are random, not always the same', () => {
  const p = ids(6);
  const seen = new Set();
  for (let i = 0; i < 50; i++) seen.add(JSON.stringify(findAssignment(p, {})));
  assert.ok(seen.size > 10);
});
