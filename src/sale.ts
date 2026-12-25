import { byValue } from './funds.ts';
import type { Portfolio } from './history.ts';
import { eur, table } from './table.ts';

/**
 * Spanish tax on savings income: rate from each amount up. National plus regional halves, articles 66 and 76 of the
 * income tax law (Ley 35/2006), in force since 2025. The Basque Country and Navarre have their own.
 */
const BRACKETS = [
  { from: 0, rate: 0.19 },
  { from: 6_000, rate: 0.21 },
  { from: 50_000, rate: 0.23 },
  { from: 200_000, rate: 0.27 },
  { from: 300_000, rate: 0.3 },
];

/** Tax on a gain as the only savings income of the year. */
export const savingsTax = (gain: number) =>
  BRACKETS.reduce((tax, { from, rate }, i) => {
    const to = BRACKETS[i + 1]?.from ?? Infinity;
    return tax + Math.max(0, Math.min(gain, to) - from) * rate;
  }, 0);

export interface Sale {
  name: string;
  /** Day of the first investment; undefined if there is no history. */
  since?: string;
  months: number;
  profit: number;
  tax: number;
  net: number;
  /** Undefined during the first month, when an average would say nothing. */
  netPerMonth?: number;
}

const DAYS_PER_MONTH = 365.25 / 12;

/** What would be left after selling every fund today, and its average per month since the first investment. */
export function hypotheticalSale({ funds, series }: Portfolio, today: string): { funds: Sale[]; total: Sale } {
  const profit = funds.reduce((t, f) => t + f.profit, 0);
  const tax = savingsTax(profit);
  const sale = (name: string, gain: number, share: number, since?: string): Sale => {
    const months = since ? (Date.parse(today) - Date.parse(since)) / 86_400_000 / DAYS_PER_MONTH : 0;
    const net = gain - share;
    return { name, since, months, profit: gain, tax: share, net, netPerMonth: months >= 1 ? net / months : undefined };
  };
  const starts = new Map(series.map((s) => [s.isin, s.since ?? s.points[0]?.date]));
  return {
    // Losses offset gains, so each fund takes its share of the joint tax: negative for the ones that lose.
    funds: byValue(funds).map((f) => sale(f.name, f.profit, tax ? (tax * f.profit) / profit : 0, starts.get(f.isin))),
    total: sale('TOTAL', profit, tax, funds.flatMap((f) => starts.get(f.isin) ?? []).sort()[0]),
  };
}

/** One header line, one line per fund and a total. */
export function formatSale({ funds, total }: ReturnType<typeof hypotheticalSale>): string {
  return table(
    [
      ['Fund', 'Since', 'Months', 'P&L', 'Tax', 'Net', 'Net per month'],
      ...[...funds, total].map((s) => [
        s.name.slice(0, 40),
        s.since ?? '-',
        s.since ? s.months.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-',
        eur(s.profit),
        eur(s.tax ? -s.tax : 0),
        eur(s.net),
        s.netPerMonth === undefined ? '-' : eur(s.netPerMonth),
      ]),
    ],
    2,
  );
}
