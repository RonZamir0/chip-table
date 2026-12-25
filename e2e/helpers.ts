import { expect, type Page } from '@playwright/test';

export const tile = (page: Page, name: string) => page.locator(`[data-player="${name}"]`);
export const pot = (page: Page) => page.getByTestId('pot');
export const notice = (page: Page) => page.locator('.notice.show');
export const tapButton = (page: Page, name: string | RegExp) =>
  page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).tap();

export async function addPlayers(page: Page, players: [string, number][]): Promise<void> {
  await tapButton(page, 'Table');
  for (const [name, buyIn] of players) {
    await page.locator('#new-name').fill(name);
    await page.locator('#new-buyin').fill(String(buyIn));
    await tapButton(page, 'Add');
    await expect(page.getByRole('button', { name: `Manage ${name}`, exact: true }).last()).toBeVisible();
  }
  await tapButton(page, 'Done');
}

/** Player, chips, confirm. */
export async function bet(page: Page, name: string, ...chips: number[]): Promise<void> {
  await tile(page, name).tap();
  for (const c of chips) await tapButton(page, `Add ${c}`);
  await page.getByTestId('confirm').tap();
}

export async function expectTile(page: Page, name: string, stack: string, net: string): Promise<void> {
  await expect(tile(page, name).locator('.tile-stack')).toHaveText(stack);
  await expect(tile(page, name).locator('.net')).toHaveText(net);
}

export const SCREENS = {
  landscape: { width: 1180, height: 820 },
  // iPad mini with room taken by the status bar, the tightest full-screen case.
  'landscape-small': { width: 1024, height: 744 },
  portrait: { width: 820, height: 1180 },
  'portrait-small': { width: 744, height: 1109 },
};

/** Text cut off by its box, controls off screen or covering each other, and targets under 44pt. */
export const problems = (page: Page) => page.evaluate(() => {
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
