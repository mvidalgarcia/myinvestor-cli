import { Box, render, Text, useApp, useInput, useWindowSize } from 'ink';
import { createElement as h, useCallback, useEffect, useState, type ReactNode } from 'react';
import { drawBars, drawChart, moveCursor, sparkline, type Tone } from './chart.ts';
import { byValue, formatFunds, type Fund } from './funds.ts';
import {
  periodReturn,
  periodsOf,
  pointsIn,
  profit,
  profitRate,
  skippedNote,
  type Point,
  type Portfolio,
} from './history.ts';
import { describeError, SessionError } from './safety.ts';
import { formatSale, hypotheticalSale } from './sale.ts';
import { eur, pct } from './table.ts';

export interface Actions {
  load(): Promise<Portfolio>;
  login(onStatus: (message: string) => void): Promise<void>;
  /** Epoch ms after which a new login is needed, if known. */
  sessionEnd(): number | undefined;
}

type Screen =
  | { name: 'menu' }
  | { name: 'funds' }
  | { name: 'periods' }
  | { name: 'sale' }
  | { name: 'chart'; isin?: string };
type State =
  | { status: 'busy'; message: string }
  | { status: 'failed'; message: string; needsLogin: boolean }
  | { status: 'ready'; portfolio: Portfolio; sessionEnd?: number };

const COLORS: Record<Tone, string | undefined> = {
  gain: 'green',
  loss: 'red',
  zero: 'gray',
  cursor: 'yellow',
  none: undefined,
};

const TREND_WIDTH = 16;

const PERIODS = [
  { label: '1M', select: (points: Point[]) => lastMonths(points, 1) },
  { label: '3M', select: (points: Point[]) => lastMonths(points, 3) },
  { label: '6M', select: (points: Point[]) => lastMonths(points, 6) },
  { label: 'YTD', select: yearToDate },
  { label: '1Y', select: (points: Point[]) => lastMonths(points, 12) },
  { label: 'All', select: (points: Point[]) => points },
];

export async function runApp(actions: Actions): Promise<void> {
  // The alternate screen keeps balances out of the terminal scrollback.
  await render(h(App, actions), { alternateScreen: true }).waitUntilExit();
}

export function App({ load, login, sessionEnd }: Actions) {
  const { exit } = useApp();
  const [screen, setScreen] = useState<Screen>({ name: 'menu' });
  const [state, setState] = useState<State>({ status: 'busy', message: 'Loading your funds…' });

  const run = useCallback(
    async (withLogin: boolean) => {
      try {
        if (withLogin) {
          setState({ status: 'busy', message: 'Log in to MyInvestor in the window that opens. It closes by itself.' });
          await login((message) => setState({ status: 'busy', message }));
        }
        setState({ status: 'busy', message: 'Loading your funds…' });
        const portfolio = await load();
        setState({ status: 'ready', portfolio, sessionEnd: sessionEnd() });
      } catch (err) {
        setState({ status: 'failed', message: describeError(err), needsLogin: err instanceof SessionError });
      }
    },
    [load, login, sessionEnd],
  );
  useEffect(() => void run(false), [run]);

  useInput((input, key) => {
    if (input === 'q') exit();
    else if (state.status === 'busy') return;
    else if (key.escape) setScreen({ name: 'menu' });
    else if (input === 'r') void run(false);
    else if (input === 'l') void run(true);
  });

  let body: ReactNode;
  if (state.status === 'busy') {
    body = h(Text, { color: 'cyan' }, state.message);
  } else if (state.status === 'failed') {
    body = h(
      Box,
      { flexDirection: 'column' },
      h(Text, { color: 'red' }, state.message),
      h(Hints, { keys: state.needsLogin ? 'l log in · q quit' : 'r retry · l log in · q quit' }),
    );
  } else if (screen.name === 'menu') {
    body = h(Menu, {
      portfolio: state.portfolio,
      sessionEnd: state.sessionEnd,
      open: setScreen,
      login: () => void run(true),
      quit: exit,
    });
  } else if (screen.name === 'funds') {
    body = h(Funds, { portfolio: state.portfolio, open: setScreen });
  } else if (screen.name === 'periods') {
    body = h(Periods, { portfolio: state.portfolio });
  } else if (screen.name === 'sale') {
    body = h(SaleView, { portfolio: state.portfolio });
  } else {
    body = h(ChartView, { portfolio: state.portfolio, initial: screen.isin });
  }
  return h(
    Box,
    { flexDirection: 'column', paddingX: 1 },
    h(Text, { bold: true, color: 'cyan' }, 'MyInvestor'),
    h(Text, null, ' '),
    body,
  );
}

