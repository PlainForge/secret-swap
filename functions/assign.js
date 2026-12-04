// Who-gives-to-whom, with optional "avoid" choices.
//
// ids:   member uids
// avoid: { [giverUid]: Set<receiverUid> }  people that giver must not get
// rnd:   (n) => random int in [0, n)  (crypto by default; injectable for tests)
//
// Returns { [giverUid]: receiverUid } with nobody getting themselves or someone they avoid,
// or null when no such assignment exists.
import { randomInt } from 'node:crypto';

export function shuffle(arr, rnd = randomInt) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const blockedBy = (avoid) => (g, r) => g === r || Boolean(avoid[g]?.has(r));

export function findAssignment(ids, avoid = {}, rnd = randomInt) {
  const n = ids.length;
  if (n < 2) return null;
  const blocked = blockedBy(avoid);
  const hasAvoids = ids.some((g) => avoid[g]?.size);

  // 1) Preferred: one big random circle (A→B→C→…→A). Nobody draws the person who drew them,
  //    which feels most like a classic secret swap. Without avoids the first shuffle always works.
  for (let t = 0; t < (hasAvoids ? 300 : 1); t++) {
    const order = shuffle([...ids], rnd);
    if (order.every((g, i) => !blocked(g, order[(i + 1) % n]))) {
      return Object.fromEntries(order.map((g, i) => [g, order[(i + 1) % n]]));
    }
  }

  // 2) Avoids can make a single circle impossible (or just rare) while a valid swap still exists,
  //    e.g. two separate pairs. Find a random perfect matching (Kuhn's augmenting paths), which
  //    succeeds whenever ANY valid assignment exists.
  const options = Object.fromEntries(ids.map((g) => [g, shuffle(ids.filter((r) => !blocked(g, r)), rnd)]));
  const giverOf = new Map(); // receiver -> giver
  const augment = (g, seen) => {
    for (const r of options[g]) {
      if (seen.has(r)) continue;
      seen.add(r);
      if (!giverOf.has(r) || augment(giverOf.get(r), seen)) {
        giverOf.set(r, g);
        return true;
      }
    }
    return false;
  };
  for (const g of shuffle([...ids], rnd)) {
    if (!augment(g, new Set())) return null;
  }
  return Object.fromEntries([...giverOf].map(([r, g]) => [g, r]));
}

// Explains an impossible swap in a way the host can act on.
export function diagnose(ids, avoid = {}) {
  const blocked = blockedBy(avoid);
  return {
    // People who left themselves nobody to get.
    avoidsEveryone: ids.filter((g) => ids.every((r) => blocked(g, r))),
    // People nobody can get. Only counted, never named, so nobody learns they were avoided.
    avoidedByEveryone: ids.filter((r) => ids.every((g) => blocked(g, r))).length,
  };
}
