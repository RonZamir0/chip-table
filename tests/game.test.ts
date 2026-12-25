import { describe, expect, it } from 'vitest';
import { apply, canUndo, currentState, history, isInProgress, MAX_OLD_ACTIONS, newGameFile, undo, type Game } from '../src/game.ts';
import { RuleError, type Action } from '../src/money.ts';

const actions: Action[] = [
  { type: 'addPlayer', name: 'Ana', buyIn: 1000 },
  { type: 'addPlayer', name: 'Ben', buyIn: 1000 },
  { type: 'addPlayer', name: 'Cy', buyIn: 1000 },
  { type: 'rename', id: 3, name: 'Cyd' },
  { type: 'setChips', chips: [{ value: 5, color: 'blue' }] },
  { type: 'setCashValue', cents: 10 },
  { type: 'ante', ids: [1, 2, 3], amount: 5 },
  { type: 'bet', id: 1, amount: 995 },
  { type: 'payout', to: [2], amount: 10 },
  { type: 'payout', to: [2, 3], amount: 1000 },
  { type: 'rebuy', id: 1, amount: 500 },
  { type: 'cashOut', id: 2 },
  { type: 'remove', id: 3 },
  { type: 'newGame', ids: [1, 2], buyIn: 200 },
  { type: 'bet', id: 1, amount: 3 },
  { type: 'payout', to: [1, 2], amount: 3, remainderTo: 2 },
];

describe('undo', () => {
  it('reverses every kind of action exactly, one at a time', () => {
    let g = newGameFile();
    const before: string[] = [];
    for (const [i, a] of actions.entries()) {
      before.push(JSON.stringify(currentState(g)));
      g = apply(g, a, i);
    }
    while (before.length) {
      expect(canUndo(g)).toBe(true);
      const result = undo(g)!;
      g = result.game;
      expect(result.undone).not.toBe('');
      expect(JSON.stringify(currentState(g))).toBe(before.pop());
    }
    expect(canUndo(g)).toBe(false);
    expect(undo(g)).toBeNull();
  });

  it('brings back the whole previous game, with its history, after New game', () => {
    let g = newGameFile();
    for (const a of actions.slice(0, 13)) g = apply(g, a, 0);
    const lines = history(g);
    g = apply(g, { type: 'newGame', ids: [], buyIn: 1 }, 0);
    expect(history(g)).toHaveLength(0);
    expect(history(undo(g)!.game)).toEqual(lines);
  });

  it('goes back through several new games in a row, one step at a time', () => {
    let g = newGameFile();
    for (const a of actions.slice(0, 8)) g = apply(g, a, 0);
    const real = JSON.stringify(currentState(g));
    g = apply(g, { type: 'newGame', ids: [1, 2], buyIn: 1 }, 0);
    const first = JSON.stringify(currentState(g));
    g = apply(g, { type: 'newGame', ids: [1, 2], buyIn: 500 }, 0);
    g = undo(g)!.game;
    expect(JSON.stringify(currentState(g))).toBe(first);
    g = undo(g)!.game;
    expect(JSON.stringify(currentState(g))).toBe(real);
    expect(history(g)).toHaveLength(8);
  });

  it('drops the oldest games, never the last one, once there are too many actions to store', () => {
    const play = (g: Game, bets: number) => {
      for (let i = 0; i < bets; i++) {
        g = apply(g, { type: i % 2 ? 'payout' : 'bet', id: 1, to: [1], amount: 1 } as Action, 0);
      }
      return apply(g, { type: 'newGame', ids: [1], buyIn: 10 }, 0);
    };
    const depth = (g: Game): number => (g.previous ? 1 + depth(g.previous) : 0);
    let g = apply(newGameFile(), actions[0]!, 0);
    for (let i = 0; i < 4; i++) g = play(g, MAX_OLD_ACTIONS / 2);
    expect(depth(g)).toBe(2);
    expect(depth(play(g, MAX_OLD_ACTIONS + 2))).toBe(1);
  });

  it('a refused action changes nothing and is not recorded', () => {
    const g = apply(newGameFile(), actions[0]!, 0);
    const before = JSON.stringify(g);
    expect(() => apply(g, { type: 'bet', id: 1, amount: 1001 }, 1)).toThrow(RuleError);
    expect(JSON.stringify(g)).toBe(before);
  });
});

describe('history', () => {
  it('describes every action in plain words, newest first', () => {
    let g = newGameFile();
    for (const [i, a] of actions.slice(0, 13).entries()) g = apply(g, a, i);
    expect(history(g).map((e) => e.text).reverse()).toEqual([
      'Ana joined with 1,000',
      'Ben joined with 1,000',
      'Cy joined with 1,000',
      'Cy is now Cyd',
      'Chips set to 5',
      '1 point is now worth $0.10',
      'Ante 5 from Ana, Ben, Cyd',
      'Ana went all in with 995',
      'Ben won 10',
      'Ben, Cyd split 1,000: 500 each',
      'Ana rebought 500',
      'Ben cashed out 1,505',
      'Cyd left with 1,495',
    ]);
    expect(history(g)[0]!.at).toBe(12);
  });

  it('does not say someone left with 0 when they had already cashed out', () => {
    let g = newGameFile();
    for (const a of [actions[0]!, { type: 'cashOut', id: 1 }, { type: 'remove', id: 1 }] as Action[]) g = apply(g, a, 0);
    expect(history(g).map((e) => e.text)).toEqual(['Ana left the table', 'Ana cashed out 1,000', 'Ana joined with 1,000']);
  });

  it('says who got the remainder', () => {
    let g = newGameFile();
    for (const a of actions) g = apply(g, a, 0);
    expect(history(g)[0]!.text).toBe('Ana, Ben split 3: 1 each, Ben gets 1 extra');
  });
});

it('is in progress only once something has happened', () => {
  let g = newGameFile();
  expect(isInProgress(g)).toBe(false);
  g = apply(g, actions[0]!, 0);
  expect(isInProgress(g)).toBe(true);
  g = apply(g, { type: 'newGame', ids: [1], buyIn: 5 }, 0);
  expect(isInProgress(g)).toBe(false);
});
