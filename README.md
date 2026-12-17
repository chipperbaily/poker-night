# Chipper's Poker Night

Texas Hold'em against 1 to 6 AI bots. Runs in a browser now; built to be wrapped as a phone app later (Capacitor).

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # open the link it prints (usually http://localhost:5173)
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Runs all automated tests (rules, hand ranking, side pots, bots, saves) |
| `npm run typecheck` | Checks types across the project |
| `npm run build` | Builds the finished site into `dist/` |
| `npm run sim` | Bots play thousands of hands against each other and print win rates and styles (for tuning) |

## Games

Texas Hold'em, Short Deck (flush beats full house), Omaha, Omaha Hi-Lo (split high/low pots), Seven Card Stud and Five Card Draw. Pick one under **New custom game → Game**; each starts on its usual betting style. The **?** button explains the rules of each.

## Playing with friends

**👥 Play with friends** on the home screen. One person taps **Create a room**, picks the game and stakes, and gets a five-digit room code with a QR code and a link to send. Friends scan it, open the link, or type the code. The host taps **Start game**; bots fill any empty seats, and a friend who joins later takes a bot's seat at the next hand. Everyone sees only their own cards. If a phone drops its connection it rejoins its seat by itself; meanwhile the game checks or folds for that player after a few seconds. The room server runs on Cloudflare's free plan: see [worker/README.md](worker/README.md) to deploy it or run it on your PC (`npm run rooms`).

## Friends and the weekly leaderboard

**👫 Friends** on the home screen. You get a five-digit friend code (like `48213`) and a link to send; a friend who opens the link or types the code is added on both sides. Friends show as online, and when they're sitting in a room there's a **Join** button. In a room's invite box (lobby or 📲 during play), **Invite** pings a friend: an invite pops up on their screen wherever they are in the game. **🏆 Ranked** shows the ranked board (see below); **🎲 Casual** ranks you and your friends by big blinds won this week in casual play (all poker, each game, and blackjack in dollars), resetting every Monday 00:00 UTC, with last week's winner shown. Your account starts as a guest on each device; sign in with Google or email (once Firebase is set up, see [worker/README.md](worker/README.md)) or use a one-time code under **Account** to use it on another device.

**🔔 Notifications** (bottom of the Friends tab): turn them on and your phone gets a ping when a friend invites you or sits down at an online table, even with the game closed; tapping it opens that room. Each kind has its own switch. On iPhone and iPad this works from the Home Screen app (iOS 16.4 or later).

## Ranked and Casual

Everything you play is **🎲 Casual** unless you pick **🏆 Ranked** on the home screen (or the room owner marks a room Ranked).

