import { centsInput, formatCents, parseCents } from '../format.ts';
import { history } from '../game.ts';
import { CHIP_COLORS, formatPoints, isSeated, LIMITS, net, settle, type Player } from '../money.ts';
import { chipFace } from './center.ts';
import { parsePoints, type Context, type Dialog } from './context.ts';
import { h, type Child } from './dom.ts';
import { lastBuyIn, netView, openPlayer } from './table.ts';

const pts = formatPoints;
type Of<K extends Dialog['kind']> = Extract<Dialog, { kind: K }>;

const button = (label: string, onclick: (() => void) | null, props: Parameters<typeof h>[1] = {}) =>
  h('button', { type: onclick ? 'button' : 'submit', class: 'btn', ...(onclick ? { onclick } : {}), ...props }, label);

function field(label: string, value: string, oninput: (v: string) => void, props: Parameters<typeof h>[1] = {}): HTMLElement {
  const input = h('input', {
    type: 'text', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
    oninput: (e: InputEvent) => oninput((e.target as HTMLInputElement).value), ...props,
  });
  input.value = value;
  return h('label', { class: 'field' }, h('span', {}, label), input);
}

const pointsField = (label: string, value: string, oninput: (v: string) => void, props = {}) =>
  field(label, value, oninput, { inputmode: 'numeric', maxlength: 11, ...props });

const form = (onsubmit: () => void, ...children: Child[]) =>
  h('form', { class: 'row', onsubmit: (e: SubmitEvent) => { e.preventDefault(); onsubmit(); } }, ...children);

const chipDraft = (ctx: Context) => ctx.state.chips.map((c) => ({ value: String(c.value), color: c.color }));

/** Saves edits that were typed but not saved. False, with a message, if they need attention first. */
function finishEdits(ctx: Context): boolean {
  const d = ctx.dialog;
  if (d?.kind === 'players' && d.name.trim()) {
    ctx.notify(`Tap Add to seat ${d.name.trim()}, or clear the name.`, 'error');
    return false;
  }
  if (d?.kind === 'chips' && JSON.stringify(d.draft) !== JSON.stringify(chipDraft(ctx))) return saveChips(ctx, d);
  if (d?.kind === 'cash' && d.text.trim() && d.text !== centsInput(ctx.state.centsPerPoint)) {
    return ctx.act({ type: 'setCashValue', cents: parseCents(d.text) ?? NaN });
  }
  if (d?.kind === 'player') {
    const p = ctx.state.players.find((x) => x.id === d.id);
    if (p && isSeated(p) && d.name.trim() && d.name.trim() !== p.name) return ctx.act({ type: 'rename', id: d.id, name: d.name });
  }
  return true;
}

const saveChips = (ctx: Context, d: Of<'chips'>): boolean =>
  ctx.act({ type: 'setChips', chips: d.draft.map((c) => ({ value: parsePoints(c.value), color: c.color })) });

export function close(ctx: Context): void {
  if (finishEdits(ctx)) ctx.dialog = null;
  ctx.render();
}

export const openPlayers = (ctx: Context): void => {
  ctx.dialog = { kind: 'players', name: '', buyIn: lastBuyIn(ctx) };
  ctx.render();
};

export function dialogView(ctx: Context, d: Dialog): HTMLElement {
  switch (d.kind) {
    case 'players': return setup(ctx, 'players', players(ctx, d));
    case 'chips': return setup(ctx, 'chips', chips(ctx, d));
    case 'cash': return setup(ctx, 'cash', cash(ctx, d));
    case 'player': return player(ctx, d);
    case 'history': return historyView(ctx);
    case 'settle': return settleView(ctx);
    case 'newGame': return newGame(ctx, d);
  }
}

const sheet = (ctx: Context, title: string, ...children: Child[]) =>
  h('div', { class: 'sheet' },
    h('header', { class: 'sheet-head' }, h('h2', {}, title), button('Done', () => close(ctx))),
    ...children);

