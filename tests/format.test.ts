import { expect, it } from 'vitest';
import { formatCents, formatNet, parseCents } from '../src/format.ts';

it('formats nets with a sign', () => {
  expect([1240, -140, 0].map(formatNet)).toEqual(['+1,240', '−140', '0']);
});

it('formats cents exactly', () => {
  expect([5, 10, 123456, -250].map(formatCents)).toEqual(['$0.05', '$0.10', '$1,234.56', '$2.50']);
});

it('reads dollar amounts as exact cents', () => {
  expect(['0.10', '.1', '$1', '2.5', '0,25', '1.10'].map(parseCents)).toEqual([10, 10, 100, 250, 25, 110]);
  expect(['', '.', 'abc', '0.005', '-1', '1.2.3'].map(parseCents)).toEqual([null, null, null, null, null, null]);
});
