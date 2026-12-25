import { formatCents, formatNet, sign } from '../format.ts';
import { formatPoints, isSeated, net, type Player, type State } from '../money.ts';
import type { Context } from './context.ts';
import { h } from './dom.ts';

/** Landscape seats per side: [top, right, bottom, left], by number of players. */
const LANDSCAPE: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, 1], [1, 1, 0, 1], [1, 1, 1, 1], [2, 1, 1, 1],
  [2, 1, 2, 1], [3, 1, 2, 1], [3, 1, 3, 1], [4, 1, 3, 1], [4, 1, 4, 1],
];

/** Shrinks long numbers so they always fit their box. */
export const sizeClass = (text: string): string => (text.length > 9 ? 'long' : text.length > 7 ? 'medium' : 'short');

/** "+240 (+$24.00)". The cash part drops to its own line when space is short. */
export function netView(s: State, n: number): HTMLElement {
  return h('span', { class: n > 0 ? 'net up' : n < 0 ? 'net down' : 'net' },
    h('span', {}, formatNet(n)),
    s.centsPerPoint !== null && n !== 0 && ' ',
    s.centsPerPoint !== null && n !== 0 && h('span', {}, `(${sign(n)}${formatCents(n * s.centsPerPoint)})`));
}

function tile(ctx: Context, p: Player): HTMLElement {
  const { center, state } = ctx;
  const picking = center.mode === 'payout' ? center.to : center.mode === 'ante' ? center.ids : null;
  const picked = picking?.includes(p.id) ?? false;
  const active = picked || (center.mode === 'bet' && center.id === p.id);
  const stack = p.status === 'out' ? 'Cashed out' : formatPoints(p.stack);

  return h('button', {
    class: `tile${active ? ' active' : ''}${p.status === 'out' ? ' out' : ''}`,
    type: 'button',
    'data-player': p.name,
    'aria-pressed': picking ? String(picked) : undefined,
    onclick: () => tapPlayer(ctx, p),
  },
  h('span', { class: 'tile-name' }, p.name),
  h('span', { class: `tile-stack ${p.status === 'out' ? 'long' : sizeClass(stack)}` }, stack),
  netView(state, net(p)),
  picking && h('span', { class: 'tick', 'aria-hidden': 'true' }, picked ? '✓' : ''));
}

function tapPlayer(ctx: Context, p: Player): void {
  const c = ctx.center;
  const toggle = (ids: number[]) => (ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id]);
  if (c.mode === 'payout') ctx.center = { ...c, to: toggle(c.to), remainderTo: null };
  else if (c.mode === 'ante') {
    if (p.status === 'out') ctx.notify(`${p.name} has cashed out.`, 'error');
    else ctx.center = { ...c, ids: toggle(c.ids) };
  } else if (p.status === 'out') openPlayer(ctx, p, false);
  else if (c.mode === 'bet' && c.id === p.id) ctx.center = { mode: 'idle' };
  else ctx.center = { mode: 'bet', id: p.id, amount: 0, keypad: false };
  ctx.render();
}

export function openPlayer(ctx: Context, p: Player, back: boolean): void {
  ctx.dialog = { kind: 'player', id: p.id, name: p.name, rebuy: lastBuyIn(ctx), back };
}

/** The most recent buy-in, as the starting suggestion for the next one. */
export function lastBuyIn(ctx: Context): string {
  for (const { action } of [...ctx.game.log].reverse()) if (action.type === 'addPlayer') return String(action.buyIn);
  return String(ctx.game.base.players[0]?.buyIns ?? 1000);
}

/** Tiles run clockwise from the top left, like seats at a real table. */
export function tableView(ctx: Context, middle: HTMLElement, portrait: boolean): HTMLElement {
  const seated = ctx.state.players.filter(isSeated);
  const n = seated.length;
  const [top, right, bottom, left] = portrait
    ? [Math.ceil(n / 2), 0, Math.floor(n / 2), 0]
    : LANDSCAPE[n] ?? [n, 0, 0, 0];
  const tiles = seated.map((p) => tile(ctx, p));
  const take = (count: number) => tiles.splice(0, count);
  const side = (name: string, list: HTMLElement[]) =>
    list.length > 0 && h('div', { class: `side ${name}`, 'data-count': list.length }, ...list);

  const topTiles = take(top);
  const rightTiles = take(right);
  const bottomTiles = take(bottom).reverse();
  const leftTiles = take(left);
  return h('main', { class: `table${portrait ? ' portrait' : ''}`, 'data-players': n },
    side('top', topTiles), side('left', leftTiles), middle, side('right', rightTiles), side('bottom', bottomTiles));
}
