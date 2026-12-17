# Room server

Online rooms for Chipper's Poker Night: a Cloudflare Worker with one Durable
Object per room. The room shuffles, deals and runs the table with the game's
own engine, bots and session code (`src/online/room.ts`), so no player's
browser ever receives anyone else's hidden cards or the deck. Fits in
Cloudflare's free plan.

## Deploy (once)

1. **Cloudflare:** sign in at dash.cloudflare.com, open **Workers & Pages**
   once (if it asks you to pick a `workers.dev` subdomain, pick any name).
2. **API token:** My Profile → API Tokens → Create Token → use the
   **Edit Cloudflare Workers** template → Continue → Create. Copy the token.
3. **Account ID:** on the Workers & Pages page it is shown on the right
   (or in the address bar after `dash.cloudflare.com/`).
4. **GitHub:** repo → Settings → Secrets and variables → Actions →
   New repository secret, twice:
   - `CLOUDFLARE_API_TOKEN` = the token
   - `CLOUDFLARE_ACCOUNT_ID` = the account ID
5. Actions tab → **Deploy room server (Cloudflare)** → Run workflow. The log
   ends with the server's address, like
   `https://poker-night-rooms.<your-subdomain>.workers.dev`.
6. The game already points at `https://poker-night-rooms.micahbennett.workers.dev`
   (`DEPLOYED_ROOM_SERVER` in `src/ui/online/connection.ts`). If the worker's
   name or the subdomain ever changes, update it there
   (or set `VITE_ROOM_SERVER` for the build).

After that, every push to `main` that touches the server or the game rules
deploys it again.

## Run it on your PC

```bash
npm install --prefix worker
npm run rooms      # room server on http://localhost:8787
npm run dev        # the game; under npm run dev it uses the local room server
```

To try it from a phone on the same Wi-Fi: `npm run rooms -- --ip 0.0.0.0` and
`npm run dev -- --host`, then open the PC's address on the phone.

## How it works

- `POST /rooms` makes a room and returns a five-digit code. `GET /rooms/12345`
  says whether it exists. `GET /rooms/12345/ws` is each player's WebSocket.
- A browser keeps a secret token per room, so a reload or a dropped phone
  connection gets the same seat back.
- Whoever is to act has the room's time limit (20/30/60s or none); a player
  who has lost their connection gets a few seconds, then the room checks or
  folds for them. When nobody is connected the table pauses.
- Rooms nobody has used for 12 hours are deleted.

## Friends, invites and the friends leaderboard

The same worker also runs the social hub: `POST /social/<action>` (see `src/online/social.ts` for the messages and `src/online/socialHub.ts` for the logic). Everything lives in one SQLite-backed Durable Object, `SocialHubObject`, so there's no separate database to create. It holds accounts (each device starts as a guest), friends, room invites (30 minutes), one-time device link codes (10 minutes) and weekly scores (big blinds won per game, dollars in blackjack, Monday to Sunday UTC). It never sees cards.

Phone notifications are standard web push, sent straight from the hub to each browser's push service (Google, Apple, Mozilla, Microsoft; no other hosts are accepted). The hub makes its own VAPID key pair the first time it's needed and keeps it in the same database, so there is nothing to set up. A ping goes only to accounts that don't have the game open in front of them (the game closes its live `/social/ws` connection while hidden): invites at most once per 2 minutes per friend, "sat down at a table" at most once per 30 minutes per friend.

### Google and email sign-in (Firebase)

Sign-in is optional; until it's set up, the Account tab offers device link codes instead. Firebase only proves who someone is: the game sends the Firebase ID token once, the worker checks its signature against Google's public keys (`src/firebase.ts`) and links the account.

1. In the [Firebase console](https://console.firebase.google.com), create a project (Analytics off).
2. **Authentication → Sign-in method**: enable **Google** and **Email/Password**.
3. **Authentication → Settings → Authorized domains**: add `chipperbaily.github.io` (localhost is there already).
4. **Project settings → Your apps → Web**: register an app and copy its `firebaseConfig`.
5. Paste that object into `FIREBASE_CONFIG` in `src/ui/social/firebase.ts`, and its `projectId` into `FIREBASE_PROJECT_ID` in `wrangler.jsonc`. These values are public (they ship in every page).
