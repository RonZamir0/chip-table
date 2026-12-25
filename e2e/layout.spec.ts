import { expect, test } from '@playwright/test';
import { addPlayers, bet, notice, pot, problems, SCREENS, tapButton, tile } from './helpers.ts';

const NAMES = ['Ana', 'Ben', 'Maximilianaaaa', 'Dee', 'Eli', 'Fay', 'Gus', 'WWWWWWWWWWWWWW', 'Ivy', 'Jo'];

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
