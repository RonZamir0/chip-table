/** A game is its starting state plus every action since. Undo drops the last action and replays. */
import { formatCents } from './format.ts';
import { checkMoney, formatPoints, initialState, isSeated, reduce, type Action, type State } from './money.ts';

export interface Entry { readonly at: number; readonly action: Action }
export interface Round { readonly base: State; readonly log: readonly Entry[] }
/** `previous` is the game before this one, and so on back, so that every New game can be undone. */
export interface Game extends Round { readonly previous: Game | null }
export interface HistoryLine { readonly at: number; readonly text: string }

/** Earlier games are kept up to this many actions, so that saves always fit. The last one is always kept. */
export const MAX_OLD_ACTIONS = 4000;

function trim(game: Game, room: number): Game {
  const left = room - game.log.length;
  const { previous } = game;
  return { ...game, previous: previous && previous.log.length <= left ? trim(previous, left) : null };
}

const states = new WeakMap<Round, State>();

function step(s: State, a: Action): State {
  const next = reduce(s, a);
  const problems = checkMoney(next);
  if (problems.length > 0) throw new Error(`Money check failed after ${a.type}: ${problems.join('; ')}`);
  return next;
}

export const newGameFile = (): Game => ({ base: initialState(), log: [], previous: null });

export function currentState(round: Round): State {
  let s = states.get(round);
  if (!s) {
    s = round.log.reduce((state, e) => step(state, e.action), round.base);
    states.set(round, s);
  }
  return s;
}

export function apply(game: Game, action: Action, at: number): Game {
  const state = step(currentState(game), action);
  const next: Game = action.type === 'newGame'
    ? { base: state, log: [], previous: trim(game, MAX_OLD_ACTIONS) }
    : { ...game, log: [...game.log, { at, action }] };
  states.set(next, state);
  return next;
}

export const isInProgress = (game: Game): boolean => game.log.length > 0;
export const canUndo = (game: Game): boolean => game.log.length > 0 || game.previous !== null;

export function undo(game: Game): { game: Game; undone: string } | null {
  if (game.log.length === 0) {
    return game.previous && { game: game.previous, undone: 'New game' };
  }
  const undone = history(game)[0]?.text ?? '';
  return { game: { ...game, log: game.log.slice(0, -1) }, undone };
}

export function history(round: Round): HistoryLine[] {
  let state = round.base;
  const lines = round.log.map(({ at, action }) => {
    const before = state;
    state = reduce(state, action);
    return { at, text: describe(before, action, state) };
  });
  return lines.reverse();
}

function describe(before: State, a: Action, after: State): string {
  const player = (id: number) => before.players.find((p) => p.id === id);
  const name = (id: number) => player(id)?.name ?? '?';
  // Table order, so the same people always read the same way.
  const names = (ids: readonly number[]) => before.players.filter((p) => ids.includes(p.id)).map((p) => p.name).join(', ');
  const pts = formatPoints;
  switch (a.type) {
    case 'addPlayer': return `${a.name.trim()} joined with ${pts(a.buyIn)}`;
    case 'rename': return `${name(a.id)} is now ${a.name.trim()}`;
    case 'rebuy': {
      const p = player(a.id);
      return p && !isSeated(p) ? `${p.name} came back with ${pts(a.amount)}` : `${name(a.id)} rebought ${pts(a.amount)}`;
    }
    case 'cashOut': return `${name(a.id)} cashed out ${pts(player(a.id)?.stack ?? 0)}`;
    case 'remove': {
      const stack = player(a.id)?.stack ?? 0;
      return stack > 0 ? `${name(a.id)} left with ${pts(stack)}` : `${name(a.id)} left the table`;
    }
    case 'bet': return a.amount === player(a.id)?.stack
      ? `${name(a.id)} went all in with ${pts(a.amount)}`
      : `${name(a.id)} bet ${pts(a.amount)}`;
    case 'payout': {
      if (a.to.length === 1) return `${names(a.to)} won ${pts(a.amount)}`;
      const extra = a.amount % a.to.length;
      const tail = extra && a.remainderTo !== undefined ? `, ${name(a.remainderTo)} gets ${extra} extra` : '';
      return `${names(a.to)} split ${pts(a.amount)}: ${pts(Math.floor(a.amount / a.to.length))} each${tail}`;
    }
    case 'ante': return `Ante ${pts(a.amount)} from ${names(a.ids)}`;
    case 'setChips': return `Chips set to ${after.chips.map((c) => pts(c.value)).join(', ')}`;
    case 'setCashValue': return a.cents === null ? 'Cash value turned off' : `1 point is now worth ${formatCents(a.cents)}`;
    case 'newGame': return 'New game';
  }
}
