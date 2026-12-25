# Guide for coding agents

Read-only terminal app that shows the P&L of the user's MyInvestor funds. See [README.md](README.md) for what it does.

## Rules

1. **Never add anything that trades.** No buys, sells, transfers or cancellations. `READ_ONLY` in `src/api.ts` is the
   allowlist of paths, all `GET`; the only `POST` is the session refresh.
2. **Tokens must never leak.** Not in output, errors, logs, files, tests or process arguments. They live only in the
   system keychain and in memory.
3. **Show errors through `describeError`.** Only `SafeError` messages reach the user, so they must never include foreign
   error text or response bodies: `JSON.parse` and `fetch` quote the text that failed.
4. **Never read request bodies during login.** They carry the password and the SMS code.
5. **Treat balances as private.** When checking against a real account, print shapes, dates and ratios, not amounts. Never
   commit real data: tests and the demo use invented figures.
6. **Write everything in English**: code, comments, interface, tests and docs.
7. **Think twice before adding a dependency.** It would run in the process that reads the tokens. Versions are exact and
   install scripts are disabled in `.npmrc`; keep it that way.
8. **Ask before recording the demo again.** After any change to what the interface shows or to its keys, `docs/demo.gif`
   and `docs/demo.cast` are outdated: remind the user, and run `scripts/record_demo.py` only if they say yes. Keep
   `scripts/demo.ts` and the steps in the recorder up to date. Never record with a real account.
9. **Use [Conventional Commits](https://www.conventionalcommits.org).** Start with a type (`feat`, `fix`, `docs`, `test`,
   `refactor`, `chore`, `ci`…) and describe the change in the imperative: `feat: add returns by period`.

## Commands

| Command | What it does |
| --- | --- |
| `npm test` | Tests, with no network, account or keychain |
| `npm run typecheck` | Type checking |
| `npm run demo` | The app with invented data; use it to check interface changes |
| `npm start` | The real app; needs a login by the user |

CI runs the type check and the tests on Linux and macOS. Tests must not import `src/session.ts` or need a browser; the
keychain library is checked apart, only on macOS, with `scripts/check-keychain.ts`. `test/app.test.ts` opens every screen in
a simulated terminal: extend it when you add a screen or a key.

## Structure

| File | Contents |
| --- | --- |
| `src/cli.ts` | Entry point: hardens the environment and connects the real session to the app |
| `src/app.ts` | Ink interface. Gets its data through `Actions`, so the demo can replace it |
| `src/chart.ts` | Pure drawing functions: line chart, bars and sparkline |
| `src/history.ts` | Downloads and combines the history of each fund, and works out the P&L of a period |
| `src/sale.ts` | Hypothetical sale: savings tax brackets, net P&L and average per month |
| `src/funds.ts` | Current position of each fund |
| `src/api.ts` | HTTP client and session refresh |
| `src/login.ts` | Login in Chrome and token capture |
| `src/session.ts` | Keychain storage |
| `src/safety.ts` | Safe errors and environment hardening |
| `scripts/demo.ts` | Demo with invented data |
| `scripts/demo-data.ts` | The invented portfolio, shared by the demo and the screen tests |
| `scripts/check-keychain.ts` | Saves, reads and deletes an invented value in the keychain |
| `scripts/record_demo.py` | Records the demo into `docs/`; its header says how to run it |

## Things that are easy to break

- **No build step.** Node strips the types, so there is no JSX (use `createElement`), no enums and no parameter
  properties, and imports need the `.ts` extension.
- **Import order in `cli.ts`.** Playwright reads `DEBUG`, and Ink and React read `DEV` and `NODE_ENV`, when they load.
  `hardenEnvironment` must run first, which is why those imports are deferred.
- **Refresh tokens rotate.** Save the new session before using it, or the user has to log in again.

## MyInvestor API

Private and undocumented; worked out from the public web app and checked against real responses. Base:
`https://api.myinvestor.es`.

| Purpose | Request |
| --- | --- |
| Refresh the session | `POST /login/api/v1/auth/token/refresh` |
| Profile, used to check a login | `GET /cperf-server/api/v3/customers/self` |
| List of securities accounts | `GET /cperf-server/api/v2/securities-accounts/self-basic` |
| Account detail, with current funds | `GET /cperf-server/api/v2/securities-accounts/{id}` |
| History of each fund | `GET /cperf-server/api/v2/securities-accounts/{id}/positions?groupType=SINCE_BEGINNING` |

- Requests carry `Authorization: Bearer`, `x-device-id` and `x-myinvestor-app`.
- The data may come inside `payload.data`; `unwrap` handles both cases.
- The access token lasts about 15 minutes and the refresh token about 30.
- An anti-bot service (Imperva) sits in front of the API. Keep requests few and sequential, and do not try to evade it.
- History is daily for about the last year and weekly before. It can lag the current position by one valuation, so the
  last point is replaced with the current position.
- In history points, `investmentAddedValue` is the amount invested. Do not rely on `returnValue`: it does not always
  match the other fields.
- The first weeks of a series can have impossible valuations. `parseSeries` drops them.
- Stocks and ETFs have `investmentProductType: 'BROKER'` and are left out.
