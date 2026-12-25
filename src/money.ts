/** The money rules. Pure: no DOM, clock, randomness or storage. */

export const CHIP_COLORS = ['ivory', 'red', 'blue', 'green', 'violet', 'amber', 'teal', 'pink'] as const;
export type ChipColor = (typeof CHIP_COLORS)[number];

export interface Chip { readonly value: number; readonly color: ChipColor }

/** `out` cashed out but kept the seat. `left` gave up the seat, but still counts when settling. */
export type Status = 'playing' | 'out' | 'left';

export interface Player {
  readonly id: number;
  readonly name: string;
  readonly stack: number;
  readonly buyIns: number;
  readonly cashedOut: number;
  readonly status: Status;
}

export interface State {
  readonly players: readonly Player[];
  readonly pot: number;
  readonly chips: readonly Chip[];
  readonly centsPerPoint: number | null;
  readonly lastBet: number | null;
  readonly lastAnte: number | null;
  readonly nextId: number;
}

export type Action =
  | { type: 'addPlayer'; name: string; buyIn: number }
  | { type: 'rename'; id: number; name: string }
  | { type: 'rebuy'; id: number; amount: number }
  | { type: 'cashOut'; id: number }
  | { type: 'remove'; id: number }
  | { type: 'bet'; id: number; amount: number }
  | { type: 'payout'; to: readonly number[]; amount: number; remainderTo?: number }
  | { type: 'ante'; ids: readonly number[]; amount: number }
  | { type: 'setChips'; chips: readonly Chip[] }
  | { type: 'setCashValue'; cents: number | null }
  | { type: 'newGame'; ids: readonly number[]; buyIn: number };

export interface Payment { from: number; to: number; amount: number }

export const LIMITS = {
  seats: 10,
  chips: 8,
  nameLength: 14,
  /** Most points a whole game can hold. Keeps cash totals exact and numbers readable. */
  points: 999_999_999,
  cents: 100_000,
  chipValue: 1_000_000,
} as const;

/** An action that is not allowed. The message is written for the people at the table. */
export class RuleError extends Error {}

const fail = (message: string): never => { throw new RuleError(message); };

export const net = (p: Player): number => p.stack + p.cashedOut - p.buyIns;
export const isSeated = (p: Player): boolean => p.status !== 'left';
export const formatPoints = (n: number): string => n.toLocaleString('en-US');

export const initialState = (): State => ({
  players: [],
  pot: 0,
  chips: [
    { value: 1, color: 'ivory' },
    { value: 5, color: 'red' },
    { value: 10, color: 'blue' },
    { value: 25, color: 'green' },
    { value: 100, color: 'violet' },
  ],
  centsPerPoint: null,
  lastBet: null,
  lastAnte: null,
  nextId: 1,
});

function checkAmount(n: number, what: string): void {
  if (!Number.isInteger(n) || n < 1) fail(`${what} must be a whole number of at least 1.`);
  if (n > LIMITS.points) fail(`${what} is too large.`);
}

function find(s: State, id: number): Player {
  return s.players.find((p) => p.id === id) ?? fail('That player is not in this game.');
}

function findSeated(s: State, id: number): Player {
  const p = find(s, id);
  return isSeated(p) ? p : fail(`${p.name} has left the table.`);
}

function findPlaying(s: State, id: number): Player {
  const p = findSeated(s, id);
  return p.status === 'playing' ? p : fail(`${p.name} has cashed out. Rebuy to keep playing.`);
}

function noRepeats(ids: readonly number[]): void {
  if (new Set(ids).size !== ids.length) fail('The same player was picked twice.');
}

function cleanName(s: State, raw: string, ownId?: number): string {
  const name = raw.trim();
  if (!name) fail('Enter a name.');
  if (name.length > LIMITS.nameLength) fail(`Keep the name to ${LIMITS.nameLength} letters.`);
  if (s.players.some((p) => p.id !== ownId && p.name.toLowerCase() === name.toLowerCase())) {
    fail(`${name} is already in this game.`);
  }
  return name;
}

function checkRoomForPoints(s: State, extra: number): void {
  if (s.players.reduce((t, p) => t + p.buyIns, 0) + extra > LIMITS.points) {
    fail('That buy-in is too large for this game.');
  }
}

