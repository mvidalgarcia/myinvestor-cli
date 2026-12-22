import { fetchJson } from './api.ts';
import { amount, byValue, fetchAccounts, parseFunds, unwrap, type Fund, type Json } from './funds.ts';
import { SafeError } from './safety.ts';
import type { SessionStore } from './session.ts';

export interface Point {
  /** YYYY-MM-DD */
  date: string;
  invested: number;
  marketValue: number;
}

export interface Series {
  isin: string;
  name: string;
  /** Sorted by date; for funds still held, the last point is the current position. */
  points: Point[];
}

export interface Portfolio {
  funds: Fund[];
  total: Point[];
  series: Series[];
  /** Points left out because their valuation was not believable. */
  discarded: number;
  discardedUntil?: string;
}

/** A fund's unit price does not move this much between two consecutive points. */
const MAX_PRICE_MOVE = 0.25;

/** Current funds plus the full history of each one and of the total. */
export async function fetchPortfolio(store: SessionStore): Promise<Portfolio> {
  const today = new Date().toISOString().slice(0, 10);
  const funds: Fund[] = [];
  const parts = new Map<string, Point[][]>();
  let discarded = 0;
  let discardedUntil: string | undefined;

  for (const account of await fetchAccounts(store)) {
    funds.push(...parseFunds(account));
    const body = unwrap(await fetchJson('history', store, String(account.accountId)));
    for (const [isin, raw] of Object.entries<Json[]>(body?.positions ?? {})) {
      if (isBroker(account, isin)) continue;
      const parsed = parseSeries(raw);
      parts.set(isin, [...(parts.get(isin) ?? []), parsed.points]);
      discarded += parsed.discarded;
      if (parsed.discardedUntil && parsed.discardedUntil > (discardedUntil ?? '')) discardedUntil = parsed.discardedUntil;
    }
  }

  // The history lags the current position by a valuation, so today's point comes from the funds.
  const withToday = (points: Point[], held: Fund[]): Point[] =>
    held.length
      ? [
          ...points.filter((p) => p.date < today),
          {
            date: today,
            invested: held.reduce((t, f) => t + f.invested, 0),
            marketValue: held.reduce((t, f) => t + f.marketValue, 0),
          },
        ]
      : points;

  const isins = new Set([...byValue(funds).map((f) => f.isin), ...parts.keys()]);
  return {
    funds,
    total: withToday(sumSeries([...parts.values()].flat()), funds),
    series: [...isins].map((isin) => {
      const held = funds.filter((f) => f.isin === isin);
      return { isin, name: held[0]?.name ?? isin, points: withToday(sumSeries(parts.get(isin) ?? []), held) };
    }),
    discarded,
    discardedUntil,
  };
}

function isBroker(account: Json, isin: string): boolean {
  const groups: Json[] = Object.values(account.securitiesAccountInvestments ?? {});
  return groups.some((g) => g?.investmentList?.some((i: Json) => i.isin === isin && i.investmentProductType === 'BROKER'));
}

/** Drops everything before the last impossible price jump: early data can be badly valued. */
export function parseSeries(raw: Json[]) {
  const all = raw
    .map((p) => {
      if (typeof p.date !== 'string') throw new SafeError('Unexpected history response shape: no date');
      const marketValue = amount(p, 'marketValue');
      return {
        point: { date: p.date.slice(0, 10), invested: amount(p, 'investmentAddedValue'), marketValue } as Point,
        price: marketValue / amount(p, 'totalShares'),
      };
    })
    .sort((a, b) => a.point.date.localeCompare(b.point.date));

  let start = 0;
  for (let i = 1; i < all.length; i++) {
    if (Math.abs(all[i]!.price / all[i - 1]!.price - 1) > MAX_PRICE_MOVE) start = i;
  }
  return {
    points: all.slice(start).map((p) => p.point),
    discarded: start,
    discardedUntil: all[start - 1]?.point.date,
  };
}

/** Adds funds up by date. A fund missing on a date keeps its previous value until its series ends. */
export function sumSeries(series: Point[][]): Point[] {
  const dates = [...new Set(series.flatMap((s) => s.map((p) => p.date)))].sort();
  return dates.map((date) => {
    const total: Point = { date, invested: 0, marketValue: 0 };
    for (const s of series) {
      if (!s.length || s.at(-1)!.date < date) continue;
      const point = s.findLast((p) => p.date <= date);
      total.invested += point?.invested ?? 0;
      total.marketValue += point?.marketValue ?? 0;
    }
    return total;
  });
}

/** Last point of each month. */
export function monthEnds(points: Point[]): Point[] {
  return [...new Map(points.map((p) => [p.date.slice(0, 7), p])).values()];
}

export const profit = (p: Point) => p.marketValue - p.invested;
export const profitRate = (p: Point) => (p.invested ? profit(p) / p.invested : 0);

export function skippedNote({ discarded, discardedUntil }: Pick<Portfolio, 'discarded' | 'discardedUntil'>): string {
  return discarded ? `Skipped ${discarded} early points with impossible valuations (up to ${discardedUntil}).` : '';
}

/** P&L change of each month against the previous one; the first month has nothing to compare with. */
export function monthlyChanges(points: Point[]): { month: string; change: number }[] {
  const months = monthEnds(points);
  return months.slice(1).map((p, i) => ({ month: p.date.slice(0, 7), change: profit(p) - profit(months[i]!) }));
}
