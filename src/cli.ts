#!/usr/bin/env node
import { refresh } from './api.ts';
import { fetchPortfolio } from './history.ts';
import { describeError, hardenEnvironment, SafeError } from './safety.ts';
import { keychain } from './session.ts';

try {
  hardenEnvironment();
  if (process.argv.length > 2) throw new SafeError('mi takes no arguments. Run: mi');
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new SafeError('mi needs an interactive terminal.');

  process.env.NODE_ENV ??= 'production';
  // Deferred imports: Ink, React and Playwright read the environment on load, after it is cleaned.
  const { runApp } = await import('./app.ts');
  await runApp({
    load: () => fetchPortfolio(keychain),
    login: async (onStatus) => {
      const { login } = await import('./login.ts');
      const session = await login(onStatus);
      keychain.save(session);
      // Only a refresh tells how long the session lasts.
      await refresh(session, keychain);
    },
    sessionEnd: () => keychain.load()?.refreshExpiresAt,
  });
} catch (err) {
  console.error(describeError(err));
  process.exitCode = 1;
}
