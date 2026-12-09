import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from './lib/firebase.js';
import { theme } from './lib/theme.js';
import { refreshPush } from './lib/push.js';
import Particles from './components/Particles.jsx';
import Intro from './components/Intro.jsx';
import Home from './components/Home.jsx';
import Login from './components/Login.jsx';
import NameSetup from './components/NameSetup.jsx';
import HostForm from './components/HostForm.jsx';
import Join from './components/Join.jsx';
import MyGroups from './components/MyGroups.jsx';
import GroupView from './components/GroupView.jsx';
import RevealLink from './components/RevealLink.jsx';
import FamilyHelp from './components/FamilyHelp.jsx';
import ProfileSheet from './components/ProfileSheet.jsx';
import { Screen, Spinner } from './components/ui.jsx';

// --- tiny router: / , /host, /join, /join/CODE, /groups, /g/CODE, /r/TOKEN (secret link, no login) ---
function parse(path = location.pathname) {
  const [, a, b] = path.split('/');
  if (a === 'host') return { name: 'host' };
  if (a === 'groups') return { name: 'groups' };
  if (a === 'join') return { name: 'join', code: (b || '').toUpperCase() };
  if (a === 'g' && b) return { name: 'group', code: b.toUpperCase() };
  if (a === 'r' && b) return { name: 'reveal', token: b };
  if (a === 'help') return { name: 'help' };
  return { name: 'home' };
}
function toPath(r) {
  if (r.name === 'join') return r.code ? `/join/${r.code}` : '/join';
  if (r.name === 'group') return `/g/${r.code}`;
  if (r.name === 'home') return '/';
  if (r.name === 'help') return '/help/family';
  return `/${r.name}`;
}
const REASON = {
  host: 'Log in to host a swap',
  join: 'Log in to join a swap',
  groups: 'Log in to see your groups',
  group: 'Log in to see this group',
};

export default function App() {
  const [route, setRoute] = useState(parse);
  // Secret links skip the intro: whoever opens one just wants to see who they got.
  const [intro, setIntro] = useState(() => sessionStorage.getItem('ss-intro') !== '1' && !['reveal', 'help'].includes(parse().name));
  const [user, setUser] = useState(undefined);
  const [profile, setProfile] = useState(undefined);
  const [profileOpen, setProfileOpen] = useState(false);

  useEffect(() => onAuthStateChanged(auth, setUser), []);
  useEffect(() => { if (user) refreshPush(); }, [user]);
  useEffect(() => {
    if (!user) { setProfile(user === null ? null : undefined); return; }
    return onSnapshot(doc(db, 'profiles', user.uid), (s) => setProfile(s.data() || null), () => setProfile(null));
  }, [user]);
  useEffect(() => {
    const pop = () => setRoute(parse());
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, []);

  const go = useCallback((r, { replace } = {}) => {
    const path = toPath(r);
    if (path !== location.pathname) history[replace ? 'replaceState' : 'pushState'](null, '', path);
    setRoute(r);
  }, []);

  const endIntro = useCallback(() => {
    sessionStorage.setItem('ss-intro', '1');
    setIntro(false);
  }, []);

  let view;
  const home = () => go({ name: 'home' });
  if (intro) view = <Intro onDone={endIntro} />;
  else if (route.name === 'reveal') view = <RevealLink token={route.token} />;
  else if (route.name === 'help') view = <FamilyHelp go={go} />;
  else if (route.name === 'home') view = <Home go={go} profile={profile} onProfile={() => setProfileOpen(true)} />;
  else if (user === undefined || (user && profile === undefined)) view = <div className="screen center-col"><Spinner /></div>;
  else if (!user) view = <Login onBack={home} reason={REASON[route.name]} />;
  else if (!profile?.displayName) view = <Screen title="Almost there" onBack={home}><NameSetup /></Screen>;
  else if (route.name === 'host') view = <HostForm go={go} profile={profile} />;
  else if (route.name === 'join') view = <Join go={go} initialCode={route.code} />;
  else if (route.name === 'groups') view = <MyGroups go={go} />;
  else if (route.name === 'group') view = <GroupView key={route.code} go={go} code={route.code} fresh={route.fresh} />;

  const viewKey = intro ? 'intro' : `${route.name}-${route.code || ''}-${user ? 1 : 0}-${profile?.displayName ? 1 : 0}`;

  return (
    <div className={`app theme-${theme.name}`}>
      <Particles />
      <main className="stage" key={viewKey}>{view}</main>
      {user && <ProfileSheet open={profileOpen} onClose={() => setProfileOpen(false)} profile={profile} />}
    </div>
  );
}
