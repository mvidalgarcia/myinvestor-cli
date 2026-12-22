import { SafeError, SessionError } from './safety.ts';
import type { Session, SessionStore } from './session.ts';

export const API = 'https://api.myinvestor.es';
const REFRESH_PATH = '/login/api/v1/auth/token/refresh';

// Allowlist: the client can only GET these paths.
// Never add anything that trades (buys, sells, transfers, cancellations).
export const READ_ONLY = {
  profile: () => '/cperf-server/api/v3/customers/self',
  accounts: () => '/cperf-server/api/v2/securities-accounts/self-basic',
  account: (id: string) => `/cperf-server/api/v2/securities-accounts/${encodeURIComponent(id)}`,
  history: (id: string) =>
    `/cperf-server/api/v2/securities-accounts/${encodeURIComponent(id)}/positions?groupType=SINCE_BEGINNING`,
};
export type Endpoint = keyof typeof READ_ONLY;

export class ApiError extends SafeError {
  status: number;
  constructor(what: string, status: number) {
    super(`${what}: HTTP ${status}`);
    this.status = status;
  }
}

export function get(session: Session, endpoint: Endpoint, id = ''): Promise<Response> {
  return fetch(API + READ_ONLY[endpoint](id), {
    headers: {
      ...session.clientHeaders,
      accept: 'application/json',
      authorization: `Bearer ${session.accessToken}`,
    },
    redirect: 'error', // a redirect could forward the tokens to another host
    signal: AbortSignal.timeout(20_000),
  });
}

/** Exchanges the refresh token and saves the new session before returning it. */
export async function refresh(session: Session, store: SessionStore): Promise<Session> {
  const res = await fetch(API + REFRESH_PATH, {
    method: 'POST',
    headers: {
      ...session.clientHeaders,
      accept: 'application/json',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
    redirect: 'error', // a redirect could forward the tokens to another host
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401) throw new SessionError('Session expired.');
  if (!res.ok) throw new ApiError('Could not refresh the session', res.status);

  const data = (await res.json())?.payload?.data;
  if (!data?.accessToken || !data.refreshToken) {
    throw new SafeError('Unexpected refresh response shape');
  }
  const next: Session = {
    ...session,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + Number(data.expiresIn ?? 0) * 1000,
    ...(data.refreshExpiresIn && { refreshExpiresAt: Date.now() + Number(data.refreshExpiresIn) * 1000 }),
  };
  store.save(next);
  return next;
}

/** GET that refreshes the session if the token has expired or the API answers 401. */
export async function fetchJson(
  endpoint: Endpoint,
  store: SessionStore,
  id?: string,
): Promise<unknown> {
  let session = store.load();
  if (!session) throw new SessionError('You are not logged in.');

  let refreshed = false;
  if (session.expiresAt < Date.now() + 10_000) {
    session = await refresh(session, store);
    refreshed = true;
  }
  let res = await get(session, endpoint, id);
  if (res.status === 401 && !refreshed) {
    session = await refresh(session, store);
    res = await get(session, endpoint, id);
  }
  if (!res.ok) throw new ApiError(endpoint, res.status);
  return res.json();
}
