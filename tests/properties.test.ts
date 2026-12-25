import * as fc from 'fast-check';
import { expect, it } from 'vitest';
import { apply, currentState, newGameFile, undo } from '../src/game.ts';
import { net, RuleError, settle, type Action, type State } from '../src/money.ts';

// Mostly players who exist, sometimes ones who may not.
const id = fc.oneof(
  { weight: 9, arbitrary: fc.integer({ min: 1, max: 5 }) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: 13 }) },
);
const amount = fc.oneof(
  { weight: 8, arbitrary: fc.integer({ min: 1, max: 400 }) },
  { weight: 1, arbitrary: fc.integer({ min: -5, max: 5000 }) },
  { weight: 1, arbitrary: fc.constantFrom(0, 0.5, NaN, Infinity, 2 ** 53) },
);
const ids = fc.oneof(
  { weight: 9, arbitrary: fc.uniqueArray(id, { minLength: 1, maxLength: 5 }) },
  { weight: 1, arbitrary: fc.array(id, { maxLength: 5 }) },
);

const action: fc.Arbitrary<Action> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ type: fc.constant('addPlayer' as const), name: fc.stringMatching(/^[a-z]{1,3}$/), buyIn: amount }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('rename' as const), id, name: fc.stringMatching(/^[a-z]{0,3}$/) }) },
  { weight: 2, arbitrary: fc.record({ type: fc.constant('rebuy' as const), id, amount }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('cashOut' as const), id }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('remove' as const), id }) },
  { weight: 9, arbitrary: fc.record({ type: fc.constant('bet' as const), id, amount }) },
  { weight: 6, arbitrary: fc.record({ type: fc.constant('payout' as const), to: ids, amount, remainderTo: id }) },
  { weight: 3, arbitrary: fc.record({ type: fc.constant('ante' as const), ids, amount }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('newGame' as const), ids: fc.uniqueArray(fc.integer({ min: 1, max: 4 }), { minLength: 1 }), buyIn: amount }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('setCashValue' as const), cents: fc.option(amount) }) },
  { weight: 1, arbitrary: fc.record({ type: fc.constant('setChips' as const), chips: fc.array(fc.record({ value: amount, color: fc.constant('red' as const) }), { maxLength: 4 }) }) },
);

// Written out here on purpose, rather than reusing checkMoney, so a bug there cannot hide one here.
const assertMoneyRules = (s: State) => {
  const sum = (f: (p: State['players'][number]) => number) => s.players.reduce((t, p) => t + f(p), 0);
  const all = [s.pot, ...s.players.flatMap((p) => [p.stack, p.buyIns, p.cashedOut])];
  expect(all.every((n) => Number.isSafeInteger(n) && n >= 0)).toBe(true);
  expect(sum((p) => p.stack) + s.pot).toBe(sum((p) => p.buyIns) - sum((p) => p.cashedOut));
  expect(sum(net) + s.pot).toBe(0);
  expect(s.players.filter((p) => p.status !== 'left').length).toBeLessThanOrEqual(10);
};

it('random play never breaks the money rules, and undo retraces every step', () => {
  let accepted = 0;
  fc.assert(fc.property(fc.array(action, { minLength: 20, maxLength: 80 }), (actions) => {
    let game = newGameFile();
    for (const name of ['pa', 'pb', 'pc', 'pd']) game = apply(game, { type: 'addPlayer', name: `${name}!`, buyIn: 300 }, 0);
    const trail: string[] = [];
    for (const a of actions) {
      const before = JSON.stringify(currentState(game));
      try {
        game = apply(game, a, 0);
        trail.push(before);
        accepted++;
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        expect(JSON.stringify(currentState(game))).toBe(before);
      }
      assertMoneyRules(currentState(game));
    }
    // Empty the pot, then check that settling clears every net.
    const end = currentState(game);
    const winner = end.players.find((p) => p.status !== 'left');
    if (winner) {
      const done = end.pot ? currentState(apply(game, { type: 'payout', to: [winner.id], amount: end.pot }, 0)) : end;
      const left = new Map(done.players.map((p) => [p.id, net(p)]));
      const payments = settle(done);
      for (const p of payments) {
        expect(p.amount).toBeGreaterThan(0);
        left.set(p.from, left.get(p.from)! + p.amount);
        left.set(p.to, left.get(p.to)! - p.amount);
      }
      expect([...left.values()].every((n) => n === 0)).toBe(true);
      expect(payments.length).toBeLessThanOrEqual(Math.max(0, done.players.filter((p) => net(p)).length - 1));
    }
    while (trail.length) {
      game = undo(game)!.game;
      expect(JSON.stringify(currentState(game))).toBe(trail.pop());
    }
  }), { numRuns: 400 });
  // Guards against the generator silently producing only refused actions.
  expect(accepted).toBeGreaterThan(5000);
}, 60_000);
