# Secret Swap 🎁

Secret gift swaps for any occasion. Built with React + Vite + Firebase (Phone Auth, Firestore, Cloud Functions, Hosting).
The look follows the calendar: Christmas (Dec 1–26), New Year, Valentine's, Halloween, or a default theme.
Preview any theme with `?theme=christmas|newyear|valentine|halloween|default`.

## How it works

- **Host:** log in with your phone, fill in host name, group name, description, optional max users and password, and get a 6-character group code.
  Share the code, or tap **Invite** to text one or more numbers the code, password, and a join link. The host can see who was invited and who joined.
- **Join:** log in, enter the code (and password if there is one), and pick a display name the first time.
- **Lock/Unlock:** the host can stop new people from joining.
- **Avoid people (optional, off by default):** the host can turn this on when creating the group, or later with the **🚫 Avoids** switch, as long as the swap hasn't started. Members then tap names they'd rather not get.
  - Each person's avoids are private: Firestore rules let only that person read them, not even the host.
  - Nobody can avoid everyone in the app, and avoids can't be changed once the swap starts.
  - When the host taps **Start**, the server checks that everyone can still be matched. If someone avoids everyone, it names them; if someone is avoided by everyone, it only says so, without a name. The **Swap!** button stays disabled until the problem is fixed.
  - Matching tries one big circle first. If avoids make that impossible, it falls back to a general matching that finds a valid swap whenever one exists ([functions/assign.js](functions/assign.js)).
- **Start swap:** you need at least 3 members. A Cloud Function shuffles everyone into one circle, so nobody gets themselves. Each person can read **only their own** match (enforced by Firestore rules, so this includes the host). The group locks automatically, and everyone gets a text.
- **My Groups:** Ongoing and Swapped tabs, with member counts. Tap the gift to reveal your match.

## Setup (one time)

1. Firebase console → **Authentication → Sign-in method → Phone → Enable**.
   Add test numbers there to develop without real SMS. Add your Hosting domain under **Settings → Authorized domains** if you use a custom domain.
2. Firebase console → **Firestore Database → Create database** (production mode).
3. Upgrade the project to the **Blaze** plan. Cloud Functions require it.
4. (Optional, for real SMS invites and swap texts) create a Twilio account, then:

```powershell
cp functions/.env.example functions/.env   # fill in TWILIO_* and APP_URL
```

Without Twilio, invites open the host's own Messages app pre-filled, and swap results are shown in the app only.

## Swap alerts (push notifications)

Members tap **🔔 Notify me when the swap starts** in a group, or turn alerts on in their profile.
When the host starts the swap, every other member gets a notification. It doesn't say who they got, so nothing is spoiled on a lock screen. Tapping it opens the group.

- **iPhone/iPad:** iOS 16.4+, and only from the home-screen app (Share → Add to Home Screen). In Safari the app shows how to do that instead.
- **Android, desktop Chrome/Edge/Firefox, macOS Safari:** works in the browser.
- Optional: set your own key from Firebase console → Project settings → Cloud Messaging → Web Push certificates in `.env.local` as `VITE_FCM_VAPID_KEY=...`. Without it, Firebase's default key is used.
- Push tokens live in `users/{uid}/pushTokens`, and only their owner can read them. Logging out removes the token for that device.

## Develop

```powershell
npm install
cd functions && npm install && cd ..
npm run dev
```

## Test

```sh
npm test            # unit tests + end-to-end tests
npm run test:unit   # matching logic only (fast)
npm run test:e2e    # real functions + Firestore rules in the local emulators (needs Java)
```

The end-to-end tests run against a throwaway `demo-secret-swap` emulator project, so they never touch live data.
To click through the app against the emulators: start `firebase emulators:start --only auth,firestore,functions --project demo-secret-swap`, then run `VITE_EMULATORS=1 npx vite`.

## Deploy

```powershell
npm run deploy        # builds, then deploys hosting + firestore rules + functions
```

App URL: [https://secret-swap.web.app](https://secret-swap.web.app)

### Automatic deploys (GitHub Actions)

Every push to `main` runs [.github/workflows/deploy.yml](.github/workflows/deploy.yml):

1. **Tests:** unit tests plus end-to-end tests in the Firebase emulators. If anything fails, nothing is deployed.
2. **Deploy:** `npm run deploy -- --force --non-interactive`. `--force` is needed because nobody is there to answer prompts. It also means functions removed from the code are deleted from Firebase.

You can also start a run by hand: **Actions → Deploy to Firebase → Run workflow**.

One-time setup:

1. Google Cloud console → **IAM & Admin → Service accounts** (project `secret-swap`) → **Create service account**, e.g. `github-deploy`. Grant it:
   - Firebase Admin
   - Cloud Functions Admin
   - Service Account User
   - Artifact Registry Administrator
   - API Keys Viewer
   - Service Usage Consumer

   If a deploy fails with "permission denied", the log names the missing permission; add the role that has it.
2. On that service account: **Keys → Add key → Create new key → JSON**. A file downloads.
3. GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - `FIREBASE_SERVICE_ACCOUNT`: paste the whole JSON file. Then delete the downloaded file.
   - `FUNCTIONS_ENV` (optional): paste the contents of `functions/.env` (Twilio settings). Without it, CI deploys the functions with no Twilio settings, so texting stays off.

## Add to iPhone home screen

Open the site in Safari → Share → **Add to Home Screen**. It launches full-screen with its own icon.
Regenerate icons with `npm run icons`.
