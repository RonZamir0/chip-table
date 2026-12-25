import { describe, expect, it } from 'vitest';
import {
  checkMoney, initialState, LIMITS, net, reduce, RuleError, settle,
  type Action, type State,
} from '../src/money.ts';

const run = (actions: Action[], from: State = initialState()): State => {
  let s = from;
  for (const a of actions) {
    s = reduce(s, a);
    expect(checkMoney(s)).toEqual([]);
  }
  return s;
};

/** Players get ids 1, 2, 3... in the order they are added. */
const table = (...buyIns: number[]): State =>
  run(buyIns.map((buyIn, i) => ({ type: 'addPlayer', name: `P${i + 1}`, buyIn })));

const stacks = (s: State) => s.players.map((p) => p.stack);
const nets = (s: State) => s.players.map(net);

/** Rejected actions must explain themselves and leave the state untouched. */
const rejects = (s: State, a: Action, message: RegExp) => {
  const before = JSON.stringify(s);
  expect(() => reduce(s, a)).toThrow(RuleError);
  expect(() => reduce(s, a)).toThrow(message);
  expect(JSON.stringify(s)).toBe(before);
};

describe('players', () => {
  it('adds a player with a buy-in', () => {
    const s = table(1000);
    expect(s.players[0]).toMatchObject({ id: 1, name: 'P1', stack: 1000, buyIns: 1000, cashedOut: 0, status: 'playing' });
    expect(net(s.players[0]!)).toBe(0);
  });

  it('trims names and rejects blank, long and duplicate ones', () => {
    const s = run([{ type: 'addPlayer', name: '  Ana  ', buyIn: 10 }]);
    expect(s.players[0]!.name).toBe('Ana');
    rejects(s, { type: 'addPlayer', name: '   ', buyIn: 10 }, /name/i);
    rejects(s, { type: 'addPlayer', name: 'x'.repeat(LIMITS.nameLength + 1), buyIn: 10 }, /name/i);
    rejects(s, { type: 'addPlayer', name: 'ana', buyIn: 10 }, /already/i);
  });

  it.each([0, -5, 1.5, NaN, Infinity, LIMITS.points + 1])('rejects a buy-in of %s', (buyIn) => {
    rejects(initialState(), { type: 'addPlayer', name: 'Ana', buyIn }, /whole number|too large/i);
  });

  it('limits the points in a whole game, however they are bought', () => {
    const s = table(LIMITS.points - 10, 5);
    rejects(s, { type: 'addPlayer', name: 'Big', buyIn: 6 }, /too large/i);
    rejects(s, { type: 'rebuy', id: 2, amount: 6 }, /too large/i);
    rejects(s, { type: 'newGame', ids: [1, 2], buyIn: LIMITS.points - 1 }, /too large/i);
    expect(run([{ type: 'rebuy', id: 2, amount: 5 }], s).players[1]!.stack).toBe(10);
  });

  it('seats at most 10, and removing someone frees the seat', () => {
    const s = table(...Array<number>(10).fill(100));
    rejects(s, { type: 'addPlayer', name: 'Eleventh', buyIn: 100 }, /10/);
    const freed = run([{ type: 'remove', id: 3 }, { type: 'addPlayer', name: 'Eleventh', buyIn: 100 }], s);
    expect(freed.players.filter((p) => p.status !== 'left')).toHaveLength(10);
    expect(freed.players).toHaveLength(11);
    rejects(freed, { type: 'rebuy', id: 3, amount: 100 }, /10/);
  });

  it('never reuses an id', () => {
    const s = run([{ type: 'remove', id: 2 }, { type: 'addPlayer', name: 'New', buyIn: 5 }], table(5, 5));
    expect(s.players.map((p) => p.id)).toEqual([1, 2, 3]);
  });

  it('renames without touching money', () => {
    const s = run([{ type: 'rename', id: 1, name: 'Zoe' }], table(100, 100));
    expect(s.players[0]).toMatchObject({ name: 'Zoe', stack: 100 });
    rejects(s, { type: 'rename', id: 2, name: 'zoe' }, /already/i);
    expect(run([{ type: 'rename', id: 1, name: 'ZOE' }], s).players[0]!.name).toBe('ZOE');
  });

  it('rejects an unknown player', () => {
    rejects(table(100), { type: 'bet', id: 9, amount: 1 }, /player/i);
  });
});

