import { fetchJson } from './api.ts';
import { SafeError } from './safety.ts';
import type { SessionStore } from './session.ts';
import { eur, pct, table } from './table.ts';

export interface Fund {
  name: string;
  isin: string;
  invested: number;
  marketValue: number;
  profit: number;
  /** What the P&L % is measured against, when it is not the amount invested. */
  capital?: number;
}

export type Json = any;
export const unwrap = (body: Json): Json => body?.payload?.data ?? body;

/** Raw detail of every securities account, fetched one at a time to go easy on the API. */
export async function fetchAccounts(store: SessionStore): Promise<Json[]> {
  const list = unwrap(await fetchJson('accounts', store));
  if (!Array.isArray(list)) throw new SafeError('Unexpected accounts response shape');
  const accounts: Json[] = [];
  for (const { accountId } of list) {
    if (accountId == null) throw new SafeError('Unexpected accounts response shape: no accountId');
    accounts.push(unwrap(await fetchJson('account', store, String(accountId))));
  }
  return accounts;
}

/** Funds held in an account; stocks and ETFs are left out. */
export function parseFunds(account: Json): Fund[] {
  const groups: Json[] = Object.values(account?.securitiesAccountInvestments ?? {});
  return groups
    .flatMap((group) => group?.investmentList ?? [])
    .filter((item) => item.investmentProductType !== 'BROKER')
    .map((item) => ({
      name: String(item.investmentName),
      isin: String(item.isin),
      invested: amount(item, 'initialInvestment'),
      marketValue: amount(item, 'marketValue'),
      profit: amount(item, 'profit'),
    }));
}

/** Fails instead of showing a wrong figure when a field is missing. */
export function amount(item: Json, field: string): number {
  const value = item[field];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new SafeError(`Unexpected response shape: ${field} is not a number`);
  }
  return value;
}

export const byValue = (funds: Fund[]) => [...funds].sort((a, b) => b.marketValue - a.marketValue);

/** One header line, one line per fund (largest first) and a total. A period gives its own capital for the total. */
export function formatFunds(funds: Fund[], period?: { capital?: number }): string {
  if (!funds.length) return 'No funds found.';
  const sum = (key: 'invested' | 'marketValue' | 'profit') => funds.reduce((t, f) => t + f[key], 0);
  const total = { name: 'TOTAL', isin: '', invested: sum('invested'), marketValue: sum('marketValue'), profit: sum('profit') };
  const rows = byValue(funds).concat({ ...total, capital: period?.capital });
  const base = (f: Fund) => (period ? (f.capital ?? 0) : f.invested);
  return table(
    [
      ['Fund', 'ISIN', 'Invested', 'Value', 'P&L', 'P&L %'],
      ...rows.map((f) => [f.name.slice(0, 40), f.isin, eur(f.invested), eur(f.marketValue), eur(f.profit), pct(f.profit, base(f))]),
    ],
    2,
  );
}
