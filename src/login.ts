import { chromium, type Page } from 'playwright-core';
import { API, get } from './api.ts';
import { SafeError } from './safety.ts';
import type { Session } from './session.ts';

export const WEB = 'https://newapp.myinvestor.es/';
const TIMEOUT_MS = 10 * 60_000;

/** Opens Chrome for a manual login and returns the captured session. */
export async function login(onStatus: (message: string) => void): Promise<Session> {
  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  try {
    const page = await (await browser.newContext({ viewport: null })).newPage();

    // Only headers are read, never the body, which carries the password and OTP.
    let bearer = '';
    let clientHeaders: Record<string, string> = {};
    page.on('request', (req) => {
      if (new URL(req.url()).origin !== API) return;
      const h = req.headers();
      if (!h.authorization?.startsWith('Bearer ')) return;
      bearer = h.authorization.slice('Bearer '.length);
      clientHeaders = Object.fromEntries(
        ['x-device-id', 'x-myinvestor-app'].flatMap((k) => (h[k] ? [[k, h[k]]] : [])),
      );
    });

    await page.goto(WEB);

    const deadline = Date.now() + TIMEOUT_MS;
    let lastStatus = 0;
    while (Date.now() < deadline) {
      if (page.isClosed() || !browser.isConnected()) {
        throw new SafeError('The browser was closed before login completed');
      }
      const stored = bearer ? await readStorage(page) : null;
      if (stored?.refreshToken && stored.accessToken === bearer) {
        const session: Session = { ...stored, clientHeaders };
        // Login only counts as complete once the token works outside the browser.
        const res = await get(session, 'profile');
        if (res.ok) return session;
        if (res.status !== lastStatus) {
          onStatus(`Token captured, but the profile request returned HTTP ${res.status}. Still waiting…`);
          lastStatus = res.status;
        }
        await new Promise((r) => setTimeout(r, 4000));
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new SafeError('Timed out (10 min) before login completed');
  } finally {
    await browser.close();
  }
}

/** The web app keeps its tokens in localStorage, serialized as JSON. */
async function readStorage(page: Page) {
  try {
    return await page.evaluate(() => {
      const read = (key: string) => JSON.parse(localStorage.getItem(`myinvestor-app:${key}`) ?? 'null');
      return {
        accessToken: String(read('TOKEN') ?? ''),
        refreshToken: String(read('REFRESH_TOKEN') ?? ''),
        expiresAt: Number(read('TOKEN_EXPIRES_AT') ?? 0),
      };
    });
  } catch {
    return null; // the page is navigating
  }
}
