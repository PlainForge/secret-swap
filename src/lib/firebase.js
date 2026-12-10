import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, httpsCallable, connectFunctionsEmulator } from 'firebase/functions';

// Local testing only: `VITE_EMULATORS=1 npx vite` talks to the Firebase emulators (demo project).
// Production builds never set this, so the branch below is removed from the live bundle.
const EMU = import.meta.env.VITE_EMULATORS === '1';

// Firebase web config is public by design; security lives in firestore.rules + functions.
export const app = initializeApp({
  apiKey: 'AIzaSyC1e_l9iMqAfC6TiTt2i0oSP-uTJ3WN9Rk',
  authDomain: 'secret-swap.firebaseapp.com',
  projectId: EMU ? 'demo-secret-swap' : 'secret-swap',
  storageBucket: 'secret-swap.firebasestorage.app',
  messagingSenderId: '734220585786',
  appId: '1:734220585786:web:526da7004d3e9f29265e03',
});

export const auth = getAuth(app);
auth.useDeviceLanguage();
// Keep a copy of what's been loaded on the device (IndexedDB), so groups and wishlists show
// instantly from the cache and then update live, instead of waiting on the network every time.
// Works in Safari and home-screen apps; if storage isn't available (e.g. some private modes)
// Firestore quietly falls back to memory.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
const functions = getFunctions(app);
if (EMU) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

const call = (name) => async (data) => (await httpsCallable(functions, name)(data)).data;
export const api = {
  createGroup: call('createGroup'),
  joinGroup: call('joinGroup'),
  peekGroup: call('peekGroup'),
  inviteNumbers: call('inviteNumbers'),
  startSwap: call('startSwap'),
  checkSwap: call('checkSwap'),
  getGroupPassword: call('getGroupPassword'),
  groupPhones: call('groupPhones'),
  manageGroup: call('manageGroup'),
  guestLink: call('guestLink'),
  revealLink: call('revealLink'),
  syncMyName: call('syncMyName'),
  allGuestLinks: call('allGuestLinks'),
};

export const errMsg = (e) =>
  (e?.message || 'Something went wrong').replace(/^Firebase:\s*/, '').replace(/\s*\(.*\)\.?$/, '');