function setup(ctx: Context, active: 'players' | 'chips' | 'cash', body: HTMLElement): HTMLElement {
  const tab = (kind: typeof active, label: string, open: () => void) =>
    button(label, () => { if (finishEdits(ctx)) open(); ctx.render(); }, { role: 'tab', 'aria-selected': String(kind === active) });
  return sheet(ctx, 'Table',
    h('div', { class: 'tabs', role: 'tablist' },
      tab('players', 'Players', () => openPlayers(ctx)),
      tab('chips', 'Chips', () => {
        ctx.dialog = { kind: 'chips', draft: chipDraft(ctx) };
      }),
      tab('cash', 'Cash value', () => {
        const cents = ctx.state.centsPerPoint;
        ctx.dialog = { kind: 'cash', text: centsInput(cents) };
      })),
    h('div', { class: 'sheet-body' }, body),
    h('footer', { class: 'sheet-foot' },
      button('New game…', () => {
        if (finishEdits(ctx)) {
          ctx.dialog = { kind: 'newGame', ids: ctx.state.players.filter(isSeated).map((p) => p.id), buyIn: lastBuyIn(ctx) };
        }
        ctx.render();
      }, { class: 'btn danger' })));
}

function players(ctx: Context, d: Of<'players'>): HTMLElement {
  const { state } = ctx;
  const seated = state.players.filter(isSeated);
  const left = state.players.filter((p) => !isSeated(p));
  const full = seated.length >= LIMITS.seats;
  const add = () => {
    if (ctx.act({ type: 'addPlayer', name: d.name, buyIn: parsePoints(d.buyIn) })) d.name = '';
    ctx.render();
    document.querySelector<HTMLInputElement>('#new-name')?.focus();
  };
  const row = (p: Player, label: string) => h('li', {},
    h('span', { class: 'who' }, p.name),
    h('span', { class: 'num' }, p.status === 'playing' ? pts(p.stack) : p.status === 'out' ? 'Cashed out' : 'Left'),
    netView(state, net(p)),
    button(label, () => { openPlayer(ctx, p, true); ctx.render(); }, { 'aria-label': `${label} ${p.name}` }));
  return h('div', { class: 'stack' },
    full
      ? h('p', { class: 'hint' }, `The table is full at ${LIMITS.seats}. Remove someone to free a seat.`)
      : form(add,
        field('Name', d.name, (v) => { d.name = v; }, { id: 'new-name', maxlength: LIMITS.nameLength, autocapitalize: 'words' }),
        pointsField('Buy-in', d.buyIn, (v) => { d.buyIn = v; }, { id: 'new-buyin' }),
        button('Add', null, { class: 'btn primary' })),
    h('p', { class: 'hint' }, `${seated.length} of ${LIMITS.seats} seats taken`),
    h('ul', { class: 'list' }, ...seated.map((p) => row(p, 'Manage'))),
    left.length > 0 && h('h3', {}, 'Left the table'),
    left.length > 0 && h('ul', { class: 'list' }, ...left.map((p) => row(p, 'Bring back'))));
}

