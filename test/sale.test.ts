import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatSale, hypotheticalSale, savingsTax } from '../src/sale.ts';

const portfolio = (...funds: { isin: string; profit: number; first: string; since?: string }[]) => ({
  funds: funds.map(({ isin, profit }) => ({ isin, name: isin, invested: 1000, marketValue: 1000 + profit, profit })),
  series: funds.map(({ isin, first, since }) => ({ isin, name: isin, since, points: [{ date: first, invested: 1, marketValue: 1 }] })),
  total: [],
  discarded: 0,
});
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} ≠ ${expected}`);

test('the tax applies each rate only to its bracket, and nothing to a loss', () => {
  // Accumulated amounts of the official scale, both halves.
  const official = [[6_000, 1_140], [50_000, 10_380], [200_000, 44_880], [300_000, 71_880], [300_100, 71_910]];
  for (const [gain, tax] of official) near(savingsTax(gain!), tax!);
  assert.equal(savingsTax(-500), 0);
});

test('losses offset gains, and the funds add up to the total', () => {
  const { funds, total } = hypotheticalSale(
    portfolio({ isin: 'A', profit: 1200, first: '2025-01-01' }, { isin: 'B', profit: -200, first: '2025-07-01' }),
    '2026-01-01',
  );
  near(total.tax, 190);
  near(total.net, 810);
  near(funds.reduce((t, f) => t + f.tax, 0), 190);
  assert.ok(funds.find((f) => f.name === 'B')!.tax < 0);
  assert.equal(total.since, '2025-01-01');
  near(total.netPerMonth!, 810 / (365 / (365.25 / 12)));
});

test('an overall loss pays no tax', () => {
  const { funds, total } = hypotheticalSale(
    portfolio({ isin: 'A', profit: 100, first: '2025-01-01' }, { isin: 'B', profit: -300, first: '2025-01-01' }), '2026-01-01');
  assert.equal(total.tax, 0);
  assert.equal(total.net, -200);
  assert.deepEqual(funds.map((f) => f.tax), [0, 0]);
});

test('counts from the first investment even if its valuations were dropped, and gives no average in the first month', () => {
  const { funds } = hypotheticalSale(
    portfolio({ isin: 'OLD', profit: 100, first: '2025-03-01', since: '2025-01-01' }, { isin: 'NEW', profit: 1, first: '2025-12-20' }),
    '2026-01-01',
  );
  assert.equal(funds.find((f) => f.name === 'OLD')!.since, '2025-01-01');
  assert.equal(funds.find((f) => f.name === 'NEW')!.netPerMonth, undefined);
});

test('no funds or no history does not break the table', () => {
  assert.match(formatSale(hypotheticalSale(portfolio(), '2026-01-01')), /TOTAL/);
  const { series, ...rest } = portfolio({ isin: 'A', profit: 10, first: '2025-01-01' });
  assert.equal(hypotheticalSale({ ...rest, series: [] }, '2026-01-01').total.netPerMonth, undefined);
});
