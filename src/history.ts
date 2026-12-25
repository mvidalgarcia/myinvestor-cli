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
  /** Day of the first investment, also when its valuation was left out of `points`. */
  since?: string;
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
  const starts = new Map<string, string>();
  let discarded = 0;
  let discardedUntil: string | undefined;

  for (const account of await fetchAccounts(store)) {
    funds.push(...parseFunds(account));
    const body = unwrap(await fetchJson('history', store, String(account.accountId)));
    for (const [isin, raw] of Object.entries<Json[]>(body?.positions ?? {})) {
      if (isBroker(account, isin)) continue;
      const parsed = parseSeries(raw);
      parts.set(isin, [...(parts.get(isin) ?? []), parsed.points]);
      const known = starts.get(isin);
      if (parsed.since && (!known || parsed.since < known)) starts.set(isin, parsed.since);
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
      return {
        isin,
        name: held[0]?.name ?? isin,
        points: withToday(sumSeries(parts.get(isin) ?? []), held),
        since: starts.get(isin),
      };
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
    since: all[0]?.point.date,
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

export interface PeriodReturn {
  /** Funds with data in the period. Invested and value are those at its end; `profit` is what the period added. */
  funds: Fund[];
  profit: number;
  /** Average money held during the period; undefined if it lasts less than a day. */
  capital?: number;
}

/**
 * P&L added during a year (YYYY) or month (YYYY-MM), measured from the last point before it.
 * It adds up the funds instead of using the total, where a fund that is no longer held takes its past P&L away.
 */
export function periodReturn(series: Series[], period: string): PeriodReturn {
  const parts = series.flatMap(({ isin, name, points }) => {
    const inside = pointsIn(points, period);
    const last = inside.at(-1);
    if (!last) return [];
    const before = points.findLast((p) => p.date < period);
    // Money counts for the days it was in: what was there at the start, plus or minus what moved later.
    let previous = before ?? inside[0]!;
    let held = before?.marketValue ?? previous.invested;
    let moneyDays = 0;
    for (const point of inside) {
      moneyDays += held * daysBetween(previous.date, point.date);
      held += point.invested - previous.invested;
      previous = point;
    }
    const from = (before ?? inside[0]!).date;
    const fund: Fund = {
      isin,
      name,
      invested: last.invested,
      marketValue: last.marketValue,
      profit: profit(last) - (before ? profit(before) : 0),
      capital: average(moneyDays, from, last.date),
    };
    return [{ fund, moneyDays, from, to: last.date }];
  });
  const from = parts.map((p) => p.from).sort()[0] ?? '';
  const to = parts.map((p) => p.to).sort().at(-1) ?? '';
  return {
    funds: byValue(parts.map((p) => p.fund)),
    profit: parts.reduce((t, p) => t + p.fund.profit, 0),
    capital: average(parts.reduce((t, p) => t + p.moneyDays, 0), from, to),
  };
}

const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const average = (moneyDays: number, from: string, to: string) => (from < to ? moneyDays / daysBetween(from, to) : undefined);

export const pointsIn = (points: Point[], period: string) => points.filter((p) => p.date.startsWith(period));

/** Every year (4 characters) or month (7) with data, oldest first. */
export const periodsOf = (points: Point[], length: 4 | 7) => [...new Set(points.map((p) => p.date.slice(0, length)))].sort();
