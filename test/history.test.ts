import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monthEnds, monthlyChanges, parseSeries, sumSeries } from '../src/history.ts';

const raw = (date: string, marketValue: number, totalShares = 10) => ({
  date: `${date}T00:00:00Z`, marketValue, totalShares, investmentAddedValue: 100,
});
const p = (date: string, invested: number, marketValue: number) => ({ date, invested, marketValue });

test('drops points before an impossible price jump, but not a contribution', () => {
  const s = parseSeries([raw('2024-01-01', 9), raw('2024-01-08', 100), raw('2024-01-15', 205, 20)]);
  assert.deepEqual(s.points.map((x) => x.date), ['2024-01-08', '2024-01-15']);
  assert.equal(s.discarded, 1);
  assert.equal(s.discardedUntil, '2024-01-01');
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
