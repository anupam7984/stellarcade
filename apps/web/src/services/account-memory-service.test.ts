import { describe, it, expect, beforeEach } from 'vitest';
import {
  getRecentAccounts,
  recordAccountUsage,
  removeAccount,
  clearRecentAccounts,
} from './account-memory-service';

const VALID_A = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const VALID_B = 'GAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQDZ7H';

function seed(raw: unknown) {
  localStorage.setItem('stc_recent_accounts_v1', JSON.stringify(raw));
}

describe('account-memory-service', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns empty array for malformed storage shapes', () => {
    localStorage.setItem('stc_recent_accounts_v1', '{not-json');
    expect(getRecentAccounts()).toEqual([]);
    seed({ address: VALID_A });
    expect(getRecentAccounts()).toEqual([]);
  });

  it('drops null, primitives, and invalid entries without crashing', () => {
    seed([
      null,
      1,
      'bad',
      { address: 'not-a-key', lastUsedAt: 1 },
      { address: VALID_A, lastUsedAt: 'yesterday' },
      { address: VALID_A, lastUsedAt: Number.NaN },
      { address: VALID_B, lastUsedAt: 10, label: '  Bob  ', providerName: 42 },
    ]);
    expect(getRecentAccounts()).toEqual([
      { address: VALID_B, lastUsedAt: 10, label: 'Bob' },
    ]);
  });

  it('dedupes by address, keeps newest, sorts, and caps to 5', () => {
    seed([
      { address: VALID_A, lastUsedAt: 10, label: 'old' },
      { address: VALID_B, lastUsedAt: 20 },
      { address: VALID_A, lastUsedAt: 30, label: 'new' },
      { address: 'GABAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEJXA', lastUsedAt: 1 },
      { address: 'GABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQHGPC', lastUsedAt: 2 },
      { address: 'GACAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAJJHP', lastUsedAt: 3 },
      { address: 'GACQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKBIFAUCQKG7N', lastUsedAt: 4 },
    ]);
    const result = getRecentAccounts();
    expect(result).toHaveLength(5);
    expect(result[0]).toMatchObject({ address: VALID_A, lastUsedAt: 30, label: 'new' });
    expect(result.find((a) => a.address === VALID_A)).toBeTruthy();
  });

  it('ignores invalid recordAccountUsage input', () => {
    recordAccountUsage({ address: 'bad' } as never);
    expect(getRecentAccounts()).toEqual([]);
  });

  it('removeAccount and clearRecentAccounts handle bad input safely', () => {
    seed([{ address: VALID_A, lastUsedAt: 1 }]);
    removeAccount('');
    expect(getRecentAccounts()).toHaveLength(1);
    clearRecentAccounts();
    expect(getRecentAccounts()).toEqual([]);
  });
});