/**
 * Saves alternate between two slots, so the save before the latest one always survives.
 * Each slot is { v: format version, seq: save number, sum: checksum of data, data: game JSON }.
 */
import { currentState, newGameFile, type Game } from './game.ts';
import { checkMoney } from './money.ts';

export const SAVE_VERSION = 1;
export const SLOTS = ['chip-table.a', 'chip-table.b'] as const;
type Slot = (typeof SLOTS)[number];

export type KeyValue = Pick<Storage, 'getItem' | 'setItem'>;

/** `recovered`: the latest save was unreadable, so this is the one before. `lost`: neither could be read. */
export type LoadStatus = 'ok' | 'recovered' | 'lost';

export interface Store {
  load(): { game: Game; status: LoadStatus };
  /** Throws if the device refuses to store it. The earlier save is untouched. */
  save(game: Game): void;
}

/** FNV-1a. It only has to notice damage, not resist tampering. */
function checksum(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

function parse(raw: string): Game {
  const box = JSON.parse(raw) as { v: number; sum: number; data: string };
  // When SAVE_VERSION goes up, migrate older versions here.
  if (box.v !== SAVE_VERSION) throw new Error(`Unknown save version ${box.v}`);
  if (checksum(box.data) !== box.sum) throw new Error('Checksum mismatch');
  const game = JSON.parse(box.data) as Game;
  // Replays every action, so a save that breaks the rules counts as unreadable too.
  for (const round of game.previous ? [game, game.previous] : [game]) {
    if (checkMoney(currentState(round)).length > 0) throw new Error('Balances do not add up');
  }
  return game;
}

/** The save number, even from a slot that is otherwise unreadable, so new saves always count higher. */
function readSeq(raw: string | null): number {
  try {
    const seq: unknown = JSON.parse(raw ?? '').seq;
    return typeof seq === 'number' && Number.isSafeInteger(seq) ? seq : 0;
  } catch {
    return 0;
  }
}

export function openStore(kv: KeyValue): Store {
  let seq = 0;
  let nextSlot: Slot = SLOTS[0];
  const other = (slot: Slot): Slot => (slot === SLOTS[0] ? SLOTS[1] : SLOTS[0]);

  return {
    load() {
      const raws = SLOTS.map((slot) => ({ slot, raw: kv.getItem(slot), seq: readSeq(kv.getItem(slot)) }));
      seq = Math.max(...raws.map((r) => r.seq));
      let best: { slot: Slot; seq: number; game: Game } | null = null;
      const damaged: number[] = [];
      for (const { slot, raw, seq: slotSeq } of raws) {
        if (raw === null) continue;
        try {
          const game = parse(raw);
          if (!best || slotSeq > best.seq) best = { slot, seq: slotSeq, game };
        } catch {
          damaged.push(slotSeq);
          // Keep a copy: this slot is the next one to be overwritten.
          try { kv.setItem(`${slot}.damaged`, raw); } catch { /* No room. The game matters more. */ }
        }
      }
      if (!best) return { game: newGameFile(), status: damaged.length > 0 ? 'lost' : 'ok' };
      nextSlot = other(best.slot);
      // A damaged slot with a known, lower number was only the older save. Nothing was lost.
      const good = best.seq;
      const lostLatest = damaged.some((n) => n === 0 || n > good);
      return { game: best.game, status: lostLatest ? 'recovered' : 'ok' };
    },

    save(game) {
      const data = JSON.stringify(game);
      kv.setItem(nextSlot, JSON.stringify({ v: SAVE_VERSION, seq: seq + 1, sum: checksum(data), data }));
      seq += 1;
      nextSlot = other(nextSlot);
    },
  };
}
