import { expect, test, type Page } from '@playwright/test';
import { addPlayers, bet, notice, pot, tapButton, tile } from './helpers.ts';

/** Text cut off by its box, controls off screen or covering each other, and targets under 44pt. */
const problems = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const scope = document.querySelector('dialog[open]') ?? document.body;
  const visible = [...scope.querySelectorAll<HTMLElement>('*')].filter((e) => e.checkVisibility() && !e.closest('.notice'));
  for (const e of visible) {
    const what = `${e.className || e.tagName}: "${e.textContent?.slice(0, 40)}"`;
    const inline = getComputedStyle(e).display === 'inline';
    // The longest name in the widest letter may end in an ellipsis. Every other name must fit.
    const ellipsis = e.matches('.tile-name') && e.textContent === 'WWWWWWWWWWWWWW';
    if (!inline && !ellipsis && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0) found.push(`too wide ${what}`);
    if (!inline && e.scrollHeight > e.clientHeight + 1 && !e.matches('.sheet-body, output, h1, h2, .pot-amount, .tile-stack')) found.push(`too tall ${what}`);
  }
  const controls = visible.filter((e) => e.matches('button, input, select'));
  const boxes = controls.map((e) => ({ e, r: e.getBoundingClientRect() }));
  for (const { e, r } of boxes) {
    const what = `"${e.getAttribute('aria-label') ?? e.textContent}"`;
    if (r.width < 44 || r.height < 44) found.push(`small target ${what} ${r.width}x${r.height}`);
    if (!e.closest('.sheet-body') && (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)) found.push(`off screen ${what}`);
  }
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) {
        found.push(`overlap ${a.e.textContent} / ${b.e.textContent}`);
      }
    }
  }
  return found;
});

const NAMES = ['Ana', 'Ben', 'Maximilianaaaa', 'Dee', 'Eli', 'Fay', 'Gus', 'WWWWWWWWWWWWWW', 'Ivy', 'Jo'];
const SCREENS = {
  landscape: { width: 1180, height: 820 },
  // iPad mini with room taken by the status bar, the tightest full-screen case.
  'landscape-small': { width: 1024, height: 744 },
  portrait: { width: 820, height: 1180 },
  'portrait-small': { width: 744, height: 1109 },
};

for (const [name, viewport] of Object.entries(SCREENS)) {
  for (const count of [2, 4, 10]) {
    test(`${count} players, ${name}: nothing cramped, clipped or too small`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const shot = async (step: string) => {
        await page.screenshot({ path: `screenshots/${count}-${name}-${step}.png` });
        expect.soft(await problems(page), step).toEqual([]);
      };
      await page.goto('./');
      if (count === 2) await shot('welcome');
      await addPlayers(page, NAMES.slice(0, count).map((n, i) => [n, i === 1 ? 12_345_678 : 1000 + i * 250]));
      await tapButton(page, 'Table');
      await page.getByRole('tab', { name: 'Cash value' }).tap();
      await page.locator('#cash').fill('0.25');
      await tapButton(page, 'Save');
      await tapButton(page, 'Done');
      await bet(page, 'Ana', 100, 100, 25);
      await tile(page, 'Ben').tap();
      await tapButton(page, 'All in');
      await page.getByTestId('confirm').tap();
      await expect(notice(page)).toHaveCount(0);
      await shot('table');
      await tile(page, 'Ana').tap();
      await tapButton(page, 'Add 25');
      await shot('bet');
      await tapButton(page, 'Type');
      await shot('type');
      await tapButton(page, 'Ante');
      await tapButton(page, 'Add 5');
      await shot('ante');
      await tapButton(page, 'Close');
      await pot(page).tap();
      for (const n of NAMES.slice(0, count === 2 ? 2 : count === 4 ? 4 : 10)) await tile(page, n).tap();
      await shot('split');
      await tapButton(page, 'Custom amount');
      for (const d of ['1', '0', '0', '7']) await tapButton(page, d);
      await shot('split-custom');
      await tapButton(page, 'Close');
      await tapButton(page, 'Table');
      await shot('players');
      await tapButton(page, 'Manage Ben');
      await shot('manage');
      await tapButton(page, 'Back');
      await page.getByRole('tab', { name: 'Chips' }).tap();
      for (const v of [500, 1000, 25000]) {
        await tapButton(page, 'Add chip');
        await page.locator('input[data-chip]').last().fill(String(v));
      }
      await tapButton(page, 'Save chips');
      await shot('chips');
      await tapButton(page, 'New game…');
      await shot('new-game');
      await tapButton(page, 'Cancel');
      await tile(page, 'Ana').tap();
      await shot('eight-chips');
    });
  }
}

test('no zoom, no selection, inputs big enough that iOS does not zoom in', async ({ page }) => {
  await page.goto('./');
  await tapButton(page, 'Table');
  const facts = await page.evaluate(() => ({
    select: getComputedStyle(document.body).webkitUserSelect,
    touch: getComputedStyle(document.body).touchAction,
    font: Math.min(...[...document.querySelectorAll('input')].map((i) => parseFloat(getComputedStyle(i).fontSize))),
    pinchBlocked: !document.dispatchEvent(new Event('gesturestart', { cancelable: true, bubbles: true })),
  }));
  expect(facts).toMatchObject({ select: 'none', touch: 'manipulation', pinchBlocked: true });
  expect(facts.font).toBeGreaterThanOrEqual(16);
});
