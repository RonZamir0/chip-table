import { chromium, expect, test, webkit, type BrowserContext, type Page } from '@playwright/test';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { writeServiceWorker } from '../build/service-worker.ts';
import { addPlayers, bet, expectTile, pot, problems, SCREENS, tapButton, tile } from './helpers.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const BASE = '/chip-table/';

/** A stand-in for GitHub Pages: static files under a subpath, and it can really be switched off. */
class Site {
  dir = mkdtempSync(join(tmpdir(), 'chip-table-site-'));
  broken = new Set<string>();
  private server: Server | null = null;
  private port = 0;
  constructor() { cpSync('dist', this.dir, { recursive: true }); }
  get url() { return `http://localhost:${this.port}${BASE}`; }

  async start() {
    this.server = createServer((req, res) => {
      const path = new URL(req.url!, 'http://x').pathname;
      const file = path === BASE ? 'index.html' : path.slice(BASE.length);
      try {
        if (!path.startsWith(BASE)) throw new Error('outside the subpath');
        const body = readFileSync(join(this.dir, file));
        res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
        res.end(this.broken.has(file) ? body.subarray(0, 10) : body);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((done) => this.server!.listen(this.port, done));
    this.port = (this.server.address() as AddressInfo).port;
  }

  async stop() {
    const server = this.server;
    this.server = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }

  /** Publishes a new build whose title says "Version 2". */
  publishUpdate() {
    const index = join(this.dir, 'index.html');
    writeFileSync(index, readFileSync(index, 'utf8').replace('<title>Chip Table</title>', '<title>Version 2</title>'));
    writeServiceWorker(this.dir);
  }
}

let site: Site;
let profile: string;
let context: BrowserContext | null;

const isWebkit = () => test.info().project.name === 'webkit-offline';

/**
 * Opens the app, like tapping its Home Screen icon. In Chromium each launch is a new browser on the
 * same saved profile. This WebKit build cannot store anything for service workers in a saved
 * profile, not even for a blank page, so there the browser stays open and only the page is new.
 */
async function open(): Promise<Page> {
  const options = { viewport: { width: 1180, height: 820 }, hasTouch: true };
  if (isWebkit()) context ??= await (await webkit.launch()).newContext(options);
  else context = await chromium.launchPersistentContext(profile, options);
  const page = context.pages()[0] ?? await context.newPage();
  await page.goto(site.url);
  return page;
}
async function quit(): Promise<void> {
  if (isWebkit()) for (const page of context!.pages()) await page.close();
  else await shutDown();
}
async function shutDown(): Promise<void> {
  const browser = context?.browser();
  await context?.close();
  await browser?.close();
  context = null;
}
const offlineLabel = (page: Page) => page.getByTestId('offline');

test.beforeEach(async () => {
  site = new Site();
  profile = mkdtempSync(join(tmpdir(), 'chip-table-profile-'));
  await site.start();
});
test.afterEach(async () => {
  await shutDown();
  await site.stop();
  for (const dir of [site.dir, profile]) rmSync(dir, { recursive: true, force: true });
});

test('load once, go offline, close, reopen and keep playing', async () => {
  let page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  await bet(page, 'Ana', 100);

  // The site is really gone. Chromium also gets told it is offline, but in WebKit that switch breaks
  // Playwright's own navigation, service worker or not.
  await site.stop();
  await quit();
  page = await open();
  if (!isWebkit()) await context!.setOffline(true);
  await expect(fetch(site.url)).rejects.toThrow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await expect(pot(page)).toContainText('100');
  await pot(page).tap();
  await tile(page, 'Ben').tap();
  await page.getByTestId('confirm').tap();
  await expectTile(page, 'Ben', '1,100', '+100');
  await page.screenshot({ path: 'screenshots/offline.png' });

  await page.reload();
  await expectTile(page, 'Ben', '1,100', '+100');
  await tapButton(page, 'Undo');
  await expect(pot(page)).toContainText('100');
  // Styles came from the cache too, not just the page.
  expect(await page.evaluate(() => getComputedStyle(document.body).position)).toBe('fixed');
  expect(errors).toEqual([]);
});

test('everything built is stored, and nothing is fetched from anywhere else', async () => {
  const outside: string[] = [];
  const page = await open();
  page.on('request', (r) => { if (!r.url().startsWith(site.url)) outside.push(r.url()); });
  await page.reload();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  const stored = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) urls.push(r.url);
    return urls;
  });
  const built = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== 'sw.js');
  expect(built.length).toBeGreaterThan(5);
  for (const f of built) {
    const path = join(f.parentPath, f.name).replace(/^dist\//, '');
    expect(stored).toContain(site.url + path);
  }
  expect(outside).toEqual([]);
});