function Hints({ keys }: { keys: string }) {
  return h(Box, { marginTop: 1 }, h(Text, { dimColor: true }, keys));
}

function Profit({ point }: { point: Point }) {
  const amount = profit(point);
  return h(Text, { bold: true, color: amount < 0 ? 'red' : 'green' }, `${eur(amount)} (${pct(amount, point.invested)})`);
}

function useSelection(count: number, onEnter: (index: number) => void): number {
  const [stored, setIndex] = useState(0);
  // The list can get shorter.
  const index = Math.min(stored, count - 1);
  useInput((_, key) => {
    if (key.upArrow) setIndex((index + count - 1) % count);
    if (key.downArrow) setIndex((index + 1) % count);
    if (key.return) onEnter(index);
  });
  return index;
}

function Menu(props: {
  portfolio: Portfolio;
  sessionEnd?: number;
  open: (s: Screen) => void;
  login: () => void;
  quit: () => void;
}) {
  const items = [
    { label: 'P&L chart', run: () => props.open({ name: 'chart' }) },
    { label: 'P&L by period', run: () => props.open({ name: 'periods' }) },
    { label: 'Funds', run: () => props.open({ name: 'funds' }) },
    { label: 'If you sold today', run: () => props.open({ name: 'sale' }) },
    { label: 'Log in again', run: props.login },
    { label: 'Quit', run: props.quit },
  ];
  const selected = useSelection(items.length, (i) => items[i]!.run());
  const now = props.portfolio.total.at(-1);
  return h(
    Box,
    { flexDirection: 'column' },
    now && h(Text, null, `Value ${eur(now.marketValue)}   P&L `, h(Profit, { point: now })),
    h(Text, null, ' '),
    ...items.map((item, i) =>
      h(Text, { key: item.label, color: i === selected ? 'cyan' : undefined }, `${i === selected ? '❯' : ' '} ${item.label}`),
    ),
    props.sessionEnd &&
      h(
        Box,
        { marginTop: 1 },
        h(Text, { dimColor: true }, `Session valid until ${new Date(props.sessionEnd).toLocaleTimeString('es-ES', { timeStyle: 'short' })}`),
      ),
    h(Hints, { keys: '↑↓ move · enter open · r reload · q quit' }),
  );
}

function Funds({ portfolio, open }: { portfolio: Portfolio; open: (s: Screen) => void }) {
  const [monthly, setMonthly] = useState(false);
  // Empty for the P&L since the beginning.
  const [period, setPeriod] = useState('');
  const history = portfolio.series.flatMap((s) => s.points);
  const periods = [...periodsOf(history, monthly ? 7 : 4), ''];
  const position = periods.indexOf(period);
  const result = period ? periodReturn(portfolio.series, period) : undefined;
  const funds = result?.funds ?? byValue(portfolio.funds);

  useInput((input, key) => {
    if (key.leftArrow) setPeriod(periods[Math.max(0, position - 1)]!);
    if (key.rightArrow) setPeriod(periods[Math.min(periods.length - 1, position + 1)]!);
    if (input === 'm') {
      setMonthly(!monthly);
      // From a year to its last month, and from a month to its year.
      setPeriod(monthly ? period.slice(0, 4) : period && periodsOf(pointsIn(history, period), 7).at(-1)!);
    }
  });

  // The last line is the total, which opens the chart without a fund.
  const selected = useSelection(funds.length + 1, (i) => open({ name: 'chart', isin: funds[i]?.isin }));
  const [header, ...lines] = formatFunds(funds, result).split('\n');
  // The trend goes first so that narrow terminals do not cut it off.
  const trend = (isin?: string) => {
    const all = isin ? portfolio.series.find((s) => s.isin === isin)!.points : portfolio.total;
    const points = period ? pointsIn(all, period) : lastMonths(all, 12);
    const samples = points.map((p) => ({ date: p.date, value: profit(p) }));
    const amount = result ? (isin ? funds.find((f) => f.isin === isin)!.profit : result.profit) : samples.at(-1)?.value;
    return h(Text, { color: (amount ?? 0) < 0 ? 'red' : 'green' }, sparkline(samples, TREND_WIDTH));
  };
  return h(
    Box,
    { flexDirection: 'column' },
    h(PeriodTabs, { periods, position }),
    h(
      Text,
      { dimColor: true, wrap: 'truncate' },
      result
        ? `  P&L added in ${period}, and its % of the average money you had in. Invested and value at the end.`
        : '  P&L since you started, and its % of the money invested.',
    ),
    h(Text, null, ' '),
    h(Text, { bold: true, wrap: 'truncate' }, `  ${`P&L, ${period || '1 year'}`.padEnd(TREND_WIDTH)}  ${header}`),
    ...lines.map((line, i) =>
      h(
        Text,
        { key: i, wrap: 'truncate', color: i === selected ? 'cyan' : undefined, bold: i === funds.length },
        `${i === selected ? '❯' : ' '} `,
        trend(funds[i]?.isin),
        `  ${line}`,
      ),
    ),
    h(FundBars, { funds }),
    h(Hints, { keys: `←→ period · m ${monthly ? 'years' : 'months'} · ↑↓ move · enter chart · esc menu · q quit` }),
  );
}

