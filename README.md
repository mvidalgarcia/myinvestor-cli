# myinvestor-cli

See how the P&L of your [MyInvestor](https://myinvestor.es) funds evolves over time, from your terminal.

![Demo of the interactive app](docs/demo.gif)

<sub>The funds in the demo are real; every amount is invented.</sub>

- **P&L chart**: in € or %, for all your funds or a single one, from one month to the full history.
- **P&L by period**: a bar for what each month or year added or took away, in € or %.
- **Funds**: position, P&L and trend of each fund, since the beginning or in a given year or month.
- **If you sold today**: what would be left after tax, and its average per month since you started. It only does the
  maths: the app cannot sell.

It is **read-only**: it cannot buy, sell, transfer or cancel anything.

> Unofficial personal project, not affiliated with or endorsed by MyInvestor. It uses the private API of
> their web app, which can change or stop working at any time. Use it at your own risk, only with your own
> account, and check their terms first. Nothing it shows is financial or tax advice.

## Requirements

- macOS. It is the only system it has been used on.
- [Node.js](https://nodejs.org) 24 or later
- Google Chrome, for the login

## Install

From a clone of this repository:

```bash
npm install
npm link
```

`npm link` adds the `mi` and `myinvestor` commands to your terminal. To skip it, use `npm start` instead of `mi`.

To look around without an account, run the demo. It uses invented data and does not connect to anything:

```bash
npm run demo
```

## Usage

```bash
mi
```

The first time, press `l` to log in. A Chrome window opens on the MyInvestor site: enter your credentials and
the SMS code there. The window closes by itself once the session is ready.

| Where | Keys |
| --- | --- |
| Everywhere | `r` reload · `l` log in · `esc` menu · `q` quit |
| Menu | `↑` `↓` move · `enter` open |
| P&L chart | `←` `→` move along the curve · `↑` `↓` change fund · `1`–`6` period · `u` switch € / % |
| P&L by period | `↑` `↓` change fund · `m` switch months / years · `u` switch € / % · `←` `→` older or newer |
| Funds | `←` `→` earlier or later period · `m` switch years / months · `↑` `↓` move · `enter` open the chart of that fund |

A window at least 126 columns wide shows the whole funds table.

## How authentication works

1. **You log in, not the app.** It opens Chrome with a temporary profile, separate from yours, and you type your
   credentials on the real MyInvestor site.
2. **It captures the session.** It reads the headers of the requests the site sends to `api.myinvestor.es`, never
   their body, so it does not see your password or SMS code. It then takes the access and refresh tokens the
   site stored, checks that they work, and closes the browser.
3. **It saves the tokens in the system keychain.** They are never written to a file.
4. **It renews the session when needed.** The access token lasts about 15 minutes. When it runs out, the app
   exchanges the refresh token for new ones as it loads data.

**You will log in often.** The refresh token lasts about 30 minutes, and nothing renews it in the background. After
that, you need the browser and SMS again. The menu shows when the session ends.

## Security

- Requests go only to `https://api.myinvestor.es`: `GET` to a fixed list of paths, plus the `POST` that renews the
  session. Redirects are rejected.
- Unexpected errors are shown without their details, because they could quote a token.
- The app refuses to start if TLS verification is disabled.
- Your balances are not saved to disk, and the app leaves none in the terminal scrollback.
- Dependencies are pinned to exact versions and cannot run scripts when installed.

**Known limitation:** macOS grants access to the keychain entry to the `node` program, not to this app. Any other
Node script you run on the same Mac could read the tokens while they are valid. To delete them:

```bash
security delete-generic-password -s myinvestor-cli -a session
```

This removes them from your Mac but does not close the session on MyInvestor's side.

## Reading the figures

- **P&L** is market value minus the amount invested, as MyInvestor reports them. **P&L %** divides it by the amount
  invested, so it also drops when you add money. It is not the return of the funds.
- **P&L of a year or month** (in Funds and P&L by period) is what the P&L grew during it; adding money does not count as a gain. Its %
  divides it by the average money you had in, counting each contribution only for the days it was there. The amounts of
  all the years add up to the total, but the percentages do not.
- **If you sold today** estimates the Spanish savings tax (19–30 %) on the P&L of all your funds together, and splits it
  among them. It ignores your other savings income and the scales of the Basque Country and Navarre. The average per
  month describes the past; it is not an income.
- **Sales** take the P&L of what you sold out of the figures, so that period can look worse than it was.
- **Detail**: MyInvestor gives daily data for roughly the last year and weekly data before that.
- **Funds you no longer hold** may be missing from the history, because the API may not return them.
- **Transfers between funds** can move P&L from one fund to another in the month they happen.
- **Skipped points**: some early valuations are impossible, such as a unit price multiplying within weeks. They are
  left out, and the chart says how many.

## Development

```bash
npm test
npm run typecheck
```

There is no build step: Node runs the TypeScript files directly. See [AGENTS.md](AGENTS.md) for the structure and
the rules to follow. The recording is also available as an [asciinema](https://asciinema.org) file:
`asciinema play docs/demo.cast`.

## License

[MIT](LICENSE)
