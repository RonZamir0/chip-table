import { describe, expect, it } from 'vitest';
import { apply, canUndo, currentState, history, isInProgress, newGameFile, undo } from '../src/game.ts';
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
