import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastMonths, yearToDate } from '../src/app.ts';
import { drawBars, drawChart, moveCursor, sparkline } from '../src/chart.ts';

const format = (v: number) => v.toFixed(0);
const s = (date: string, value: number) => ({ date, value });

test('places samples by date and colors gains and losses', () => {
  const chart = drawChart([s('2026-01-01', -10), s('2026-01-02', 0), s('2026-01-11', 10)], { width: 60, height: 5, format });
  const width = chart.rows[0]!.cells.length;
  assert.deepEqual(chart.columns, [0, Math.round((width - 1) / 10), width - 1]);
  assert.equal(chart.rows.at(-1)!.cells[0]!.tone, 'loss');
  assert.equal(chart.rows[0]!.cells.at(-1)!.tone, 'gain');
  assert.ok(chart.rows.some((r) => r.cells.some((c) => c.tone === 'zero')));
  assert.match(chart.dates, /2026-01-01 .*2026-01-11$/);
  assert.ok([chart.axis, chart.dates].every((l) => l.length === 60));
});

test('draws a single sample and flat data', () => {
  for (const data of [[s('2026-01-01', 5)], [s('2026-01-01', 0), s('2026-01-02', 0)]]) {
    const chart = drawChart(data, { width: 40, height: 5, format });
    assert.equal(chart.rows.flatMap((r) => r.cells).filter((c) => c.tone === 'gain').length, chart.rows[0]!.cells.length);
  }
});

test('the cursor skips samples in the same column and stops at the ends', () => {
  const columns = [0, 0, 1, 1, 2];
  assert.equal(moveCursor(columns, 0, 1), 2);
  assert.equal(moveCursor(columns, 4, -1), 3);
  assert.equal(moveCursor(columns, 4, 1), 4);
});

test('a period counts back whole months, also from the end of a long month', () => {
  const points = ['2026-02-27', '2026-02-28', '2026-03-31'].map((date) => ({ date, invested: 1, marketValue: 1 }));
  assert.deepEqual(lastMonths(points, 1).map((p) => p.date), ['2026-02-28', '2026-03-31']);
});

test('year to date starts on January 1st of the last point', () => {
  const points = ['2025-12-31', '2026-01-01', '2026-03-31'].map((date) => ({ date, invested: 1, marketValue: 1 }));
  assert.deepEqual(yearToDate(points).map((p) => p.date), ['2026-01-01', '2026-03-31']);
  assert.deepEqual(yearToDate([]), []);
});

test('a sparkline goes from the lowest to the highest block, by date', () => {
  assert.equal(sparkline([s('2026-01-01', 0), s('2026-01-09', 5), s('2026-01-11', 10)], 6), '▁▁▁▁▁█'.replace(/.(?=█)/, '▅'));
  assert.equal(sparkline([s('2026-01-01', 7)], 3), '▄▄▄');
  assert.equal(sparkline([], 3), '   ');
});

test('bars share one scale on both sides of zero and never overflow', () => {
  const bars = drawBars([-10, 30, 0, 15], 40);
  assert.deepEqual(bars.map((b) => [b.left.trim().length, b.right.length]), [[10, 0], [0, 30], [0, 0], [0, 15]]);
  assert.ok(bars.every((b) => b.left.length === 10));
  for (const values of [[5, 10], [-5, -10], [0, 0], [-1, 1000]]) {
    assert.ok(drawBars(values, 20).every((b) => b.left.length + b.right.length <= 20));
  }
});
