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
