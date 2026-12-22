/**
 * Runs the app with invented figures: no login, no network, no keychain.
 * The funds are real, but their amounts and history are random and mean nothing.
 */
import type { Fund } from '../src/funds.ts';
import { sumSeries, type Point, type Portfolio, type Series } from '../src/history.ts';

const DAY = 86_400_000;
const FUNDS = [
  { name: 'Fidelity MSCI World Index Fund P-ACC-EUR', isin: 'IE00BYX5NX33', monthly: 400, yearsAgo: 2.4, drift: 0.11, swing: 1 },
  { name: 'Vanguard U.S. 500 Stock Index Fund EUR Acc', isin: 'IE0032126645', monthly: 250, yearsAgo: 1.9, drift: 0.13, swing: 1.15 },
  { name: 'Fidelity MSCI Emerging Markets Index Fund P-ACC-EUR', isin: 'IE00BYX5M476', monthly: 150, yearsAgo: 1.5, drift: 0.08, swing: 1.3 },
  { name: 'Vanguard Global Small-Cap Index Fund EUR Acc', isin: 'IE00B42W3S00', monthly: 100, yearsAgo: 0.9, drift: -0.09, swing: 1.4 },
];

/** Fixed seed, so every run draws the same curves. */
function randomizer(seed: number) {
  return () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return seed / 4_294_967_296;
  };
}

function demoPortfolio(): Portfolio {
  const random = randomizer(222);
  const noise = () => random() + random() + random() - 1.5;
  const today = Math.floor(Date.now() / DAY);
  const days = 900;
  // Shared by every fund, so they rise and fall together like real markets do.
  const market = Array.from({ length: days + 1 }, () => noise() * 0.011);

  const series: Series[] = FUNDS.map((fund) => {
    const points: Point[] = [];
    const first = Math.round(days - fund.yearsAgo * 365);
    let price = 100;
    let shares = 0;
    let invested = 0;
    for (let i = first; i <= days; i++) {
      price *= 1 + fund.drift / 365 + market[i]! * fund.swing + noise() * 0.003;
      if ((i - first) % 30 === 0) {
        const amount = i === first ? fund.monthly * 6 : fund.monthly;
        shares += amount / price;
        invested += amount;
      }
      // Same detail as the real API: daily for the last year, weekly before.
      if (days - i <= 365 || (days - i) % 7 === 0) {
        points.push({ date: new Date((today - days + i) * DAY).toISOString().slice(0, 10), invested, marketValue: shares * price });
      }
    }
    return { isin: fund.isin, name: fund.name, points };
  });

  const funds: Fund[] = series.map(({ isin, name, points }) => {
    const { invested, marketValue } = points.at(-1)!;
    return { isin, name, invested, marketValue, profit: marketValue - invested };
  });
  return { funds, series, total: sumSeries(series.map((s) => s.points)), discarded: 0 };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

process.env.NODE_ENV ??= 'production';
const { runApp } = await import('../src/app.ts');
await runApp({
  load: async () => {
    await wait(700);
    return demoPortfolio();
  },
  login: () => wait(1500).then(() => undefined),
  sessionEnd: () => Date.now() + 30 * 60_000,
});
