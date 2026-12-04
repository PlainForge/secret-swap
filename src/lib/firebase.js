import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';

// Firebase web config is public by design; security lives in firestore.rules + functions.
export const app = initializeApp({
  apiKey: 'AIzaSyC1e_l9iMqAfC6TiTt2i0oSP-uTJ3WN9Rk',
  authDomain: 'secret-swap.firebaseapp.com',
  projectId: 'secret-swap',
  storageBucket: 'secret-swap.firebasestorage.app',
  messagingSenderId: '734220585786',
  appId: '1:734220585786:web:526da7004d3e9f29265e03',
});

export const auth = getAuth(app);
auth.useDeviceLanguage();
export const db = getFirestore(app);
const functions = getFunctions(app);

const call = (name) => async (data) => (await httpsCallable(functions, name)(data)).data;
export const api = {
  createGroup: call('createGroup'),
  joinGroup: call('joinGroup'),
  peekGroup: call('peekGroup'),
  inviteNumbers: call('inviteNumbers'),
  startSwap: call('startSwap'),
  getGroupPassword: call('getGroupPassword'),
};

export const errMsg = (e) =>
  (e?.message || 'Something went wrong').replace(/^Firebase:\s*/, '').replace(/\s*\(.*\)\.?$/, '');
