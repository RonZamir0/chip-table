import { expect, test } from '@playwright/test';
import { addPlayers, bet, expectTile, notice, pot, tapButton, tile } from './helpers.ts';

test('a full evening: 4 players, 3 hands, undo, reload, cash out, settle up', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000], ['Cy', 1000], ['Dee', 1000]]);

  await tapButton(page, 'Table');
  await page.getByRole('tab', { name: 'Cash value' }).tap();
  await page.locator('#cash').fill('0.10');
  await tapButton(page, 'Save');
  await tapButton(page, 'Done');

  // Hand 1: bet, call with Same, one winner. Three taps per bet.
  await bet(page, 'Ana', 25, 25);
  await expect(pot(page)).toContainText('50');
  await tile(page, 'Ben').tap();
  await tapButton(page, 'Same as last bet');
  await page.getByTestId('confirm').tap();
  await expect(pot(page)).toContainText('100');
  await expectTile(page, 'Ana', '950', '−50 (−$5.00)');
  await pot(page).tap();
  await tile(page, 'Ben').tap();
  await page.getByTestId('confirm').tap();
  await expectTile(page, 'Ben', '1,050', '+50 (+$5.00)');

  // Hand 2: ante, then a split with a remainder. 4 + 3 + 0 = 7 between 2.
  await tapButton(page, 'Ante');
  await tapButton(page, 'Add 1');
  await page.getByTestId('confirm').tap();
  await tile(page, 'Cy').tap();
  await tapButton(page, 'Type');
  await tapButton(page, '3');
  await page.getByTestId('confirm').tap();
  await expect(pot(page)).toContainText('7');
  await pot(page).tap();
  await tile(page, 'Cy').tap();
  await tile(page, 'Dee').tap();
  await expect(page.getByTestId('confirm')).toBeDisabled();
  await page.locator('[data-remainder="Dee"]').tap();
  await page.getByTestId('confirm').tap();
  await expectTile(page, 'Cy', '999', '−1 (−$0.10)');
  await expectTile(page, 'Dee', '1,003', '+3 (+$0.30)');

  // Hand 3: all in, pot paid in two parts.
  await tile(page, 'Ana').tap();
  await tapButton(page, 'All in');
  await page.getByTestId('confirm').tap();
  await expectTile(page, 'Ana', '0', '−1,000 (−$100.00)');
  await bet(page, 'Dee', 100, 100);
  await expect(pot(page)).toContainText('1,149');
  await pot(page).tap();
  await tapButton(page, 'Custom amount');
  for (const d of ['1', '4', '9']) await tapButton(page, d);
  await tile(page, 'Cy').tap();
  await page.getByTestId('confirm').tap();
  await expect(pot(page)).toContainText('1,000');

  // Settling is refused while the pot has chips.
  await tapButton(page, 'Settle up');
  await expect(page.locator('dialog')).not.toBeVisible();
  await expect(notice(page)).toContainText('Pay out the pot');

  await pot(page).tap();
  await tile(page, 'Dee').tap();
  await page.getByTestId('confirm').tap();
  await expectTile(page, 'Dee', '1,803', '+803 (+$80.30)');

  // Undo the last payout, then do it again.
  await tapButton(page, 'Undo');
  await expect(pot(page)).toContainText('1,000');
  await expectTile(page, 'Dee', '803', '−197 (−$19.70)');

  await page.reload();
  await expect(pot(page)).toContainText('1,000');
  await expectTile(page, 'Cy', '1,148', '+148 (+$14.80)');
  await tapButton(page, 'Undo');
  await expect(pot(page)).toContainText('1,149');
  await pot(page).tap();
  await tile(page, 'Dee').tap();
  await page.getByTestId('confirm').tap();
  await expectTile(page, 'Dee', '1,952', '+952 (+$95.20)');

  // Cash out keeps the result on the table.
  await tile(page, 'Dee').tap();
  await tapButton(page, 'Manage Dee');
  await tapButton(page, 'Cash out 1,952');
  await expectTile(page, 'Dee', 'Cashed out', '+952 (+$95.20)');

  // Nets: Ana -1000, Ben +49, Cy -1, Dee +952.
  await tapButton(page, 'Settle up');
  await expect(page.locator('.payments li')).toHaveText([
    'Ana pays Dee$95.20952 points', 'Ana pays Ben$4.8048 points', 'Cy pays Ben$0.101 point',
  ]);
  await page.screenshot({ path: 'screenshots/settle-up.png' });
  await tapButton(page, 'Done');

  await tapButton(page, 'History');
  await expect(page.locator('.history li').first()).toContainText('Dee cashed out 1,952');
  await expect(page.locator('.history')).toContainText('Cy, Dee split 7: 3 each, Dee gets 1 extra');
  await page.screenshot({ path: 'screenshots/history.png' });
  expect(errors).toEqual([]);
});

test('add, remove and bring back players, with a full table at 10', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, Array.from({ length: 10 }, (_, i) => [`P${i + 1}`, 100] as [string, number]));
  await expect(page.locator('.tile')).toHaveCount(10);
  await tapButton(page, 'Table');
  await expect(page.locator('dialog')).toContainText('The table is full at 10');
  await tapButton(page, 'Manage P4');
  await tapButton(page, 'Remove from table');
  await expect(page.locator('dialog')).toContainText('9 of 10 seats taken');
  await page.locator('#new-name').fill('Zed');
  await tapButton(page, 'Add');
  await tapButton(page, 'Manage P1');
  await tapButton(page, 'Remove from table');
  await tapButton(page, 'Bring back P4');
  await page.locator('#rebuy').fill('250');
  await tapButton(page, 'Bring back');
  await tapButton(page, 'Done');
  await expect(page.locator('.tile')).toHaveCount(10);
  await expectTile(page, 'P4', '250', '0');
  await expect(tile(page, 'P1')).toHaveCount(0);
});

