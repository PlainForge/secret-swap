import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase.js';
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
        <button className="btn link" data-sound="back" onClick={async () => { onClose(); await disablePush(); signOut(auth); }}>Log out</button>
      </div>
    </Sheet>
  );
}
