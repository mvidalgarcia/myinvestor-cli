export const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' });

export const pct = (part: number, whole: number) =>
  whole ? (part / whole).toLocaleString('es-ES', { style: 'percent', minimumFractionDigits: 2 }) : '-';

/** Aligns rows into columns: the first `textColumns` to the left, the rest to the right. */
export function table(rows: string[][], textColumns: number): string {
  const widths = rows[0]!.map((_, i) => Math.max(...rows.map((r) => r[i]!.length)));
  return rows
    .map((r) => r.map((c, i) => (i < textColumns ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join('  '))
    .join('\n');
}
