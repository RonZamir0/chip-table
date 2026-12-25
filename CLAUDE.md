# Chip Table

Offline poker chip tracker for one shared iPad. TypeScript + Vite, no runtime dependencies.

## Commands
- `npm run dev`: local dev server (no service worker)
- `npm run check`: everything (types, unit + property tests, build, Playwright)
- `npm test` / `npm run e2e`: just one part
- First time only: `npx playwright install webkit chromium`

## Layout
- `src/money.ts`: pure money rules, `reduce(state, action) -> state`. No DOM, clock or storage.
- `src/game.ts`: action log, undo (by replay) and history text.
- `src/storage.ts`: two alternating, checksummed, versioned save slots.
- `src/ui/`: DOM only. It never does money arithmetic that changes a balance.
- `build/`, `src/sw.js`: service worker and its hashed file list.

## Rules
- Balances are integers. Every change to one goes through `reduce`, which throws `RuleError` and
  changes nothing if the action is not allowed.
- Always true: stacks + pot = buy-ins - cash-outs. `checkMoney` enforces it after every action.
- Saves store actions and replay them. If you change what an existing action does, or its shape,
  bump `SAVE_VERSION` and add a migration.
- Never weaken or delete a test to get a pass. Write money tests before money code.
- No network requests, CDNs, remote fonts or analytics. New runtime dependencies need approval.
- App updates only take effect when no game is in progress.
- Dark only. Touch targets at least 44pt. No hover-only behavior.
- Small commits, each with `npm run check` passing.