function checkSeat(s: State): void {
  if (s.players.filter(isSeated).length >= LIMITS.seats) fail(`The table is full (${LIMITS.seats} players).`);
}

const update = (s: State, id: number, change: (p: Player) => Partial<Player>): State => ({
  ...s,
  players: s.players.map((p) => (p.id === id ? { ...p, ...change(p) } : p)),
});

/** Applies one action. Throws RuleError, changing nothing, if it is not allowed. */
export function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'addPlayer': {
      const name = cleanName(s, a.name);
      checkAmount(a.buyIn, 'The buy-in');
      checkSeat(s);
      checkRoomForPoints(s, a.buyIn);
      const player: Player = { id: s.nextId, name, stack: a.buyIn, buyIns: a.buyIn, cashedOut: 0, status: 'playing' };
      return { ...s, players: [...s.players, player], nextId: s.nextId + 1 };
    }

    case 'rename': {
      findSeated(s, a.id);
      const name = cleanName(s, a.name, a.id);
      return update(s, a.id, () => ({ name }));
    }

    case 'rebuy': {
      const player = find(s, a.id);
      checkAmount(a.amount, 'The rebuy');
      if (!isSeated(player)) checkSeat(s);
      checkRoomForPoints(s, a.amount);
      return update(s, a.id, (p) => ({ stack: p.stack + a.amount, buyIns: p.buyIns + a.amount, status: 'playing' }));
    }

    case 'cashOut': {
      const player = findSeated(s, a.id);
      if (player.stack === 0) fail(`${player.name} has no chips to cash out.`);
      return update(s, a.id, (p) => ({ stack: 0, cashedOut: p.cashedOut + p.stack, status: 'out' }));
    }

    case 'remove': {
      findSeated(s, a.id);
      if (s.pot > 0 && s.players.filter(isSeated).length === 1) {
        fail('Pay out the pot before removing the last player.');
      }
      return update(s, a.id, (p) => ({ stack: 0, cashedOut: p.cashedOut + p.stack, status: 'left' }));
    }

    case 'bet': {
      const player = findPlaying(s, a.id);
      checkAmount(a.amount, 'The bet');
      if (a.amount > player.stack) fail(`${player.name} only has ${formatPoints(player.stack)}.`);
      return { ...update(s, a.id, (p) => ({ stack: p.stack - a.amount })), pot: s.pot + a.amount, lastBet: a.amount };
    }

    case 'payout': {
      if (a.to.length === 0) fail('Pick a winner.');
      noRepeats(a.to);
      checkAmount(a.amount, 'The payout');
      if (a.amount > s.pot) fail(`The pot only has ${formatPoints(s.pot)}.`);
      for (const id of a.to) findSeated(s, id);
      const share = Math.floor(a.amount / a.to.length);
      const remainder = a.amount % a.to.length;
      if (share === 0) fail('That amount is too small to split.');
      if (remainder > 0 && (a.remainderTo === undefined || !a.to.includes(a.remainderTo))) {
        fail(`Choose which winner gets the remainder of ${remainder}.`);
      }
      return {
        ...s,
        pot: s.pot - a.amount,
        players: s.players.map((p) => a.to.includes(p.id)
          ? { ...p, stack: p.stack + share + (p.id === a.remainderTo ? remainder : 0), status: 'playing' }
          : p),
      };
    }

    case 'ante': {
      if (a.ids.length === 0) fail('Select who pays the ante.');
      noRepeats(a.ids);
      checkAmount(a.amount, 'The ante');
      const short = a.ids.map((id) => findPlaying(s, id)).filter((p) => p.stack < a.amount);
      if (short.length > 0) {
        fail(`Can't cover ${formatPoints(a.amount)}: ${short.map((p) => `${p.name} (${formatPoints(p.stack)})`).join(', ')}. Nobody paid.`);
      }
      return {
        ...s,
        pot: s.pot + a.amount * a.ids.length,
        lastAnte: a.amount,
        players: s.players.map((p) => (a.ids.includes(p.id) ? { ...p, stack: p.stack - a.amount } : p)),
      };
    }

    case 'setChips': {
      if (a.chips.length === 0) fail('Keep at least one chip.');
      if (a.chips.length > LIMITS.chips) fail(`Use at most ${LIMITS.chips} chips.`);
      for (const c of a.chips) {
        checkAmount(c.value, 'Each chip value');
        if (c.value > LIMITS.chipValue) fail(`Chips can be worth at most ${formatPoints(LIMITS.chipValue)}.`);
      }
      if (new Set(a.chips.map((c) => c.value)).size !== a.chips.length) fail('Two chips have the same value.');
      const chips = a.chips.map(({ value, color }) => ({ value, color })).sort((x, y) => x.value - y.value);
      return { ...s, chips };
    }

    case 'setCashValue': {
      if (a.cents !== null && (!Number.isInteger(a.cents) || a.cents < 1 || a.cents > LIMITS.cents)) {
        fail(`The cash value must be from 1 cent to $${formatPoints(LIMITS.cents / 100)}, in whole cents.`);
      }
      return { ...s, centsPerPoint: a.cents };
    }

    case 'newGame': {
      noRepeats(a.ids);
      if (a.ids.length > LIMITS.seats) fail(`The table seats ${LIMITS.seats} players.`);
      const kept = a.ids.map((id) => find(s, id));
      if (kept.length > 0) {
        checkAmount(a.buyIn, 'The buy-in');
        if (a.buyIn * kept.length > LIMITS.points) fail('That buy-in is too large for this game.');
      }
      return {
        ...initialState(),
        chips: s.chips,
        centsPerPoint: s.centsPerPoint,
        players: kept.map((p, i) => ({
          id: i + 1, name: p.name, stack: a.buyIn, buyIns: a.buyIn, cashedOut: 0, status: 'playing',
        })),
        nextId: kept.length + 1,
      };
    }
  }
}

