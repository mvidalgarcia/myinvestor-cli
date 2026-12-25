import assert from 'node:assert/strict';
import { PassThrough, Writable } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import { render } from 'ink';
import { createElement } from 'react';
import { demoPortfolio } from '../scripts/demo-data.ts';
import { App, type Actions } from '../src/app.ts';
import { SessionError } from '../src/safety.ts';

const KEYS = { up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', enter: '\r', esc: '\x1b' };
const ROWS = 34;
type Key = keyof typeof KEYS | (string & {});

const portfolio = demoPortfolio();
const working: Actions = { load: async () => portfolio, login: async () => {}, sessionEnd: () => undefined };

/** Runs the app in a simulated terminal, where keys can be pressed and the screen read. */
function start(t: TestContext, actions: Partial<Actions> = {}, columns = 126) {
  let screen = '';
  const stdout = Object.assign(
    new Writable({
      write(chunk, _encoding, done) {
        const text = stripVTControlCharacters(String(chunk));
        if (text.trim()) screen = text;
        done();
      },
    }),
    { columns, rows: ROWS, isTTY: true },
  );
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => {}, ref: () => {}, unref: () => {} });
  const app = render(createElement(App, { ...working, ...actions }), {
    stdout,
    stdin,
    debug: true, // writes each frame whole
    interactive: true, // CI turns it off otherwise
    patchConsole: false,
  });
  t.after(() => app.unmount());

  const see = async (...expected: RegExp[]) => {
    const deadline = Date.now() + 3000;
    while (!expected.every((e) => e.test(screen))) {
      const missing = expected.filter((e) => !e.test(screen)).join(', ');
      if (Date.now() > deadline) assert.fail(`Not on screen: ${missing}\n${screen}`);
      await sleep(5);
    }
    await sleep(20); // Ink listens for keys just after drawing.
    // Lines that are too wide wrap, and push the screen out of the window.
    const height = screen.trimEnd().split('\n').length;
    assert.ok(height <= ROWS, `The screen takes ${height} rows of ${ROWS}\n${screen}`);
    return screen;
  };
  return {
    see,
    /** Presses a key and waits until the screen shows what is expected. */
    press: (key: Key, ...expected: RegExp[]) => {
      stdin.write(KEYS[key as keyof typeof KEYS] ?? key);
      return see(...expected);
    },
    exited: app.waitUntilExit(),
  };
}

for (const columns of [126, 80]) {
  test(`every screen opens and answers its keys at ${columns} columns`, async (t) => {
    const { see, press } = start(t, {}, columns);
    await see(/❯ P&L chart/, /P&L by period/, /Funds/, /If you sold today/, /Log in again/, /Quit/);

    await press('enter', /All funds/, /P&L in €/, /High .* Low /);
    await press('u', /P&L in %/);
    await press('left', /●/);
    await press('down', /IE00BYX5NX33/);
    for (const period of '123456') await press(period, /High .* Low /);
    await press('esc', /❯ P&L chart/);

    await press('down', /❯ P&L by period/);
    await press('enter', /P&L by month · \d+ of \d+ months up/, /\d{4}-\d{2} +-?[\d.,]+\s€/, /█/);
    await press('m', /P&L by year · /, /\n *\d{4} +-?[\d.,]+\s€/);
    await press('u', /P&L by year, % of/, /\n *\d{4} +-?[\d,]+\s%/);
    await press('down', /IE00BYX5NX33/);
    await press('esc', /❯ P&L chart/);

    await press('down', /❯ P&L by period/);
    await press('down', /❯ Funds/);
    await press('enter', /P&L since you started/, /TOTAL/, /P&L by fund/);
    await press('left', /P&L added in \d{4},/);
    await press('m', /P&L added in \d{4}-\d{2},/);
    await press('m', /P&L added in \d{4},/);
    await press('right', /P&L since you started/);
    await press('enter', /IE00BYX5NX33/, /High .* Low /);
    await press('esc', /❯ P&L chart/);

    await press('up', /❯ Quit/);
    await press('up', /❯ Log in again/);
    await press('up', /❯ If you sold today/);
    await press('enter', /Net per month +-?[\d.,]+\s€/, /on average since \d{4}-\d{2}-\d{2}/, /TOTAL/);
  });
}

test('without a session it asks to log in, and then loads the funds', async (t) => {
  let session = false;
  const { see, press } = start(t, {
    load: async () => {
      if (!session) throw new SessionError('You are not logged in.');
      return portfolio;
    },
    login: async () => void (session = true),
  });
  await see(/You are not logged in\./, /l log in/);
  await press('l', /❯ P&L chart/);
});

test('an unexpected error is shown without its message, and r retries', async (t) => {
  let fail = true;
  const { see, press } = start(t, {
    load: async () => {
      if (fail) throw new Error('bad header: Bearer SECRET');
      return portfolio;
    },
  });
  assert.doesNotMatch(await see(/Unexpected error/, /r retry/), /SECRET|Bearer/);
  fail = false;
  await press('r', /❯ P&L chart/);
});

test('an account without funds or history does not break any screen', async (t) => {
  const { see, press } = start(t, { load: async () => ({ funds: [], total: [], series: [], discarded: 0 }) });
  await see(/❯ P&L chart/);
  await press('enter', /All funds: no history/);
  await press('esc', /❯ P&L chart/);
  await press('down', /❯ P&L by period/);
  await press('enter', /Not enough history yet/);
  await press('esc', /❯ P&L chart/);
  await press('down', /❯ P&L by period/);
  await press('down', /❯ Funds/);
  await press('enter', /No funds found/);
  await press('left', /No funds found/);
  await press('m', /No funds found/);
  await press('esc', /❯ P&L chart/);
  for (const next of [/❯ P&L by period/, /❯ Funds/, /❯ If you sold today/]) await press('down', next);
  await press('enter', /needs at least a month of history/);
});

test('q quits', async (t) => {
  const { see, press, exited } = start(t);
  await see(/❯ P&L chart/);
  void press('q');
  await exited;
});
