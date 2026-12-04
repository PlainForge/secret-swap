// Web push via Firebase Cloud Messaging. Each device's token is saved under
// users/{uid}/pushTokens/{token} (owner-only), and the startSwap function sends to them.
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { app, auth, db } from './firebase.js';

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const storeKey = (uid) => `ss-push:${uid}`;
const hasApis = () => 'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window;

export function registerServiceWorker() {
  if ('serviceWorker' in navigator) return navigator.serviceWorker.register('/sw.js').catch(() => null);
  return Promise.resolve(null);
}

// Firebase Messaging is loaded only when needed, so it doesn't slow the first screen.
async function messaging() {
  const m = await import('firebase/messaging');
  return { ...m, instance: m.getMessaging(app) };
}

async function fetchToken() {
  const reg = (await registerServiceWorker()) || (await navigator.serviceWorker.ready);
  const { getToken, instance } = await messaging();
  return getToken(instance, {
    serviceWorkerRegistration: reg,
    vapidKey: import.meta.env.VITE_FCM_VAPID_KEY || undefined, // optional: Firebase's default key is used otherwise
  });
}

async function saveToken(uid, token) {
  const old = localStorage.getItem(storeKey(uid));
  await setDoc(doc(db, 'users', uid, 'pushTokens', token), {
    createdAt: serverTimestamp(),
    ua: navigator.userAgent.slice(0, 200),
  });
  if (old && old !== token) await deleteDoc(doc(db, 'users', uid, 'pushTokens', old)).catch(() => {});
  localStorage.setItem(storeKey(uid), token);
}

/** 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on' */
export async function pushStatus() {
  if (isIOS && !isStandalone()) return hasApis() || 'standalone' in navigator ? 'needs-install' : 'unsupported';
  if (!hasApis()) return 'unsupported';
  const { isSupported } = await import('firebase/messaging');
  if (!(await isSupported().catch(() => false))) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const uid = auth.currentUser?.uid;
  return Notification.permission === 'granted' && uid && localStorage.getItem(storeKey(uid)) ? 'on' : 'off';
}

/** Must be called straight from a tap: iOS only shows the permission prompt for a user gesture. */
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const uid = auth.currentUser.uid;
  await saveToken(uid, await fetchToken());
  return 'on';
}

/** Tokens can rotate; re-check quietly on launch when notifications are already on. */
export async function refreshPush() {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid || !hasApis() || Notification.permission !== 'granted' || !localStorage.getItem(storeKey(uid))) return;
    const token = await fetchToken();
    if (token !== localStorage.getItem(storeKey(uid))) await saveToken(uid, token);
  } catch { /* best effort */ }
}

/** Call before signing out so the next person on this device doesn't get this user's alerts. */
export async function disablePush() {
  const uid = auth.currentUser?.uid;
  const token = uid && localStorage.getItem(storeKey(uid));
  if (!token) return;
  localStorage.removeItem(storeKey(uid));
  await deleteDoc(doc(db, 'users', uid, 'pushTokens', token)).catch(() => {});
  try {
    const { deleteToken, instance } = await messaging();
    await deleteToken(instance);
  } catch { /* ignore */ }
}
