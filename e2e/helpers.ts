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