describe('rebuy, cash out and remove', () => {
  it('rebuy raises stack and buy-ins, not net', () => {
    const s = run([{ type: 'bet', id: 1, amount: 100 }, { type: 'rebuy', id: 1, amount: 250 }], table(100, 100));
    expect(s.players[0]).toMatchObject({ stack: 250, buyIns: 350 });
    expect(net(s.players[0]!)).toBe(-100);
  });

  it('cash out takes the whole stack and keeps the net', () => {
    const s = run([
      { type: 'bet', id: 1, amount: 40 },
      { type: 'payout', to: [2], amount: 40 },
      { type: 'cashOut', id: 2 },
    ], table(100, 100));
    expect(s.players[1]).toMatchObject({ stack: 0, cashedOut: 140, buyIns: 100, status: 'out' });
    expect(nets(s)).toEqual([-40, 40]);
    rejects(s, { type: 'cashOut', id: 2 }, /no chips/i);
    rejects(s, { type: 'bet', id: 2, amount: 1 }, /cashed out/i);
    rejects(s, { type: 'ante', ids: [1, 2], amount: 1 }, /cashed out/i);
  });

  it('cash out works mid-hand while chips are in the pot', () => {
    const s = run([{ type: 'bet', id: 1, amount: 30 }, { type: 'cashOut', id: 1 }], table(100, 100));
    expect(s.pot).toBe(30);
    expect(nets(s)).toEqual([-30, 0]);
  });

  it('a cashed-out player can rebuy, and can still be paid from the pot', () => {
    const out = run([{ type: 'bet', id: 1, amount: 30 }, { type: 'cashOut', id: 1 }], table(100, 100));
    const back = run([{ type: 'rebuy', id: 1, amount: 50 }], out);
    expect(back.players[0]).toMatchObject({ stack: 50, buyIns: 150, cashedOut: 70, status: 'playing' });
    const paid = run([{ type: 'payout', to: [1], amount: 30 }], out);
    expect(paid.players[0]).toMatchObject({ stack: 30, status: 'playing' });
  });

  it('removing cashes out what is left and keeps the result for settling', () => {
    const s = run([
      { type: 'bet', id: 1, amount: 60 },
      { type: 'payout', to: [2], amount: 60 },
      { type: 'remove', id: 1 },
    ], table(100, 100));
    expect(s.players[0]).toMatchObject({ stack: 0, cashedOut: 40, status: 'left' });
    expect(settle(s)).toEqual([{ from: 1, to: 2, amount: 60 }]);
    rejects(s, { type: 'remove', id: 1 }, /left/i);
    rejects(s, { type: 'payout', to: [1], amount: 1 }, /left|pot/i);
    expect(run([{ type: 'rebuy', id: 1, amount: 10 }], s).players[0]!.status).toBe('playing');
  });

  it('cannot strand chips in the pot by removing the last player', () => {
    const s = run([{ type: 'bet', id: 1, amount: 60 }, { type: 'remove', id: 2 }], table(100, 100));
    rejects(s, { type: 'remove', id: 1 }, /pot/i);
  });
});

describe('betting', () => {
  it('moves chips to the pot and remembers the bet', () => {
    const s = run([{ type: 'bet', id: 1, amount: 75 }], table(100, 100));
    expect(stacks(s)).toEqual([25, 100]);
    expect(s.pot).toBe(75);
    expect(s.lastBet).toBe(75);
    expect(nets(s).reduce((a, b) => a + b, 0)).toBe(-75);
  });

  it('allows all in, but not one point more', () => {
    const s = table(100, 100);
    rejects(s, { type: 'bet', id: 1, amount: 101 }, /only has 100/i);
    const allIn = run([{ type: 'bet', id: 1, amount: 100 }], s);
    expect(stacks(allIn)).toEqual([0, 100]);
    rejects(allIn, { type: 'bet', id: 1, amount: 1 }, /only has 0/i);
  });

  it.each([0, -1, 2.5, NaN])('rejects a bet of %s', (amount) => {
    rejects(table(100), { type: 'bet', id: 1, amount }, /whole number/i);
  });
});

