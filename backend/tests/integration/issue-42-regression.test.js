const mockInsert = jest.fn().mockReturnThis();
const mockReturning = jest.fn().mockResolvedValue([{ id: 1 }]);

jest.mock('../../src/config/database', () => {
  const mock = jest.fn(() => ({
    insert: mockInsert,
    returning: mockReturning,
  }));
  mockInsert.mockReturnValue({ returning: mockReturning });
  return mock;
});

jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const audit = require('../../src/services/audit.service');

describe('issue-42 audit payload hashing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    audit.resetWriteMetrics();
    mockInsert.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: 1 }]);
  });

  test('hashes explicitly supplied falsy payloads', async () => {
    const cases = [false, 0, '', undefined];
    for (const payload of cases) {
      mockInsert.mockClear();
      await audit.log({ actor: 'u1', action: 'wallet.deposit', target: 'u1', payload });
      const entry = mockInsert.mock.calls[0][0];
      expect(entry.payload_hash).toBe(audit.hashPayload(payload === undefined ? null : payload));
    }
  });

  test('distinguishes null payload from omitted payload', async () => {
    await audit.log({ actor: 'u1', action: 'wallet.deposit', target: 'u1', payload: null });
    const nullEntry = mockInsert.mock.calls[0][0];
    expect(nullEntry.payload_hash).toBe(audit.hashPayload(null));

    mockInsert.mockClear();
    await audit.log({ actor: 'u1', action: 'wallet.deposit', target: 'u1' });
    const omittedEntry = mockInsert.mock.calls[0][0];
    expect(Object.prototype.hasOwnProperty.call(omittedEntry, 'payload_hash')).toBe(false);
  });

  test('hashing remains deterministic for objects', () => {
    expect(audit.hashPayload({ b: 1, a: 2 })).toBe(audit.hashPayload({ a: 2, b: 1 }));
  });
});
