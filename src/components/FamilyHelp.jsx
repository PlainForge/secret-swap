import { Screen } from './ui.jsx';

// /help/family: how a family gets someone without a phone (a young child, a grandparent…) into the
// swap and to their result. Opens without logging in, so it can be sent to anyone.
const STEPS = [
  {
    icon: '👪',
    title: 'Be in a family first',
    body: 'Open the group, go to People and tap your family. Not in one yet? Tap “Ask to join” and pick your role. The host or a co-host makes someone a parent.',
  },
  {
    icon: '➕',
    title: 'A parent adds them',
    body: 'Parents: tap your family, then “＋ Add a child or relative/friend”. Enter their name and, if you like, their age (it shows instead of a phone number). Not a parent? Ask one of your family’s parents to add them.',
  },
  {
    icon: '📝',
    title: 'Fill in their wishlist',
    body: 'Tap their name and open their wishlist. Parents can add wishes for them, so whoever draws them knows what to get.',
  },
  {
    icon: '🔗',
    title: 'Get their secret link',
    body: 'Parents: tap your family. Under “Secret links”, each person without a phone has their own link. Tap Share to text or AirDrop it, or Copy to paste it anywhere. Only parents in that family can get these links. The host and co-hosts can’t.',
  },
  {
    icon: '🎁',
    title: 'Open it after the swap starts',
    body: 'Before the swap the link says to come back later. Once the host starts the swap, it shows who they’re gifting and that person’s wishlist. For a young child, open it together on your phone or tablet.',
  },
  {
    icon: '🤫',
    title: 'Keep it secret',
    body: 'Anyone with the link can see who that person drew, so give it only to them. Don’t post it in a group chat. Family members never draw each other, so it won’t spoil anything inside your family.',
  },
];

export default function FamilyHelp({ go }) {
  const back = () => (history.length > 1 ? history.back() : go({ name: 'home' }));
  return (
    <Screen title="Family without a phone" onBack={back}>
      <div className="help">
        <p className="lead">
          Kids, grandparents or anyone else in your family without a phone can still take part. Here’s how.
        </p>
        <ol className="help-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="help-step rise" style={{ animationDelay: `${i * 0.05}s` }}>
              <span className="help-num" aria-hidden="true">{s.icon}</span>
              <div>
                <h3>{i + 1}. {s.title}</h3>
                <p>{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="fine">Can’t see the “Secret links” section? Only parents in that family can. Ask the host or a co-host to make you a parent.</p>
        <button className="btn secondary" onClick={back} data-sound="back">Got it</button>
      </div>
    </Screen>
  );
}
