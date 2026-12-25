import type { Game } from '../game.ts';
import type { Action, Chip, State } from '../money.ts';

/** What the middle of the table is showing. */
export type Center =
  | { mode: 'idle' }
  | { mode: 'bet'; id: number; amount: number; keypad: boolean }
  /** `amount: null` means the whole pot. */
  | { mode: 'payout'; to: number[]; amount: number | null; remainderTo: number | null; keypad: boolean }
  | { mode: 'ante'; ids: number[]; amount: number; keypad: boolean };

/** Unsaved text lives in the dialog's own state, so redrawing never loses it. */
export type Dialog =
  | { kind: 'players'; name: string; buyIn: string }
  | { kind: 'chips'; draft: { value: string; color: Chip['color'] }[] }
  | { kind: 'cash'; text: string }
  | { kind: 'player'; id: number; name: string; rebuy: string; back: boolean }
  | { kind: 'history' }
  | { kind: 'settle' }
  | { kind: 'newGame'; ids: number[]; buyIn: string };

export interface Context {
  readonly game: Game;
  readonly state: State;
  center: Center;
  dialog: Dialog | null;
  /** Applies and saves an action. False, with a message on screen, if it is not allowed. */
  act(action: Action): boolean;
  notify(text: string, kind?: 'info' | 'error'): void;
  render(): void;
}

/** "1,000" -> 1000. NaN for anything that is not a plain whole number, which the rules then refuse. */
export function parsePoints(text: string): number {
  const digits = text.replace(/[,\s]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : NaN;
}
