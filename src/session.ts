import { Entry } from '@napi-rs/keyring';

export interface Session {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  expiresAt: number;
  /** Epoch ms; only known after the first refresh. */
  refreshExpiresAt?: number;
  /** Headers the web app sends with every request (x-device-id, x-myinvestor-app). */
  clientHeaders: Record<string, string>;
}

export interface SessionStore {
  load(): Session | null;
  save(session: Session): void;
}

const entry = () => new Entry('myinvestor-cli', 'session');

export const keychain: SessionStore = {
  load() {
    const raw = entry().getPassword();
    return raw ? (JSON.parse(raw) as Session) : null;
  },
  save(session) {
    entry().setPassword(JSON.stringify(session));
  },
};