function player(ctx: Context, d: Of<'player'>): HTMLElement {
  const p = ctx.state.players.find((x) => x.id === d.id)!;
  const leave = () => {
    if (!finishEdits(ctx)) ctx.render();
    else if (d.back) openPlayers(ctx);
    else close(ctx);
  };
  const run = (ok: boolean) => { if (ok) { ctx.center = { mode: 'idle' }; leave(); } else ctx.render(); };
  const fact = (label: string, value: Child) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
  const seated = isSeated(p);
  return h('div', { class: 'sheet' },
    h('header', { class: 'sheet-head' }, h('h2', {}, p.name), button(d.back ? 'Back' : 'Done', leave)),
    h('div', { class: 'sheet-body stack' },
      h('dl', { class: 'facts' },
        fact('Stack', pts(p.stack)), fact('Bought in', pts(p.buyIns)), fact('Cashed out', pts(p.cashedOut)),
        fact('Net', netView(ctx.state, net(p)))),
      form(() => run(ctx.act({ type: 'rebuy', id: p.id, amount: parsePoints(d.rebuy) })),
        pointsField(p.status === 'left' ? 'New buy-in' : 'Rebuy', d.rebuy, (v) => { d.rebuy = v; }, { id: 'rebuy' }),
        button(p.status === 'left' ? 'Bring back' : 'Rebuy', null, { class: 'btn primary' })),
      seated && form(() => run(ctx.act({ type: 'rename', id: p.id, name: d.name })),
        field('Name', d.name, (v) => { d.name = v; }, { id: 'rename', maxlength: LIMITS.nameLength, autocapitalize: 'words' }),
        button('Rename', null)),
      seated && h('div', { class: 'row' },
        button(p.stack > 0 ? `Cash out ${pts(p.stack)}` : 'Cash out', () => run(ctx.act({ type: 'cashOut', id: p.id })), { disabled: p.stack === 0 }),
        button('Remove from table', () => run(ctx.act({ type: 'remove', id: p.id })), { class: 'btn danger' })),
      seated && h('p', { class: 'hint' }, 'Cash out keeps the seat. Remove cashes out any chips and frees it. Both still count when you settle up, and Undo reverses either one.')));
}

function chips(ctx: Context, d: Of<'chips'>): HTMLElement {
  const save = () => {
    if (saveChips(ctx, d)) {
      d.draft = chipDraft(ctx);
      ctx.notify('Chips saved');
    }
    ctx.render();
  };
  return h('form', { class: 'stack', onsubmit: (e: SubmitEvent) => { e.preventDefault(); save(); } },
    h('p', { class: 'hint' }, 'Tap a chip to change its color. Changing chips never changes anyone’s balance.'),
    h('ul', { class: 'chip-list' }, ...d.draft.map((c, i) => h('li', {},
      chipFace({ value: 0, color: c.color }, {
        'aria-label': `Color: ${c.color}`,
        class: `chip small blank ${c.color}`,
        onclick: () => {
          c.color = CHIP_COLORS[(CHIP_COLORS.indexOf(c.color) + 1) % CHIP_COLORS.length]!;
          ctx.render();
        },
      }),
      pointsField('Value', c.value, (v) => { c.value = v; }, { 'data-chip': i }),
      button('✕', () => { d.draft.splice(i, 1); ctx.render(); }, { class: 'btn icon', 'aria-label': 'Remove chip', disabled: d.draft.length === 1 })))),
    h('div', { class: 'row' },
      button('Add chip', () => {
        const unused = CHIP_COLORS.find((color) => !d.draft.some((c) => c.color === color)) ?? CHIP_COLORS[0];
        d.draft.push({ value: '', color: unused });
        ctx.render();
        document.querySelector<HTMLInputElement>(`[data-chip="${d.draft.length - 1}"]`)?.focus();
      }, { disabled: d.draft.length >= LIMITS.chips }),
      button('Save chips', null, { class: 'btn primary' })));
}

function cash(ctx: Context, d: Of<'cash'>): HTMLElement {
  const { centsPerPoint } = ctx.state;
  const save = (cents: number | null) => {
    if (ctx.act({ type: 'setCashValue', cents })) {
      d.text = centsInput(cents);
      ctx.notify(cents === null ? 'Cash value turned off' : 'Cash value saved');
    }
    ctx.render();
  };
  return h('div', { class: 'stack' },
    h('p', { class: 'hint' }, 'Optional. Shows money next to points and in Settle up. Use whole cents, like 0.10.'),
    form(() => save(parseCents(d.text) ?? NaN),
      field('1 point is worth $', d.text, (v) => { d.text = v; }, { id: 'cash', inputmode: 'decimal', maxlength: 8 }),
      button('Save', null, { class: 'btn primary' }),
      centsPerPoint !== null && button('Turn off', () => save(null))));
}