/** The periods around the selected one, as many as fit. */
function PeriodTabs({ periods, position }: { periods: string[]; position: number }) {
  const { columns } = useWindowSize();
  const fit = Math.max(1, Math.floor((columns - 8) / 9));
  const start = Math.max(0, Math.min(position - Math.floor(fit / 2), periods.length - fit));
  return h(
    Text,
    { wrap: 'truncate' },
    start ? '‹ ' : '  ',
    ...periods.slice(start, start + fit).map((p, i) =>
      h(Text, { key: p, inverse: start + i === position, dimColor: start + i !== position }, ` ${p || 'All'} `),
    ),
    start + fit < periods.length ? ' ›' : '',
  );
}

/** Points of the calendar year of the last point. */
export function yearToDate(points: Point[]): Point[] {
  const year = points.at(-1)?.date.slice(0, 4);
  return points.filter((p) => p.date.startsWith(year!));
}

/** Points within the last `months` months, counted back from the last point. */
export function lastMonths(points: Point[], months: number): Point[] {
  const last = points.at(-1);
  if (!last) return points;
  const from = new Date(last.date);
  const day = from.getUTCDate();
  from.setUTCMonth(from.getUTCMonth() - months);
  // Shorter month: step back to its last day instead of spilling into the next one.
  if (from.getUTCDate() !== day) from.setUTCDate(0);
  const start = from.toISOString().slice(0, 10);
  return points.filter((p) => p.date >= start);
}

/** How much each fund contributes to the P&L, best first. */
function FundBars({ funds }: { funds: Fund[] }) {
  const { columns } = useWindowSize();
  if (!funds.length) return null;
  const ranked = [...funds].sort((a, b) => b.profit - a.profit);
  const names = ranked.map((f) => f.name.slice(0, 24));
  const amounts = ranked.map((f) => eur(f.profit));
  const nameWidth = Math.max(...names.map((n) => n.length));
  const amountWidth = Math.max(...amounts.map((a) => a.length));
  const bars = drawBars(ranked.map((f) => f.profit), Math.max(10, columns - nameWidth - amountWidth - 9));
  return h(
    Box,
    { flexDirection: 'column', marginTop: 1 },
    h(Text, { bold: true }, '  P&L by fund'),
    ...ranked.map((f, i) => {
      const color = f.profit < 0 ? 'red' : 'green';
      return h(
        Text,
        { key: i, wrap: 'truncate' },
        `  ${names[i]!.padEnd(nameWidth)}  `,
        h(Text, { color }, amounts[i]!.padStart(amountWidth)),
        '  ',
        h(Text, { color }, bars[i]!.left),
        h(Text, { dimColor: true }, '│'),
        h(Text, { color }, bars[i]!.right),
      );
    }),
  );
}

const seriesOptions = (portfolio: Portfolio) => [
  { isin: '', name: 'All funds', points: portfolio.total },
  ...portfolio.series,
];

