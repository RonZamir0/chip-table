import { formatPoints } from './money.ts';

/** Exact dollars from whole cents. */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  return `$${formatPoints(Math.floor(abs / 100))}.${String(abs % 100).padStart(2, '0')}`;
}

export const sign = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '');

export const formatNet = (n: number): string => sign(n) + formatPoints(Math.abs(n));

/** Whole cents as editable text that parseCents reads back exactly. */
export const centsInput = (cents: number | null): string => (cents === null ? '' : (cents / 100).toFixed(2));

/** Reads "0.10", "$1", ".5" as whole cents. Null if it is not an exact number of cents. */
export function parseCents(text: string): number | null {
  const m = /^\$?(\d*)(?:[.,](\d{0,2}))?$/.exec(text.trim());
  if (!m || !(m[1] || m[2])) return null;
  return Number(m[1] || 0) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}
