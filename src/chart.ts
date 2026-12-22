export interface Sample {
  /** YYYY-MM-DD */
  date: string;
  value: number;
}

export type Tone = 'gain' | 'loss' | 'zero' | 'cursor' | 'none';

export interface Chart {
  rows: { label: string; cells: { char: string; tone: Tone }[] }[];
  axis: string;
  dates: string;
  /** Column where each sample is drawn. */
  columns: number[];
}

/** Horizontal strokes from top to bottom: five heights inside one character cell. */
const STROKES = ['⎺', '⎻', '─', '⎼', '⎽'];

/** Line chart with a real time axis: samples are placed by date, not one after another. */
export function drawChart(
  samples: Sample[],
  options: { width: number; height: number; format: (value: number) => string; cursor?: number },
): Chart {
  const { height, format, cursor } = options;
  const values = samples.map((s) => s.value);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= Math.abs(min) * 0.01 || 1;
    max += Math.abs(max) * 0.01 || 1;
  }

  const levels = height * STROKES.length;
  const level = (value: number) => Math.round(((max - value) / (max - min)) * (levels - 1));
  const valueAtRow = (row: number) => max - ((row * STROKES.length + 2) / (levels - 1)) * (max - min);

  const labelled = (row: number) => row % 3 === 0 || row === height - 1;
  const labels = Array.from({ length: height }, (_, row) => (labelled(row) ? format(valueAtRow(row)) : ''));
  const labelWidth = Math.max(...labels.map((l) => l.length));
  const width = Math.max(10, options.width - labelWidth - 2);

  const times = samples.map((s) => Date.parse(s.date));
  const start = times[0]!;
  const span = times.at(-1)! - start || 1;
  const columns = times.map((t) => Math.round(((t - start) / span) * (width - 1)));

  const cells = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ char: ' ', tone: 'none' as Tone })),
  );
  if (min < 0 && max > 0) {
    for (const cell of cells[Math.floor(level(0) / STROKES.length)]!) Object.assign(cell, { char: '┈', tone: 'zero' });
  }
  const cursorColumn = cursor === undefined ? undefined : columns[cursor];
  if (cursorColumn !== undefined) {
    for (const row of cells) row[cursorColumn] = { char: '│', tone: 'cursor' };
  }

  let next = 0;
  let previousRow: number | undefined;
  for (let x = 0; x < width; x++) {
    // Latest sample at or before this column; empty columns are interpolated.
    while (next + 1 < samples.length && columns[next + 1]! <= x) next++;
    const [x0, v0] = [columns[next]!, values[next]!];
    const [x1, v1] = [columns[next + 1] ?? x0, values[next + 1] ?? v0];
    let value = x1 > x0 ? v0 + ((x - x0) / (x1 - x0)) * (v1 - v0) : v0;
    if (x === cursorColumn) value = values[cursor!]!;
    const at = level(value);
    const row = Math.floor(at / STROKES.length);
    const tone: Tone = value < 0 ? 'loss' : 'gain';
    // Steep moves skip rows: join them so the line stays continuous.
    if (previousRow !== undefined && x !== cursorColumn) {
      for (let r = Math.min(row, previousRow) + 1; r < Math.max(row, previousRow); r++) cells[r]![x] = { char: '│', tone };
    }
    previousRow = row;
    cells[row]![x] =
      x === cursorColumn
        ? { char: '●', tone: 'cursor' }
        : { char: STROKES[at % STROKES.length]!, tone };
  }

  return {
    rows: cells.map((row, i) => ({ label: labels[i]!.padStart(labelWidth), cells: row })),
    axis: `${' '.repeat(labelWidth)} └${'─'.repeat(width)}`,
    dates: ' '.repeat(labelWidth + 2) + dateLabels(start, span, width),
    columns,
  };
}

function dateLabels(start: number, span: number, width: number): string {
  const size = 10;
  const count = Math.max(2, Math.min(6, Math.floor(width / (size + 6))));
  const line = Array<string>(width).fill(' ');
  for (let i = 0; i < count; i++) {
    const x = Math.round((i / (count - 1)) * (width - 1));
    const text = new Date(start + (x / (width - 1)) * span).toISOString().slice(0, size);
    const from = Math.max(0, Math.min(width - size, x - size / 2));
    line.splice(from, size, ...text);
  }
  return line.slice(0, width).join('');
}

/** Moves the cursor to the closest sample drawn in a different column. */
export function moveCursor(columns: number[], from: number, direction: 1 | -1): number {
  let to = from;
  while (columns[to + direction] !== undefined) {
    to += direction;
    if (columns[to] !== columns[from]) break;
  }
  return to;
}

const BLOCKS = [...'▁▂▃▄▅▆▇█'];

/** One-line trend, placed by date and scaled to its own range. */
export function sparkline(samples: Sample[], width: number): string {
  if (!samples.length) return ' '.repeat(width);
  const values = samples.map((s) => s.value);
  const times = samples.map((s) => Date.parse(s.date));
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const [start, end] = [times[0]!, times.at(-1)!];
  return Array.from({ length: width }, (_, x) => {
    const at = start + (x / (width - 1)) * (end - start);
    const value = values[times.findLastIndex((t) => t <= at)]!;
    return BLOCKS[range ? Math.round(((value - min) / range) * (BLOCKS.length - 1)) : 3]!;
  }).join('');
}

/**
 * Bars growing left (negative) or right (positive) from a shared zero line.
 * Returns the text on each side of that line, in half-character steps.
 */
export function drawBars(values: number[], width: number): { left: string; right: string }[] {
  const lowest = Math.max(0, ...values.map((v) => -v));
  const highest = Math.max(0, ...values);
  const total = lowest + highest || 1;
  const leftWidth = lowest ? Math.max(1, Math.round((lowest / total) * width)) : 0;
  const rightWidth = Math.max(0, width - leftWidth);
  const scale = Math.min(lowest ? leftWidth / lowest : Infinity, highest ? rightWidth / highest : Infinity);
  return values.map((value) => {
    const halves = value ? Math.max(1, Math.round(Math.abs(value) * scale * 2)) : 0;
    const full = '█'.repeat(Math.floor(halves / 2));
    return {
      left: (value < 0 ? (halves % 2 ? '▐' : '') + full : '').padStart(leftWidth),
      right: value > 0 ? full + (halves % 2 ? '▌' : '') : '',
    };
  });
}