/** One bar per month or year, with the same figures as Funds. */
function Periods({ portfolio }: { portfolio: Portfolio }) {
  const options = seriesOptions(portfolio);
  const { columns, rows } = useWindowSize();
  const [selected, setSelected] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [yearly, setYearly] = useState(false);
  const [percent, setPercent] = useState(false);

  const option = options[selected]!;
  const series = option.isin ? portfolio.series.filter((s) => s.isin === option.isin) : portfolio.series;
  const all = periodsOf(series.flatMap((s) => s.points), yearly ? 4 : 7).map((period) => {
    const { profit, capital } = periodReturn(series, period);
    return {
      period,
      value: percent ? (capital ? profit / capital : 0) : profit,
      label: percent ? pct(profit, capital ?? 0) : eur(profit),
    };
  });
  const visible = Math.max(3, rows - 9);
  const maxSkipped = Math.max(0, all.length - visible);
  const end = all.length - Math.min(skipped, maxSkipped);
  const first = Math.max(0, end - visible);
  const shown = all.slice(first, end);

  useInput((input, key) => {
    const select = (step: number) => {
      setSelected((i) => (i + step + options.length) % options.length);
      setSkipped(0);
    };
    if (key.upArrow) select(-1);
    if (key.downArrow) select(1);
    if (input === 'm') {
      setYearly((y) => !y);
      setSkipped(0);
    }
    if (input === 'u') setPercent((p) => !p);
    if (key.leftArrow) setSkipped((n) => Math.min(maxSkipped, n + 1));
    if (key.rightArrow) setSkipped((n) => Math.max(0, Math.min(maxSkipped, n) - 1));
  });

  const labelWidth = Math.max(0, ...all.map((p) => p.label.length));
  // Scaled over every period, so bars keep their size while scrolling.
  const bars = drawBars(all.map((p) => p.value), Math.max(10, columns - labelWidth - 14));
  const unit = yearly ? 'year' : 'month';
  const up = all.filter((p) => p.value > 0).length;
  return h(
    Box,
    { flexDirection: 'column' },
    h(Text, { bold: true, wrap: 'truncate' }, `${option.name}  `, h(Text, { dimColor: true }, option.isin)),
    h(Text, { dimColor: true, wrap: 'truncate' }, `P&L by ${unit}${percent ? ', % of the average money you had in' : ''} · ${up} of ${all.length} ${unit}s up`),
    h(Text, null, ' '),
    ...(shown.length ? [] : [h(Text, { key: 'none' }, 'Not enough history yet.')]),
    ...shown.map(({ period, value, label }, i) => {
      const bar = bars[first + i]!;
      const color = value < 0 ? 'red' : 'green';
      return h(
        Text,
        { key: period, wrap: 'truncate' },
        `${period}  `,
        h(Text, { color }, label.padStart(labelWidth)),
        '  ',
        h(Text, { color }, bar.left),
        h(Text, { dimColor: true }, '│'),
        h(Text, { color }, bar.right),
      );
    }),
    h(Hints, {
      keys: `${maxSkipped ? '←→ older/newer · ' : ''}↑↓ fund · m ${yearly ? 'months' : 'years'} · u €/% · esc menu · q quit`,
    }),
  );
}

/** What selling everything today would leave. Only a calculation: the app cannot sell. */
function SaleView({ portfolio }: { portfolio: Portfolio }) {
  const sale = hypotheticalSale(portfolio, new Date().toISOString().slice(0, 10));
  const { netPerMonth, since } = sale.total;
  const [header, ...lines] = formatSale(sale).split('\n');
  return h(
    Box,
    { flexDirection: 'column' },
    h(
      Text,
      { wrap: 'truncate' },
      'Net per month  ',
      netPerMonth === undefined
        ? h(Text, { dimColor: true }, 'needs at least a month of history')
        : h(Text, { bold: true, color: netPerMonth < 0 ? 'red' : 'green' }, eur(netPerMonth)),
      since && h(Text, { dimColor: true }, `  on average since ${since}`),
    ),
    h(Text, null, ' '),
    h(Text, { bold: true, wrap: 'truncate' }, header),
    ...lines.map((line, i) => h(Text, { key: i, wrap: 'truncate', bold: i === lines.length - 1 }, line)),
    h(Text, null, ' '),
    h(Text, { dimColor: true }, 'Estimate with the Spanish savings tax (19–30 %), as if this were your only savings income this year.'),
    h(Text, { dimColor: true }, 'Each fund counts from its own first investment, so the monthly figures do not add up to the total.'),
    h(Hints, { keys: 'r reload · esc menu · q quit' }),
  );
}

