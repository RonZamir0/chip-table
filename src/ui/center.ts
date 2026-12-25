import { formatCents } from '../format.ts';
import { formatPoints, isSeated, LIMITS, type Chip, type Player } from '../money.ts';
import type { Center, Context } from './context.ts';
import { openPlayers } from './dialogs.ts';
import { h, type Child } from './dom.ts';
import { openPlayer, sizeClass } from './table.ts';

const pts = formatPoints;

/** 25000 -> "25K", but only when nothing is lost. */
export function chipLabel(value: number): string {
  if (value >= 1_000_000 && value % 1_000_000 === 0) return `${value / 1_000_000}M`;
  if (value >= 10_000 && value % 1000 === 0) return `${value / 1000}K`;
  return String(value);
}

export function chipFace(chip: Chip, props: Parameters<typeof h>[1] = {}): HTMLButtonElement {
  const label = chipLabel(chip.value);
  return h('button', { type: 'button', class: `chip ${chip.color} len${label.length}`, ...props }, h('span', {}, label));
}

const button = (label: string, onclick: () => void, props: Parameters<typeof h>[1] = {}) =>
  h('button', { type: 'button', class: 'btn', onclick, ...props }, label);

export function centerView(ctx: Context): HTMLElement {
  switch (ctx.center.mode) {
    case 'idle': return idle(ctx);
    case 'bet': return bet(ctx, ctx.center);
    case 'payout': return payout(ctx, ctx.center);
    case 'ante': return ante(ctx, ctx.center);
  }
}

function idle(ctx: Context): HTMLElement {
  const { pot, centsPerPoint, players } = ctx.state;
  if (pot === 0 && players.filter(isSeated).length < 2) {
    return h('section', { class: 'center welcome' },
      h('h1', {}, 'Chip Table'),
      h('p', {}, `Add 2 to ${LIMITS.seats} players to start.`),
      button('Add players', () => openPlayers(ctx), { class: 'btn primary' }));
  }
  return h('section', { class: 'center' },
    h('button', {
      type: 'button', class: `pot${pot === 0 ? ' empty' : ''}`, 'data-testid': 'pot',
      onclick: () => {
        if (pot === 0) ctx.notify('The pot is empty. Tap a player to bet.');
        else ctx.center = { mode: 'payout', to: [], amount: null, remainderTo: null, keypad: false };
        ctx.render();
      },
    },
    h('span', { class: 'pot-label' }, 'Pot'),
    h('span', { class: `pot-amount ${sizeClass(pts(pot))}` }, pts(pot)),
    centsPerPoint !== null && pot > 0 && h('span', { class: 'pot-cash' }, formatCents(pot * centsPerPoint)),
    h('span', { class: 'pot-hint' }, pot === 0 ? 'Tap a player to bet' : 'Tap to pay out')));
}

interface PanelOptions {
  title: string;
  detail: Child;
  amount: number;
  error: string | null;
  chips: boolean;
  /** Most that chips may add up to. */
  max: number;
  actions: HTMLElement[];
  extra?: Child;
  confirm: HTMLElement;
}

type Panel = Exclude<Center, { mode: 'idle' }>;

/** The shared shape of the bet, payout and ante panels. */
function panel(ctx: Context, c: Panel, o: PanelOptions): HTMLElement {
  const set = (amount: number) => { ctx.center = { ...c, amount } as Center; ctx.render(); };
  const typed = c.amount ?? 0;
  const head = h('header', { class: 'panel-head' },
    h('div', { class: 'panel-title' }, h('h2', {}, o.title), h('p', { class: o.error ? 'error' : '' }, o.error ?? o.detail ?? '')),
    h('output', { class: `panel-amount ${sizeClass(pts(o.amount))}`, 'data-testid': 'amount' }, pts(o.amount)),
    button('✕', () => { ctx.center = { mode: 'idle' }; ctx.render(); }, { class: 'btn icon', 'aria-label': 'Close' }));
  const actions = h('div', { class: 'actions' }, ...o.actions);

  if (c.keypad) {
    const digit = (d: string) => button(d, () => {
      const next = Number(`${typed}${d}`);
      if (next <= LIMITS.points) set(next);
    }, { class: 'btn key' });
    const keys = h('div', { class: 'keypad' },
      ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map(digit),
      button('⌫', () => set(Math.floor(typed / 10)), { class: 'btn key', 'aria-label': 'Delete digit' }));
    return h('section', { class: 'center panel typing' }, keys, h('div', { class: 'panel-side' }, head, actions, o.extra, o.confirm));
  }

  const chips = o.chips && h('div', { class: `chips${ctx.state.chips.length > 5 ? ' many' : ''}${ctx.state.chips.length > 6 ? ' most' : ''}` },
    ...ctx.state.chips.map((chip) => chipFace(chip, {
      'aria-label': `Add ${pts(chip.value)}`,
      disabled: typed + chip.value > o.max,
      onclick: () => set(typed + chip.value),
    })));
  return h('section', { class: 'center panel' }, head, chips, actions, o.extra, o.confirm);
}

const typeToggle = (ctx: Context, c: Panel) =>
  button(c.keypad ? 'Chips' : 'Type', () => { ctx.center = { ...c, keypad: !c.keypad }; ctx.render(); });

const clear = (ctx: Context, c: Panel) =>
  button('Clear', () => { ctx.center = { ...c, amount: 0 } as Center; ctx.render(); }, { disabled: !c.amount });

function finish(ctx: Context, done: boolean): void {
  if (done) ctx.center = { mode: 'idle' };
  ctx.render();
}

