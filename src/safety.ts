/** An error we wrote ourselves: its message never contains tokens, so it can be shown. */
export class SafeError extends Error {}

/** There is no usable session: the user has to log in again. */
export class SessionError extends SafeError {}

/**
 * Foreign error messages are never printed: JSON.parse and fetch quote
 * the text that failed, which may be a token.
 */
export function describeError(err: unknown): string {
  if (err instanceof SafeError) return err.message;
  if (err instanceof Error && err.name === 'TimeoutError') return 'MyInvestor took too long to answer. Try again.';
  const name = err instanceof Error ? err.name : 'unknown';
  return `Unexpected error (${name}). Details hidden to avoid leaking tokens.`;
}

export function hardenEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new SafeError('NODE_TLS_REJECT_UNAUTHORIZED=0 disables TLS verification. Unset it to continue.');
  }
  // These make Playwright dump its internal traffic, tokens included.
  delete env.DEBUG;
  delete env.DEBUG_FILE;
  delete env.PWDEBUG;
  // Makes Ink open a connection to React DevTools.
  delete env.DEV;
}