describe('payout', () => {
  const withPot = (pot: number, players = 3) =>
    run([{ type: 'bet', id: 1, amount: pot }], table(...Array<number>(players).fill(1000)));

  it('gives all or part of the pot to one winner', () => {
    const part = run([{ type: 'payout', to: [2], amount: 30 }], withPot(100));
    expect(part.pot).toBe(70);
    expect(stacks(part)).toEqual([900, 1030, 1000]);
    const all = run([{ type: 'payout', to: [3], amount: 70 }], part);
    expect(all.pot).toBe(0);
    expect(nets(all)).toEqual([-100, 30, 70]);
  });

  it('cannot pay more than the pot', () => {
    rejects(withPot(100), { type: 'payout', to: [2], amount: 101 }, /pot/i);
    rejects(table(100), { type: 'payout', to: [1], amount: 1 }, /pot/i);
  });

  it('splits evenly', () => {
    expect(stacks(run([{ type: 'payout', to: [2, 3], amount: 100 }], withPot(100)))).toEqual([900, 1050, 1050]);
  });

  it.each([[1, [934, 1033, 1033]], [2, [933, 1034, 1033]], [3, [933, 1033, 1034]]])(
    'gives the odd chip of a 3-way split to chosen player %i', (remainderTo, expected) => {
      const s = run([{ type: 'payout', to: [1, 2, 3], amount: 100, remainderTo }], withPot(100));
      expect(stacks(s)).toEqual(expected);
      expect(s.pot).toBe(0);
    });

  it('gives a remainder larger than one to a single player', () => {
    const s = run([{ type: 'payout', to: [1, 2, 3, 4], amount: 103, remainderTo: 4 }], withPot(103, 4));
    expect(stacks(s)).toEqual([922, 1025, 1025, 1028]);
  });

  it('can split part of the pot, for side pots', () => {
    const s = run([{ type: 'payout', to: [2, 3], amount: 60 }], withPot(100));
    expect(s.pot).toBe(40);
  });

  it('insists on a remainder choice from among the winners', () => {
    const s = withPot(101);
    rejects(s, { type: 'payout', to: [2, 3], amount: 101 }, /remainder/i);
    rejects(s, { type: 'payout', to: [2, 3], amount: 101, remainderTo: 1 }, /remainder/i);
  });

  it('rejects no winners, repeated winners and splits too small to divide', () => {
    const s = withPot(100);
    rejects(s, { type: 'payout', to: [], amount: 100 }, /winner/i);
    rejects(s, { type: 'payout', to: [2, 2], amount: 100 }, /twice/i);
    rejects(s, { type: 'payout', to: [1, 2, 3], amount: 2, remainderTo: 1 }, /too small/i);
  });
});

describe('ante', () => {
  it('takes the same amount from the selected players only', () => {
    const s = run([{ type: 'ante', ids: [1, 3], amount: 5 }], table(100, 100, 100));
    expect(stacks(s)).toEqual([95, 100, 95]);
    expect(s.pot).toBe(10);
    expect(s.lastAnte).toBe(5);
    expect(s.lastBet).toBeNull();
  });

  it('names everyone who is short and moves nothing', () => {
    const s = table(100, 3, 100, 4);
    rejects(s, { type: 'ante', ids: [1, 2, 3, 4], amount: 5 }, /P2.*P4/);
    rejects(s, { type: 'ante', ids: [], amount: 5 }, /select/i);
    rejects(s, { type: 'ante', ids: [1, 1], amount: 5 }, /twice/i);
  });
});

describe('chips and cash value', () => {
  it('starts with 1, 5, 10, 25, 100', () => {
    expect(initialState().chips.map((c) => c.value)).toEqual([1, 5, 10, 25, 100]);
  });

  it('changing chips sorts them and never changes a balance', () => {
    const s = run([{ type: 'bet', id: 1, amount: 7 }], table(100, 100));
    const next = run([{ type: 'setChips', chips: [{ value: 50, color: 'red' }, { value: 2, color: 'blue' }] }], s);
    expect(next.chips.map((c) => c.value)).toEqual([2, 50]);
    expect({ ...next, chips: null }).toEqual({ ...s, chips: null });
  });

  it('rejects empty, oversized, duplicate and invalid chip sets', () => {
    const s = initialState();
    const chip = (value: number) => ({ value, color: 'red' as const });
    rejects(s, { type: 'setChips', chips: [] }, /at least one/i);
    rejects(s, { type: 'setChips', chips: Array.from({ length: LIMITS.chips + 1 }, (_, i) => chip(i + 1)) }, /at most/i);
    rejects(s, { type: 'setChips', chips: [chip(5), chip(5)] }, /same value/i);
    rejects(s, { type: 'setChips', chips: [chip(0)] }, /whole number/i);
    rejects(s, { type: 'setChips', chips: [chip(1.5)] }, /whole number/i);
    rejects(s, { type: 'setChips', chips: [chip(LIMITS.chipValue + 1)] }, /at most/i);
  });

  it('sets and clears the cash value without changing balances', () => {
    const s = table(100);
    const on = run([{ type: 'setCashValue', cents: 10 }], s);
    expect(on.centsPerPoint).toBe(10);
    expect(on.players).toEqual(s.players);
    expect(run([{ type: 'setCashValue', cents: null }], on).centsPerPoint).toBeNull();
    rejects(s, { type: 'setCashValue', cents: 0 }, /cent/i);
    rejects(s, { type: 'setCashValue', cents: 0.5 }, /cent/i);
  });
});