- **Casual:** every game, fun variations and wild cards, any stakes, the coach, undo and free rebuys. No ranked skill or tier (your ⭐ rating on the home screen still moves). Its weekly friends board is just for fun: most won, most hands, biggest pot.
- **Ranked:** classic games only (Hold'em, Short Deck, Omaha, Omaha Hi-Lo, Stud, Draw), fixed $5/$10 with each game's usual betting, Real table mode forced on (no coach, hints, peeking or undo). Solo ranked tables seat a fixed bot lineup for your tier, and the bots start fresh, so everyone faces the same table.
- **Weekly bankroll:** $1,000 every Monday (00:00 UTC), carried from one ranked game to the next all week, on your account (so your phone and PC share it). Rebuy any time you're out: the first rebuy each week is free, then each costs 10%, 20%... (up to 50%) of a buy-in, taken off your week.
- **Ranked board:** your net for the week in big blinds (shown in dollars), every rebuy counted, with rebuys, 🤖/👥 hands and tier next to each name. You place after 10 ranked hands in the week.
- **Skill rating** never resets. Each hand moves it by how much you beat what's expected against those opponents (Easy bots 1000, Medium 1200, Hard 1400, people 1450), so farming weak tables barely moves it.
- **Tiers** 🥉 Bronze → 🥈 Silver → 🥇 Gold → 💠 Platinum → 💎 Diamond follow your skill in monthly seasons; a bad month costs one tier at most. Higher tiers seat more Hard bots.

Rules live in `src/session/ranked.ts`; the scores in the social hub (`src/online/socialHub.ts`, tables `ranked` and `ranked_week`).

## Playing

- **Quick game** deals you in at once: 5 medium bots, $1,000, $5/$10 No Limit.
- **New custom game**: opponents (1-6), difficulty (Easy/Medium/Hard/Mixed), Cash or Tournament, No Limit / Pot Limit / Fixed Limit, starting chips, blinds, what happens when a bot goes broke, bot speed.
- Keyboard: **F** fold, **C** check/call, **R** bet/raise, **Space** next hand.
- The game autosaves after every hand (and when you close the tab). **Save** stores a copy in slot 1-3.
- **Bot table talk (optional):** in ⚙ Settings → Bot table talk pick one:
  - **Claude Code (this PC):** uses the `claude` command you're already signed in to. No API key. Works only while running `npm run dev` on your computer (the dev server runs `claude -p` with all tools off, one line at a time, model `haiku`; set `HOLDEM_CHAT_MODEL` to change it). If lines don't appear, check the terminal running `npm run dev` for a `[table talk]` warning.
  - **API key:** paste a Claude API key. Kept only in this browser. Works anywhere, including the phone app later.

  Bots' poker decisions never use either one; chat only writes what they say, from public information.
- **Card colors:** ⚙ Settings → Card colors. The default 4-color deck makes clubs green and diamonds blue so spades and clubs are easy to tell apart. "Classic" goes back to red/black.
- **Coach mode:** tap 🎓 in the top bar. On your turn it shows your chance to win, the pot odds you need, and a suggested play with a one-line reason (the suggested button glows; a "🎓 Coach" bet size appears by the slider). In Five Card Draw it suggests which cards to throw. It sees only what you see.
- **Hand replayer:** the results panel shows the coach's marks for your decisions. Tap 🎬 Replay on table (or History → a hand → Replay) and the hand replays step by step on the table itself, with fixed controls underneath (← → keys work too). At each of your decisions the coach marks it ✓ good, ≈ fine or ✗ worth a look, with a tip. Works whether coach mode is on or not.
- **Stats & achievements:** 📊 on the home screen shows your rating chart, style (tight/loose, passive/aggressive), the coach's report card, results per game, winning hands and 20 achievements.
- **Tables:** pick a table on the home screen. Riverboat, High Rollers, Shark Tank and Legends Lounge unlock as your best-ever rating climbs.
- **The regulars:** 24 named characters (Victor "The Viper", Rosa, Slick Sam...) with their own faces, backstories and fixed styles keep turning up at your tables. Hover a face to read about them. After 15 hands together a rivalry forms: ⚔️ Rival, 😈 Nemesis or 🐦 Your pigeon, shown on their seat and in Stats. With table talk on, they remember the grudge.
- **Practice & daily challenge:** 🎯 on the home screen. Eight practice spots (pocket aces, flush draws, river overbets...) deal you into one key decision; the coach grades it and you see how the hand plays out. The daily challenge is a new random spot each day (the same for everyone), with a 🔥 day streak.
- **Bot tells:** when a regular bets or raises they sometimes show a habit (🫨 fidgets, ⏳ thinks a long time, 👀 stares you down...). Each regular has one habit for strong hands and another for weak ones. Easy bots are honest about it, Hard bots often fake it. When their cards get shown, the game notes what was behind the tell; your notes appear on the cue (e.g. 3/4💪) and in Stats.
- **Sound, tables and card backs:** ⚙ Settings. Sound effects (off by default, made in the browser, no files), 5 table colours and 5 card backs. The fancier ones unlock as you earn achievements.
- **Rating and session:** the ⭐ number is your player rating. It moves after every hand by how much you won or lost compared with the blinds (more on Hard, less on Easy), and busting out costs 20 points, so reckless all-ins hurt. The top bar also shows this session's win/loss.

## How the code is organised

```
src/
  engine/     Pure poker rules. No UI, no bots, no storage.
    cards.ts, rng.ts          deck, seeded shuffle (saves replay exactly)
    evaluator.ts, fastEval.ts hand ranking + plain-English comparisons
    variants/                 each game as data: Hold'em, Short Deck, Omaha, Omaha Hi-Lo, Stud, Draw
    betting/structures.ts     No Limit / Pot Limit / Fixed Limit
    pots.ts                   main and side pots
    game.ts                   the hand state machine (blinds, turns, streets, showdown)
    view.ts                   what ONE player may see (hides others' cards and the deck)
  bots/       Bot brains. Only ever receive a player's view, so they cannot cheat.
    heuristicBot.ts           built-in AI: hand strength, pot odds, personality, reads
    handStrength.ts           win chance from one seat's view (shared by bots and coach)
    coach.ts                  coach mode advice for the human
    equity.ts, preflop.ts     simulations and starting-hand strength
    opponentModel.ts          learns each player's habits from public actions
    personalities.ts          Rock, Shark, Maniac, Calling Station, Professor, Gambler
    index.ts                  strategy registry: plug in a new bot type here
  session/    A game around the table: cash/tournament, busts, rebuys, history
  online/     Online rooms: the room's rules and clock, what each player may see, messages
  storage/    Save slots (localStorage today, swappable later)
  (server/claudeCodeChat.ts: dev-server helper for local Claude Code chat)
  chat/       Optional Claude table talk (API key or local Claude Code)
  lingo/      Poker lingo: hand reading, draws, showdown drama, street splashes
  ui/         React screens and components (ui/online: create/join, lobby, connection)
worker/       Room server for online play (Cloudflare Worker + Durable Objects)
tests/        Automated tests
scripts/sim.ts  Bot-vs-bot simulation
```

Rules of thumb that keep it untangled:

1. **The engine never imports from bots, session, storage or ui.** Everything flows one way: `ui -> session -> bots/engine`.
2. **Game state is plain JSON** and every engine function returns a new state, so saving, loading, undo and replays are simple.
3. **Bots get `getPlayerView()`, never the full state.** A test checks this.
4. **A broken bot can't break the game:** illegal or failing bot answers fall back to check/fold.

### Adding things later

- **New bot type** (e.g. an LLM bot): implement `BotStrategy` in `src/bots/types.ts` and call `registerStrategy()`.
- **New poker variant:** add a `PokerVariant` in `src/engine/variants/` and register it. A variant says what is dealt (hole cards, board cards, Stud-style up/down cards per street, a draw round), how a hand is made (`bestHand`, optional `lowHand` for Hi-Lo, optional custom `deck`), and its forced bets (blinds or Stud's ante + bring-in). Then teach the bots its scoring and starting hands in `src/bots/games.ts`.
- **New betting rules:** add a `BettingStructure` in `src/engine/betting/structures.ts`.
- **Phone app:** `npm i @capacitor/core @capacitor/cli && npx cap init`, then `npm run build && npx cap add ios` / `android`. The build already uses relative paths for this.