test('an ante someone cannot cover names them and moves nothing', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, [['Ana', 100], ['Ben', 3], ['Cy', 100]]);
  await tapButton(page, 'Ante');
  await tapButton(page, 'Add 5');
  await page.getByTestId('confirm').tap();
  await expect(notice(page)).toContainText("Can't cover 5: Ben (3)");
  await expectTile(page, 'Ana', '100', '0');
  await tile(page, 'Ben').tap();
  await page.getByTestId('confirm').tap();
  await expect(pot(page)).toContainText('10');
  await expectTile(page, 'Ben', '3', '0');
});

test('bets over the stack cannot be confirmed', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, [['Ana', 60], ['Ben', 60]]);
  await tile(page, 'Ana').tap();
  await expect(page.getByRole('button', { name: 'Add 100', exact: true })).toBeDisabled();
  await tapButton(page, 'Type');
  await tapButton(page, '6');
  await tapButton(page, '1');
  await expect(page.locator('.panel')).toContainText('Only has 60');
  await expect(page.getByTestId('confirm')).toBeDisabled();
});

test('new chips change the bet buttons and nothing else', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  await tapButton(page, 'Table');
  await page.getByRole('tab', { name: 'Chips' }).tap();
  await page.locator('[data-chip="0"]').fill('500');
  await page.getByRole('button', { name: 'Remove chip' }).nth(1).tap();
  await tapButton(page, 'Save chips');
  await tapButton(page, 'Done');
  await tile(page, 'Ana').tap();
  await expect(page.locator('.chips .chip')).toHaveText(['10', '25', '100', '500']);
  await expectTile(page, 'Ana', '1,000', '0');
});

test('unsaved edits in the Table dialog are kept, not silently dropped', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  await tapButton(page, 'Table');

  // A typed name survives a tap outside, and Done points at Add.
  await page.locator('#new-name').fill('Cy');
  await page.touchscreen.tap(20, 500);
  await expect(page.locator('#new-name')).toHaveValue('Cy');
  await tapButton(page, 'Done');
  await expect(notice(page)).toContainText('Tap Add to seat Cy');
  await page.locator('#new-name').fill('');

  // Done saves a changed chip or cash value, and stays open if it is not valid.
  await page.getByRole('tab', { name: 'Chips' }).tap();
  await page.locator('[data-chip="0"]').fill('0');
  await tapButton(page, 'Done');
  await expect(notice(page)).toContainText('whole number');
  await page.locator('[data-chip="0"]').fill('500');
  await page.getByRole('tab', { name: 'Cash value' }).tap();
  await page.locator('#cash').fill('1000');
  await tapButton(page, 'Save');
  await tapButton(page, 'Save');
  await expect(notice(page)).toHaveText('Cash value saved');
  await page.locator('#cash').fill('0.5');
  await tapButton(page, 'Done');
  await expect(page.locator('dialog')).not.toBeVisible();
  await tile(page, 'Ana').tap();
  await expect(page.locator('.chips .chip')).toHaveText(['5', '10', '25', '100', '500']);
  await tapButton(page, 'Add 100');
  await page.getByTestId('confirm').tap();
  await expectTile(page, 'Ana', '900', '−100 (−$50.00)');

  // Half-edited names do not get in the way of removing someone.
  await tapButton(page, 'Undo');
  await tile(page, 'Ana').tap();
  await tapButton(page, 'Manage Ana');
  await page.locator('#rename').fill('Anna');
  await tapButton(page, 'Remove from table');
  await expect(page.locator('dialog')).not.toBeVisible();
  await expect(page.locator('.tile')).toHaveCount(1);
});

test('new game asks first, keeps the chosen players, and can be undone', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000], ['Cy', 1000]]);
  await bet(page, 'Ana', 100);
  await tapButton(page, 'Table');
  await tapButton(page, 'New game…');
  await expect(page.locator('dialog')).toContainText('still 100 in the pot');
  await tapButton(page, 'Cancel');
  await expect(pot(page)).toContainText('100');
  await tapButton(page, 'Table');
  await tapButton(page, 'New game…');
  await tapButton(page, 'Cy');
  await page.locator('#new-game-buyin').fill('500');
  await tapButton(page, 'Start new game');
  await expect(page.locator('.tile')).toHaveCount(2);
  await expectTile(page, 'Ana', '500', '0');
  await tapButton(page, 'Undo');
  await expect(page.locator('.tile')).toHaveCount(3);
  await expectTile(page, 'Ana', '900', '−100');
});

test('a damaged save falls back to the one before and says so', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  await bet(page, 'Ana', 100);
  await page.evaluate(() => {
    const slots = ['chip-table.a', 'chip-table.b'];
    const newest = slots.sort((x, y) => JSON.parse(localStorage[y]).seq - JSON.parse(localStorage[x]).seq)[0]!;
    localStorage[newest] = localStorage[newest].slice(0, 50);
  });
  await page.reload();
  await expect(notice(page)).toContainText('one before it was loaded');
  await expectTile(page, 'Ana', '1,000', '0');
});

test('a failed save is impossible to miss', async ({ page }) => {
  await page.goto('./');
  await addPlayers(page, [['Ana', 1000], ['Ben', 1000]]);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await bet(page, 'Ana', 100);
  await expect(page.getByRole('alert')).toContainText('could not be saved');
});
