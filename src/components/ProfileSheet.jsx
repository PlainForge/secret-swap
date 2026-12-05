import { signOut } from 'firebase/auth';
import { auth, db } from '../lib/firebase.js';
import { clearIndexedDbPersistence, terminate } from 'firebase/firestore';
import { prettyPhone } from '../lib/phone.js';
import { disablePush } from '../lib/push.js';
import PushButton from './PushButton.jsx';
import { Sheet } from './ui.jsx';
import NameSetup from './NameSetup.jsx';

export default function ProfileSheet({ open, onClose, profile }) {
  return (
    <Sheet open={open} onClose={onClose} title="Your profile">
      <div className="stack">
        <p className="fine">Signed in as {prettyPhone(auth.currentUser?.phoneNumber)}</p>
        <NameSetup compact current={profile?.displayName || ''} onDone={onClose} />
        <PushButton label="Turn on swap alerts" />
        <button className="btn link" data-sound="back" onClick={async () => {
          onClose(); await disablePush(); await signOut(auth);
          // Don't leave this account's groups, wishlists or numbers on the device for the next person.
          Object.keys(localStorage).filter((k) => k.startsWith('ss-phones-')).forEach((k) => localStorage.removeItem(k));
          try { await terminate(db); await clearIndexedDbPersistence(db); } catch { /* best effort */ }
          location.replace('/');
        }}>Log out</button>
      </div>
    </Sheet>
  );
}