/** Who pays whom so that everyone ends even. Never more payments than (players who are up or down) - 1. */
export function settle(s: State): Payment[] {
  if (s.pot > 0) fail('Pay out the pot before settling up.');
  const owing = s.players.filter((p) => net(p) < 0).map((p) => ({ id: p.id, amount: -net(p) }));
  const owed = s.players.filter((p) => net(p) > 0).map((p) => ({ id: p.id, amount: net(p) }));
  const payments: Payment[] = [];
  const pay = (from: { id: number; amount: number }, to: { id: number; amount: number }) => {
    const amount = Math.min(from.amount, to.amount);
    if (amount === 0) return;
    payments.push({ from: from.id, to: to.id, amount });
    from.amount -= amount;
    to.amount -= amount;
  };
  // A debt that exactly matches a win clears two people with one payment.
  for (const from of owing) {
    const match = owed.find((to) => to.amount === from.amount);
    if (match) pay(from, match);
  }
  // Then the biggest debt pays the biggest win. Every payment clears at least one person.
  const biggest = (list: { id: number; amount: number }[]) => list.reduce((a, b) => (b.amount > a.amount ? b : a));
  while (owing.some((x) => x.amount > 0)) pay(biggest(owing), biggest(owed));
  return payments;
}

/** Describes anything that breaks the money rules. An empty list means the state is sound. */
export function checkMoney(s: State): string[] {
  const problems: string[] = [];
  const whole = (n: number, what: string) => {
    if (!Number.isSafeInteger(n) || n < 0) problems.push(`${what} is ${n}`);
  };
  whole(s.pot, 'pot');
  for (const p of s.players) {
    whole(p.stack, `${p.name} stack`);
    whole(p.buyIns, `${p.name} buy-ins`);
    whole(p.cashedOut, `${p.name} cash-outs`);
    if (p.status !== 'playing' && p.stack !== 0) problems.push(`${p.name} is ${p.status} but holds chips`);
  }
  const sum = (f: (p: Player) => number) => s.players.reduce((t, p) => t + f(p), 0);
  if (sum((p) => p.stack) + s.pot !== sum((p) => p.buyIns) - sum((p) => p.cashedOut)) {
    problems.push('stacks + pot does not equal buy-ins - cash-outs');
  }
  if (sum(net) + s.pot !== 0) problems.push('nets do not sum to minus the pot');
  return problems;
}