function ChartView({ portfolio, initial }: { portfolio: Portfolio; initial?: string }) {
  const options = seriesOptions(portfolio);
  const { columns: width, rows } = useWindowSize();
  const [selected, setSelected] = useState(Math.max(0, options.findIndex((o) => o.isin === (initial ?? ''))));
  const [period, setPeriod] = useState(PERIODS.length - 1);
  const [percent, setPercent] = useState(false);
  const [cursor, setCursor] = useState<number>();

  const option = options[selected]!;
  const points = PERIODS[period]!.select(option.points);
  const measure = percent ? profitRate : profit;
  const chart = points.length
    ? drawChart(points.map((p) => ({ date: p.date, value: measure(p) })), {
        width: width - 2,
        height: Math.max(5, Math.min(24, rows - 14)),
        format: percent ? (v) => pct(v, 1) : (v) => `${Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' })} €`,
        cursor,
      })
    : undefined;

  useInput((input, key) => {
    const select = (step: number) => {
      setSelected((i) => (i + step + options.length) % options.length);
      setCursor(undefined);
    };
    if (key.upArrow) select(-1);
    if (key.downArrow) select(1);
    if (input === 'u') setPercent((p) => !p);
    if (PERIODS[Number(input) - 1]) {
      setPeriod(Number(input) - 1);
      setCursor(undefined);
    }
    if (chart && (key.leftArrow || key.rightArrow)) {
      const direction = key.leftArrow ? -1 : 1;
      setCursor((c) => moveCursor(chart.columns, c ?? points.length - 1, direction));
    }
  });

  if (!chart) {
    return h(
      Box,
      { flexDirection: 'column' },
      h(Text, null, `${option.name}: no history.`),
      h(Hints, { keys: '↑↓ fund · esc menu · q quit' }),
    );
  }

  const point = points[cursor ?? points.length - 1]!;
  const ranked = [...points].sort((a, b) => measure(b) - measure(a));
  const show = (p: Point) => `${percent ? pct(profit(p), p.invested) : eur(profit(p))} on ${p.date}`;
  return h(
    Box,
    { flexDirection: 'column' },
    h(Text, { bold: true, wrap: 'truncate' }, `${option.name}  `, h(Text, { dimColor: true }, option.isin)),
    h(
      Text,
      { wrap: 'truncate' },
      `${point.date}   P&L `,
      h(Profit, { point }),
    ),
    h(Text, { dimColor: true, wrap: 'truncate' }, `Value ${eur(point.marketValue)}   Invested ${eur(point.invested)}`),
    h(
      Text,
      null,
      ...PERIODS.map((p, i) =>
        h(Text, { key: p.label, inverse: i === period, dimColor: i !== period }, ` ${i + 1}:${p.label} `),
      ),
      `   P&L in ${percent ? '%' : '€'}`,
    ),
    h(Text, null, ' '),
    ...chart.rows.map((row, i) =>
      h(
        Text,
        { key: `row${i}`, wrap: 'truncate' },
        h(Text, { dimColor: true }, `${row.label} │`),
        ...segments(row.cells).map((s, j) => h(Text, { key: j, color: COLORS[s.tone] }, s.text)),
      ),
    ),
    h(Text, { dimColor: true, wrap: 'truncate' }, chart.axis),
    h(Text, { dimColor: true, wrap: 'truncate' }, chart.dates),
    h(Text, { wrap: 'truncate' }, `High ${show(ranked[0]!)}   Low ${show(ranked.at(-1)!)}`),
    h(Text, { dimColor: true, wrap: 'truncate' }, period === PERIODS.length - 1 ? skippedNote(portfolio) || ' ' : ' '),
    h(Text, { dimColor: true, wrap: 'truncate' }, '←→ move · ↑↓ fund · 1-6 period · u €/% · r reload · esc menu · q quit'),
  );
}

/** Joins neighbouring cells of the same color into one piece of text. */
function segments(cells: { char: string; tone: Tone }[]) {
  const joined: { text: string; tone: Tone }[] = [];
  for (const { char, tone } of cells) {
    const last = joined.at(-1);
    if (last?.tone === tone) last.text += char;
    else joined.push({ text: char, tone });
  }
  return joined;
}
