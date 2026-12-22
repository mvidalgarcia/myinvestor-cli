import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatFunds, parseFunds } from '../src/funds.ts';

const fund = { investmentName: 'World Index', isin: 'IE00TEST', initialInvestment: 1000, marketValue: 1250, profit: 250 };
const account = (...investmentList: object[]) => ({ securitiesAccountInvestments: { GROUP: { investmentList }, EMPTY: null } });

test('reads funds and leaves stocks and ETFs out', () => {
  const funds = parseFunds(account(fund, { ...fund, isin: 'ETF', investmentProductType: 'BROKER' }));
  assert.deepEqual(funds, [{ name: 'World Index', isin: 'IE00TEST', invested: 1000, marketValue: 1250, profit: 250 }]);
});

test('a missing amount fails instead of showing a wrong figure', () => {
  assert.throws(() => parseFunds(account({ ...fund, profit: null })), /profit is not a number/);
});

test('totals add up and the percentage is over the amount invested', () => {
  const [f] = parseFunds(account(fund));
  const total = formatFunds([f!, { ...f!, invested: 3000, marketValue: 2750, profit: -250 }]).split('\n').at(-1)!;
  assert.match(total, /^TOTAL .*4\.000,00.*4\.000,00.*0,00.*0,00/);
  assert.match(formatFunds([f!]), /25,00/);
});
