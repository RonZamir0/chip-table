import { beforeEach, describe, expect, it } from 'vitest';
import { apply, currentState, undo, type Game } from '../src/game.ts';
import { openStore, SLOTS, type KeyValue } from '../src/storage.ts';

class FakeStorage implements KeyValue {
  data = new Map<string, string>();
  full = false;
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) {
    if (this.full) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
}

let kv: FakeStorage;
beforeEach(() => { kv = new FakeStorage(); });

const add = (g: Game, name: string) => apply(g, { type: 'addPlayer', name, buyIn: 100 }, 1);
const names = (g: Game) => currentState(g).players.map((p) => p.name);

/** Saves a game after each of n players joins, as the app does. */
const saveSteps = (n: number): Game => {
  const store = openStore(kv);
  let g = store.load().game;
  for (let i = 1; i <= n; i++) {
    g = add(g, `P${i}`);
    store.save(g);
  }
  return g;
};
const newestSlot = () => SLOTS.reduce((a, b) => (JSON.parse(kv.data.get(b)!).seq > JSON.parse(kv.data.get(a)!).seq ? b : a));

describe('saving', () => {
  it('starts empty with nothing to report', () => {
    const { game, status } = openStore(kv).load();
    expect(names(game)).toEqual([]);
    expect(status).toBe('ok');
  });

  it('reopens exactly where it left off, including undo and the previous game', () => {
    let g = saveSteps(3);
    g = apply(g, { type: 'newGame', ids: [1], buyIn: 50 }, 2);
    openStoreAndSave(g);
    const loaded = openStore(kv).load().game;
    expect(loaded).toEqual(g);
    expect(names(undo(loaded)!.game)).toEqual(['P1', 'P2', 'P3']);
  });

  // Odd and even counts leave the newest save in different slots.
  it.each([1, 2, 3, 4])('after %i saves and a reload, the next save never replaces the newest one', (count) => {
    saveSteps(count);
    const before = Array.from({ length: count }, (_, i) => `P${i + 1}`);
    const store = openStore(kv);
    store.save(add(store.load().game, 'Next'));
    expect(names(openStore(kv).load().game)).toEqual([...before, 'Next']);
    kv.data.set(newestSlot(), 'garbage');
    expect(names(openStore(kv).load().game)).toEqual(before);
  });

  it('refuses a save whose balances do not add up, even if it is otherwise intact', () => {
    const g = saveSteps(2);
    const store = openStore(kv);
    store.load();
    store.save({ ...g, base: { ...g.base, pot: 5 }, log: [] });
    expect(openStore(kv).load().status).toBe('recovered');
  });

  it('keeps every earlier game that can still be undone', () => {
    let g = saveSteps(2);
    for (const buyIn of [10, 20]) g = apply(g, { type: 'newGame', ids: [1], buyIn }, 0);
    openStoreAndSave(g);
    const back = undo(undo(openStore(kv).load().game)!.game)!.game;
    expect(names(back)).toEqual(['P1', 'P2']);
  });

  it.each([
    ['garbage', () => 'not json'],
    ['cut short', (raw: string) => raw.slice(0, -20)],
    ['a changed number', (raw: string) => raw.replace(':100', ':900')],
    ['a newer format', (raw: string) => JSON.stringify({ ...JSON.parse(raw), v: 99 })],
    ['null', () => 'null'],
    ['empty', () => ''],
  ])('falls back to the previous save when the latest is %s', (_, damage) => {
    saveSteps(3);
    const slot = newestSlot();
    const raw = kv.data.get(slot)!;
    const damaged = damage(raw);
    expect(damaged).not.toBe(raw);
    kv.data.set(slot, damaged);

    const store = openStore(kv);
    const { game, status } = store.load();
    expect(names(game)).toEqual(['P1', 'P2']);
    expect(status).toBe('recovered');

    // The next save must replace the damaged slot, not the only good one.
    store.save(add(game, 'Next'));
    expect(names(openStore(kv).load().game)).toEqual(['P1', 'P2', 'Next']);
    kv.data.set(slot, 'garbage');
    expect(names(openStore(kv).load().game)).toEqual(['P1', 'P2']);
  });

  it('stays quiet when only the older save is damaged, since nothing was lost', () => {
    saveSteps(3);
    const older = SLOTS.find((s) => s !== newestSlot())!;
    kv.data.set(older, kv.data.get(older)!.replace(':100', ':900'));
    const { game, status } = openStore(kv).load();
    expect(names(game)).toEqual(['P1', 'P2', 'P3']);
    expect(status).toBe('ok');
  });

  it('reports when nothing can be read, and keeps a copy of the damaged data', () => {
    saveSteps(2);
    const newest = newestSlot();
    for (const slot of SLOTS) kv.data.set(slot, `broken ${slot}`);
    const store = openStore(kv);
    const { game, status } = store.load();
    expect(names(game)).toEqual([]);
    expect(status).toBe('lost');
    store.save(add(game, 'A'));
    store.save(add(game, 'B'));
    expect([...kv.data.values()].join()).toContain(`broken ${newest}`);
    expect(names(openStore(kv).load().game)).toEqual(['B']);
  });

  it('tells the caller when a save fails, and the old save still loads', () => {
    const g = saveSteps(2);
    const store = openStore(kv);
    store.load();
    kv.full = true;
    expect(() => store.save(add(g, 'P3'))).toThrow();
    expect(names(openStore(kv).load().game)).toEqual(['P1', 'P2']);
  });
});

function openStoreAndSave(g: Game) {
  const store = openStore(kv);
  store.load();
  store.save(g);
}