describe('new game', () => {
  it('keeps chosen players, chips and cash value, and resets the money', () => {
    const s = run([
      { type: 'setChips', chips: [{ value: 2, color: 'red' }] },
      { type: 'setCashValue', cents: 5 },
      { type: 'bet', id: 1, amount: 60 },
      { type: 'newGame', ids: [1, 3], buyIn: 500 },
    ], table(100, 100, 100));
    expect(s.players.map((p) => [p.name, p.stack, p.buyIns, p.cashedOut])).toEqual([['P1', 500, 500, 0], ['P3', 500, 500, 0]]);
    expect(s).toMatchObject({ pot: 0, lastBet: null, lastAnte: null, centsPerPoint: 5, chips: [{ value: 2, color: 'red' }] });
  });

  it('can start with nobody, and still seats at most 10', () => {
    expect(run([{ type: 'newGame', ids: [], buyIn: 100 }], table(100)).players).toEqual([]);
    const eleven = run([{ type: 'remove', id: 1 }, { type: 'addPlayer', name: 'X', buyIn: 1 }], table(...Array<number>(10).fill(1)));
    rejects(eleven, { type: 'newGame', ids: eleven.players.map((p) => p.id), buyIn: 1 }, /10/);
  });
});

describe('settle', () => {
  /** Builds a finished game with exactly these nets. */
  const withNets = (...wanted: number[]): State => {
    const s = table(...wanted.map(() => 1000));
    const bets: Action[] = wanted.flatMap((n, i) => n < 0 ? [{ type: 'bet' as const, id: i + 1, amount: -n }] : []);
    const wins: Action[] = wanted.flatMap((n, i) => n > 0 ? [{ type: 'payout' as const, to: [i + 1], amount: n }] : []);
    const done = run([...bets, ...wins], s);
    expect(nets(done)).toEqual(wanted);
    return done;
  };

  it('is refused while the pot has chips', () => {
    expect(() => settle(run([{ type: 'bet', id: 1, amount: 1 }], table(10, 10)))).toThrow(/pot/i);
  });

  it('needs no payments when everyone is even', () => {
    expect(settle(withNets(0, 0, 0))).toEqual([]);
  });

  it('matches equal debts first to keep payments few', () => {
    expect(settle(withNets(-300, 200, 300, -200))).toEqual([
      { from: 1, to: 3, amount: 300 }, { from: 4, to: 2, amount: 200 },
    ]);
  });

  it('clears every net in fewer payments than players', () => {
    const wanted = [-500, 120, -30, 410, -7, 7, 0];
    const payments = settle(withNets(...wanted));
    const left = [...wanted];
    for (const p of payments) {
      expect(p.amount).toBeGreaterThan(0);
      left[p.from - 1]! += p.amount;
      left[p.to - 1]! -= p.amount;
    }
    expect(left.every((n) => n === 0)).toBe(true);
    expect(payments.length).toBeLessThan(wanted.length - 1);
  });
});

describe('checkMoney', () => {
  it('notices broken balances', () => {
    const s = table(100, 100);
    expect(checkMoney({ ...s, pot: 1 })).not.toEqual([]);
    expect(checkMoney({ ...s, pot: -1 })).not.toEqual([]);
    const broken = { ...s, players: s.players.map((p, i) => ({ ...p, stack: i ? 200.5 : -0.5 })) };
    expect(checkMoney(broken)).not.toEqual([]);
  });
});