function historyView(ctx: Context): HTMLElement {
  const lines = history(ctx.game);
  const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return sheet(ctx, 'History',
    h('div', { class: 'sheet-body' },
      lines.length === 0
        ? h('p', { class: 'hint' }, 'Nothing has happened yet.')
        : h('ol', { class: 'history' }, ...lines.map((l) => h('li', {}, h('time', {}, time(l.at)), h('span', {}, l.text))))));
}

function settleView(ctx: Context): HTMLElement {
  const { state } = ctx;
  const name = (id: number) => state.players.find((p) => p.id === id)?.name ?? '';
  const payments = settle(state);
  const money = (n: number) => (state.centsPerPoint === null ? pts(n) : formatCents(n * state.centsPerPoint));
  return sheet(ctx, 'Settle up',
    h('div', { class: 'sheet-body stack' },
      payments.length === 0
        ? h('p', { class: 'hint' }, 'Everyone is even. Nobody owes anything.')
        : h('ul', { class: 'payments' }, ...payments.map((p) => h('li', {},
          h('span', { class: 'who' }, h('b', {}, name(p.from)), ' pays ', h('b', {}, name(p.to))),
          h('span', { class: 'pay' }, money(p.amount)),
          state.centsPerPoint !== null && h('span', { class: 'sub' }, `${pts(p.amount)} ${p.amount === 1 ? 'point' : 'points'}`)))),
      h('h3', {}, 'Results'),
      h('ul', { class: 'list results' }, ...[...state.players].sort((a, b) => net(b) - net(a)).map((p) => h('li', {},
        h('span', { class: 'who' }, p.name),
        h('span', { class: 'num' }, `in ${pts(p.buyIns)}, out ${pts(p.stack + p.cashedOut)}`),
        netView(state, net(p))))),
      h('p', { class: 'hint' }, 'Includes everyone who played, even if they left early. Assumes no money has changed hands yet.')));
}

function newGame(ctx: Context, d: Of<'newGame'>): HTMLElement {
  const start = () => {
    if (ctx.act({ type: 'newGame', ids: d.ids, buyIn: parsePoints(d.buyIn) })) {
      ctx.center = { mode: 'idle' };
      ctx.dialog = null;
      ctx.notify('New game started');
    }
    ctx.render();
  };
  // Everyone who played, in table order. Someone who left can be picked again.
  return h('div', { class: 'sheet' },
    h('header', { class: 'sheet-head' }, h('h2', {}, 'Start a new game?'), button('Cancel', () => close(ctx))),
    h('div', { class: 'sheet-body stack' },
      h('p', { class: ctx.state.pot > 0 ? 'error' : 'hint' }, ctx.state.pot > 0
        ? `There are still ${pts(ctx.state.pot)} in the pot. This clears the pot, all stacks and the history.`
        : 'This clears all stacks, nets and the history. Settle up first if anyone still owes money.'),
      ctx.state.players.length > 0 && h('div', { class: 'choices' }, ...ctx.state.players.map((p) => button(p.name, () => {
        d.ids = ctx.state.players.map((x) => x.id).filter((id) => (id === p.id ? !d.ids.includes(id) : d.ids.includes(id)));
        ctx.render();
      }, { 'aria-pressed': String(d.ids.includes(p.id)) }))),
      ctx.state.players.length > 0 && h('p', { class: 'hint' }, 'Highlighted players stay, each with this buy-in.'),
      h('form', { class: 'row', onsubmit: (e: SubmitEvent) => { e.preventDefault(); start(); } },
        d.ids.length > 0 && pointsField('Buy-in', d.buyIn, (v) => { d.buyIn = v; }, { id: 'new-game-buyin' }),
        button('Start new game', null, { class: 'btn danger solid' }))));
}