test('an update never lands mid-game, even after quitting, and arrives with the next new game', async () => {
  let page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  await bet(page, 'Ana', 100);

  site.publishUpdate();
  await page.reload();
  // Wait until the update has really been downloaded, so that not seeing it means something.
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(3);
  await page.reload();
  await expect(page).toHaveTitle('Chip Table');
  await quit();
  page = await open();
  await expect(page).toHaveTitle('Chip Table');
  await expect(pot(page)).toContainText('100');
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');

  await tapButton(page, 'Table');
  await tapButton(page, 'New game…');
  await tapButton(page, 'Start new game');
  await expect(page).toHaveTitle('Version 2');
  await expect(page.locator('.tile')).toHaveCount(2);
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(2);

  // The game before the update can still be brought back.
  await tapButton(page, 'Undo');
  await expect(pot(page)).toContainText('100');

  await site.stop();
  await page.reload();
  await expect(page).toHaveTitle('Version 2');
});

test('does not claim to be ready when a file did not download properly', async () => {
  site.broken.add('icon-512.png');
  const page = await open();
  await expect(offlineLabel(page)).toHaveText('Not ready for offline use');
  site.broken.clear();
  await page.reload();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
});

test('notices a missing file, and repairs it when online', async () => {
  const page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  const removeOne = () => page.evaluate(async () => {
    for (const name of await caches.keys()) await (await caches.open(name)).delete('icon-512.png');
  });
  await removeOne();
  await site.stop();
  await page.reload();
  await expect(offlineLabel(page)).toHaveText('Not ready for offline use');
  await site.start();
  await page.reload();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
});

test('notices a stored file that was changed', async () => {
  const page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      if (await cache.match('icon-512.png')) await cache.put('icon-512.png', new Response('damaged'));
    }
  });
  await site.stop();
  await page.reload();
  await expect(offlineLabel(page)).toHaveText('Not ready for offline use');
});

test('a new game started while an update is still installing does not lose that update', async () => {
  const page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  site.publishUpdate();
  // Ask the current version to switch at the exact moment the new version's storage appears.
  await page.evaluate(async () => {
    const old = navigator.serviceWorker.controller!;
    const registration = (await navigator.serviceWorker.getRegistration())!;
    void registration.update();
    while ((await caches.keys()).length < 3) await new Promise((r) => setTimeout(r, 0));
    await new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = resolve;
      old.postMessage('use-latest', [port2]);
    });
  });
  await expect.poll(() => page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return !r?.installing && !r?.waiting && r?.active?.state === 'activated';
  })).toBe(true);
  await page.reload().catch(() => {});
  await expect(page).toHaveTitle('Version 2');
});

test('an update whose files went missing is downloaded again', async () => {
  const page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  const mine = await page.evaluate(() => caches.keys());
  site.publishUpdate();
  await page.reload();
  await expect.poll(() => page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return (await caches.keys()).length === 3 && !r?.installing && !r?.waiting;
  })).toBe(true);
  await page.evaluate(async (keep) => {
    for (const name of await caches.keys()) if (!keep.includes(name)) await caches.delete(name);
  }, mine);
  const newGame = async () => {
    await tapButton(page, 'Table');
    await tapButton(page, 'New game…');
    await tapButton(page, 'Start new game');
  };
  await newGame();
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(3);
  await expect(page).toHaveTitle('Chip Table');
  await page.reload();
  await expect(page).toHaveTitle('Version 2');
});

test('an update never reloads the page while saving is failing', async () => {
  const page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  site.publishUpdate();
  await page.reload();
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).length)).toBe(3);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await bet(page, 'Ana', 100, 100);
  await tapButton(page, 'Table');
  await tapButton(page, 'New game…');
  await tapButton(page, 'Start new game');
  await expect(page.getByRole('alert')).toContainText('could not be saved');
  await page.waitForTimeout(500);
  await expect(page).toHaveTitle('Chip Table');
  await tapButton(page, 'Undo');
  await expect(pot(page)).toContainText('200');
});

test('the offline label fits on every screen size', async () => {
  const page = await open();
  await expect(offlineLabel(page)).toHaveText('Ready for offline use');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  for (const [name, size] of Object.entries(SCREENS)) {
    await page.setViewportSize(size);
    expect(await problems(page), name).toEqual([]);
    // Read in one step, because turning the screen redraws the bar.
    const label = await page.evaluate(() => {
      const { right, height } = document.querySelector('.offline')!.getBoundingClientRect();
      return { right, height };
    });
    expect(label.right, name).toBeLessThanOrEqual(size.width);
    expect(label.height, name).toBeLessThan(44);
    await page.screenshot({ path: `screenshots/offline-label-${name}.png` });
  }
});