function bet(ctx: Context, c: Extract<Center, { mode: 'bet' }>): HTMLElement {
  const player = ctx.state.players.find((p) => p.id === c.id)!;
  const { lastBet } = ctx.state;
  const set = (amount: number) => { ctx.center = { ...c, amount }; ctx.render(); };
  const tooMuch = c.amount > player.stack;
  const allIn = c.amount === player.stack && c.amount > 0;
  return panel(ctx, c, {
    title: player.name,
    detail: `of ${pts(player.stack)}`,
    amount: c.amount,
    error: tooMuch ? `Only has ${pts(player.stack)}` : null,
    chips: true,
    max: player.stack,
    actions: [
      clear(ctx, c),
      typeToggle(ctx, c),
      button(lastBet === null ? 'Same' : `Same: ${pts(lastBet)}`, () => set(lastBet ?? 0), {
        disabled: lastBet === null || lastBet > player.stack, 'aria-label': 'Same as last bet',
      }),
      button('All in', () => set(player.stack), { disabled: player.stack === 0 }),
      button('Manage', () => { openPlayer(ctx, player, false); ctx.render(); }, { 'aria-label': `Manage ${player.name}` }),
    ],
    confirm: button(allIn ? `All in ${pts(c.amount)}` : c.amount ? `Bet ${pts(c.amount)}` : 'Bet',
      () => finish(ctx, ctx.act({ type: 'bet', id: c.id, amount: c.amount })),
      { class: 'btn primary confirm', disabled: c.amount === 0 || tooMuch, 'data-testid': 'confirm' }),
  });
}

function payout(ctx: Context, c: Extract<Center, { mode: 'payout' }>): HTMLElement {
  const { pot, players } = ctx.state;
  const amount = c.amount ?? pot;
  const winners = players.filter((p) => c.to.includes(p.id));
  const share = winners.length ? Math.floor(amount / winners.length) : 0;
  const remainder = winners.length ? amount % winners.length : 0;
  const tooMuch = amount > pot;
  const tooSmall = winners.length > 0 && amount > 0 && share === 0;
  const needsChoice = remainder > 0 && !tooSmall && !tooMuch;
  const ready = winners.length > 0 && amount > 0 && !tooMuch && !tooSmall && (!needsChoice || c.remainderTo !== null);

  return panel(ctx, c, {
    title: winners.length === 0 ? 'Who wins?' : winners.length === 1 ? winners[0]!.name : `Split ${winners.length} ways`,
    detail: winners.length === 0 ? 'Tap one winner, or more to split'
      : winners.length === 1 ? `of ${pts(pot)} in the pot`
      : `${pts(share)} each, of ${pts(pot)} in the pot`,
    amount,
    error: tooMuch ? `The pot only has ${pts(pot)}` : tooSmall ? 'Too small to split' : null,
    chips: false,
    max: pot,
    actions: [
      button('Whole pot', () => { ctx.center = { ...c, amount: null, keypad: false, remainderTo: null }; ctx.render(); },
        { 'aria-pressed': String(c.amount === null) }),
      button('Custom amount', () => { ctx.center = { ...c, amount: 0, keypad: true, remainderTo: null }; ctx.render(); },
        { 'aria-pressed': String(c.amount !== null) }),
    ],
    extra: needsChoice && remainderChoice(ctx, c, winners, remainder),
    confirm: button(winners.length > 1 ? `Split ${pts(amount)}` : `Give ${pts(amount)}`,
      () => finish(ctx, ctx.act({
        type: 'payout', to: c.to, amount, ...(needsChoice && c.remainderTo !== null ? { remainderTo: c.remainderTo } : {}),
      })),
      { class: 'btn primary confirm', disabled: !ready, 'data-testid': 'confirm' }),
  });
}

function remainderChoice(ctx: Context, c: Extract<Center, { mode: 'payout' }>, winners: Player[], remainder: number): HTMLElement {
  const choose = (id: number | null) => { ctx.center = { ...c, remainderTo: id }; ctx.render(); };
  const question = `Who gets the extra ${remainder}?`;
  // Next to the number pad there is only room for one row, whatever the number of winners.
  if (c.keypad) {
    const select = h('select', {
      class: 'btn', 'aria-label': question,
      onchange: (e: Event) => choose(Number((e.target as HTMLSelectElement).value) || null),
    }, h('option', { value: '' }, question), ...winners.map((p) => h('option', { value: p.id }, `Extra ${remainder} to ${p.name}`)));
    select.value = String(c.remainderTo ?? '');
    return select;
  }
  return h('div', { class: 'remainder' },
    h('p', {}, question),
    h('div', { class: 'choices' }, ...winners.map((p) =>
      button(p.name, () => choose(p.id), { 'aria-pressed': String(c.remainderTo === p.id), 'data-remainder': p.name }))));
}

function ante(ctx: Context, c: Extract<Center, { mode: 'ante' }>): HTMLElement {
  const everyone = ctx.state.players.filter((p) => p.status === 'playing').map((p) => p.id);
  const all = c.ids.length === everyone.length;
  const count = c.ids.length;
  return panel(ctx, c, {
    title: 'Ante',
    detail: `each, from ${count} ${count === 1 ? 'player' : 'players'}. Tap players to change.`,
    amount: c.amount,
    error: null,
    chips: true,
    max: LIMITS.points,
    actions: [
      clear(ctx, c),
      typeToggle(ctx, c),
      button(all ? 'Nobody' : 'Everyone', () => { ctx.center = { ...c, ids: all ? [] : everyone }; ctx.render(); }),
    ],
    confirm: button(c.amount && count ? `Ante ${pts(c.amount)} × ${count} = ${pts(c.amount * count)}` : 'Ante',
      () => finish(ctx, ctx.act({ type: 'ante', ids: c.ids, amount: c.amount })),
      { class: 'btn primary confirm', disabled: c.amount === 0 || count === 0, 'data-testid': 'confirm' }),
  });
}
