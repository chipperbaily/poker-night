# Hold'em Table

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

## Playing

- **Quick game** deals you in at once: 5 medium bots, $1,000, $5/$10 No Limit.
- **New custom game**: opponents (1-6), difficulty (Easy/Medium/Hard/Mixed), Cash or Tournament, No Limit / Pot Limit / Fixed Limit, starting chips, blinds, what happens when a bot goes broke, bot speed.
- Keyboard: **F** fold, **C** check/call, **R** bet/raise, **Space** next hand.
- The game autosaves after every hand (and when you close the tab). **Save** stores a copy in slot 1-3.
- **Bot table talk (optional):** in ⚙ Settings paste a Claude API key. Bots then chat after hands and answer you in the Chat tab. The key is kept only in your browser. Bots' poker decisions never use it.

## How the code is organised

```
src/
  engine/     Pure poker rules. No UI, no bots, no storage.
    cards.ts, rng.ts          deck, seeded shuffle (saves replay exactly)
    evaluator.ts, fastEval.ts hand ranking + plain-English comparisons
    variants/                 Texas Hold'em defined as data; add Omaha etc. here
    betting/structures.ts     No Limit / Pot Limit / Fixed Limit
    pots.ts                   main and side pots
    game.ts                   the hand state machine (blinds, turns, streets, showdown)
    view.ts                   what ONE player may see (hides others' cards and the deck)
  bots/       Bot brains. Only ever receive a player's view, so they cannot cheat.
    heuristicBot.ts           built-in AI: hand strength, pot odds, personality, reads
    equity.ts, preflop.ts     simulations and starting-hand strength
    opponentModel.ts          learns each player's habits from public actions
    personalities.ts          Rock, Shark, Maniac, Calling Station, Professor, Gambler
    index.ts                  strategy registry: plug in a new bot type here
  session/    A game around the table: cash/tournament, busts, rebuys, history
  storage/    Save slots (localStorage today, swappable later)
  chat/       Optional Claude table talk
  ui/         React screens and components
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
- **New poker variant** (e.g. Omaha): add a `PokerVariant` in `src/engine/variants/` (hole cards, streets, how a hand is made) and register it.
- **New betting rules:** add a `BettingStructure` in `src/engine/betting/structures.ts`.
- **Phone app:** `npm i @capacitor/core @capacitor/cli && npx cap init`, then `npm run build && npx cap add ios` / `android`. The build already uses relative paths for this.
