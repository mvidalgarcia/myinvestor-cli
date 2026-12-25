import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monthEnds, monthlyChanges, parseSeries, periodReturn, periodsOf, sumSeries } from '../src/history.ts';

const raw = (date: string, marketValue: number, totalShares = 10) => ({
  date: `${date}T00:00:00Z`, marketValue, totalShares, investmentAddedValue: 100,
});
const p = (date: string, invested: number, marketValue: number) => ({ date, invested, marketValue });

test('drops points before an impossible price jump, but not a contribution', () => {
  const s = parseSeries([raw('2024-01-01', 9), raw('2024-01-08', 100), raw('2024-01-15', 205, 20)]);
  assert.deepEqual(s.points.map((x) => x.date), ['2024-01-08', '2024-01-15']);
  assert.equal(s.discarded, 1);
  assert.equal(s.discardedUntil, '2024-01-01');
  assert.equal(s.since, '2024-01-01');
});

test('sums funds: fills gaps, and stops counting a fund once its series ends', () => {
  const a = [p('2024-01-01', 100, 110), p('2024-01-03', 100, 120)];
  const b = [p('2024-01-02', 50, 50), p('2024-01-04', 50, 60)];
  assert.deepEqual(sumSeries([a, b]), [
    p('2024-01-01', 100, 110), p('2024-01-02', 150, 160), p('2024-01-03', 150, 170), p('2024-01-04', 50, 60),
  ]);
});

test('keeps the last point of each month', () => {
  const months = monthEnds([p('2024-01-01', 100, 90), p('2024-01-31', 100, 130), p('2024-02-05', 1000, 1050)]);
  assert.deepEqual(months.map((m) => m.date), ['2024-01-31', '2024-02-05']);
});

test('monthly change compares P&L between month ends, ignoring contributions', () => {
  const points = [p('2024-01-31', 100, 110), p('2024-02-10', 100, 500), p('2024-02-29', 1100, 1105), p('2024-03-05', 1100, 1125)];
  assert.deepEqual(monthlyChanges(points), [{ month: '2024-02', change: -5 }, { month: '2024-03', change: 20 }]);
  assert.deepEqual(monthlyChanges([p('2024-01-31', 100, 110)]), []);
});

const fund = (isin: string, ...points: ReturnType<typeof p>[]) => ({ isin, name: isin, points });

test('a period counts only the P&L it added, over the money held during it', () => {
  const a = fund('A', p('2024-12-31', 1000, 1100), p('2025-07-02', 2000, 2200), p('2025-12-31', 2000, 2300), p('2026-01-31', 2000, 2310));
  const { funds, profit, capital } = periodReturn([a], '2025');
  // 300 at the end minus 100 at the start. 1000 went in after 183 of 365 days: 1100 + 1000 * 182 / 365.
  assert.equal(profit, 200);
  assert.equal(funds[0]!.invested, 2000);
  assert.ok(Math.abs(capital! - (1100 + (1000 * 182) / 365)) < 1e-9);
  assert.equal(periodReturn([a], '2026-01').profit, 10);
});

test('a fund bought late in the period weighs less in the total', () => {
  const a = fund('A', p('2024-12-31', 1000, 1000), p('2025-12-31', 1000, 1100));
  const b = fund('B', p('2025-12-21', 3650, 3650), p('2025-12-31', 3650, 3700));
  const { funds, profit, capital } = periodReturn([a, b], '2025');
  assert.equal(profit, 150);
  assert.equal(capital, 1100);
  assert.equal(funds.find((f) => f.isin === 'B')!.capital, 3650);
});

test('periods add up to the P&L since the beginning, and a fund sold earlier is left out', () => {
  const a = fund('A', p('2024-06-01', 100, 100), p('2024-12-30', 100, 90), p('2025-12-30', 100, 140), p('2026-02-01', 100, 130));
  const sold = fund('B', p('2024-06-01', 100, 100), p('2025-03-01', 100, 150));
  const years = periodsOf(a.points, 4);
  assert.deepEqual(years, ['2024', '2025', '2026']);
  assert.deepEqual(years.map((y) => periodReturn([a], y).profit), [-10, 50, -10]);
  assert.equal(periodReturn([a, sold], '2026').profit, -10);
  assert.deepEqual(periodReturn([a, sold], '2026').funds.map((f) => f.isin), ['A']);
});

test('the first day of a fund has no percentage', () => {
  assert.equal(periodReturn([fund('A', p('2025-12-31', 100, 100))], '2025').capital, undefined);
});
