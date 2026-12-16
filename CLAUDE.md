# Notes for Claude

Texas Hold'em vs AI bots. TypeScript + React + Vite. See README.md for layout.

- Keep the dependency direction: `ui -> session -> bots -> engine`; `src/lingo` (hand reading, showdown drama) depends only on `engine`. Nothing in `src/engine` may import from other folders.
- Engine functions are pure and return new state; never mutate a GameState in place outside `game.ts` internals (which clone first).
- Bots must only use `BotContext.view` (from `getPlayerView`). Never pass full state, the deck, or `rngState` to a bot or to the chat service.
- After changing rules or bots, run `npm test` and `npm run typecheck`. For bot tuning, `npm run sim` (bb/100 per bot; hard should beat easy).
- Save format: `GameSession.schemaVersion` = 1. If you change the shape of saved data, bump it and add a migration in `src/storage/saves.ts` so old saves still load.
- Claude chat uses model `claude-opus-5-5` with low effort, from the browser with the user's own key (prototype only; move behind a small server before a public release). Chat mode 'local' instead posts to the dev-server plugin `server/claudeCodeChat.ts`, which runs `claude -p` with `--tools ""` in a temp folder; it exists only under `npm run dev`.
