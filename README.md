# Chip Table

Replaces the chips, not the cards. You play poker in person, and one shared iPad tracks every stack
and the pot. After the first online visit it works fully offline. There are no accounts, servers,
ads or analytics.

## Using it
- **Add or remove players:** Table → Players. Up to 10 seats, and removing someone frees theirs.
- **Bet:** tap a player, tap chips, tap Bet. *Same* repeats the last bet anyone made.
- **Pay out:** tap the pot, tap the winner, tap Give. Tap two or more winners to split.
- **Rebuy, cash out, rename, remove:** tap a player, then Manage.
- **Undo** reverses the last action, one at a time, including New game. Earlier games stay
  available until about 4,000 actions have been stored.
- **Settle up** shows who pays whom. The pot has to be empty first.

*Cash out* keeps the seat. *Remove* cashes out any chips and frees it. Both still count when you
settle up, which assumes no money has changed hands during the game.

## Running it
Needs Node 22.18 or newer.

```bash
npm install
npx playwright install webkit chromium
npm run dev
```

`npm run dev` has no offline support. To try that, run `npm run build && npm run preview` and open
http://localhost:4173/chip-table/.

Run every check (types, unit and property tests, build, WebKit and Chromium tests):

```bash
npm run check
```

Screenshots are saved to `screenshots/`.

Playwright is pinned to 1.61.0, the newest version that works with the WebKit it offers for macOS 14.
On a newer macOS you can update it.

## Deploying to GitHub Pages
The build only uses relative URLs, so it works at `https://you.github.io/any-repo-name/` with no
configuration. Offline support needs HTTPS, which Pages provides. On a free GitHub plan, Pages needs
a public repository.

1. Push this project to a GitHub repository.
2. In the repository, open Settings → Pages and set Source to **GitHub Actions**.
3. Add this as `.github/workflows/deploy.yml` and push:

```yaml
name: Deploy
on:
  push:
    branches: [main]
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - run: npm test
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
      - id: deployment
        uses: actions/deploy-pages@v4
```

Always open the address with its trailing slash: `https://you.github.io/any-repo-name/`.

**Updates** download in the background and take effect at the next New game, or the next launch if no
game is in progress. They never change a game that is under way.

## Checklist for a real iPad
This has not been tested on a real iPad. Do this once before relying on it, on iPadOS 16.4 or newer:

1. In Safari, open the site. Tap Share → **Add to Home Screen**.
2. While still online, open **Chip Table from the Home Screen icon**. The icon has its own storage,
   so opening it in Safari does not count.
3. Wait for **Ready for offline use** at the bottom right.
4. Add two players and make a bet.
5. Turn on **Airplane Mode**, and make sure Wi-Fi is off too.
6. Force quit: swipe up from the bottom, then swipe Chip Table away.
7. Reopen it from the icon. The bet should still be there, along with "Ready for offline use".
8. Make another bet, tap Undo, then rotate the iPad. Check that nothing zooms or selects text.
9. Tap Table and add a player. Check that the keyboard does not cover the fields.

For game night, set Settings → Display & Brightness → Auto-Lock to Never. The app does not keep the
screen awake.

## Known gaps
- Never tested on a real iPad. The WebKit tests use a desktop build that Playwright froze for
  macOS 14.
- Quitting the whole browser and reopening it offline is tested only in Chromium. In WebKit the tests
  switch the site off and open a new page, because that build cannot keep offline files across a quit.
- Settle up keeps payments few, always fewer than the number of players who are up or down, but it
  does not search for the smallest possible number.
- One device only, with no backup or export.
- Undo has no redo.
- Cash value is in whole cents and dollars only.

## Your data
The game lives only on this iPad, in the Home Screen app's storage. Every action is saved
immediately, in two alternating copies. If the latest is damaged, the one before it loads and a
message says so. Deleting the icon, or clearing Safari's website data, deletes the game.
