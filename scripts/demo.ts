/**
 * Runs the app with invented figures: no login, no network, no keychain.
 * The funds are real, but their amounts and history are random and mean nothing.
 */
import { demoPortfolio } from './demo-data.ts';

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
