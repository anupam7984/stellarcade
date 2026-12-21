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

describe('issue-43 audit metadata bounds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    audit.resetWriteMetrics();
    mockInsert.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: 1 }]);
  });

  test('cyclic metadata is summarized through a nonblocking path and does not leak raw values', async () => {
    const meta = { token: 'secret-token' };
    meta.self = meta;

    await expect(
      audit.log({ actor: 'u1', action: 'wallet.deposit', target: 'u1', metadata: meta })
    ).resolves.toBeUndefined();

    const stored = JSON.parse(mockInsert.mock.calls[0][0].metadata);
    expect(stored).toEqual({ __audit_metadata_error: 'unsafe_metadata', reason: 'cyclic' });
    expect(JSON.stringify(stored)).not.toContain('secret-token');
  });

  test('deeply nested metadata is bounded', async () => {
    let deep = { value: 'leaf' };
    for (let i = 0; i < 40; i += 1) {
      deep = { nested: deep };
    }

    await audit.log({ actor: 'u1', action: 'wallet.deposit', target: 'u1', metadata: deep });
    const stored = JSON.parse(mockInsert.mock.calls[0][0].metadata);
    expect(stored.__audit_metadata_error).toBe('unsafe_metadata');
    expect(stored.reason).toBe('max_depth');
  });

  test('oversized metadata is summarized without throwing', async () => {
    const oversized = { blob: 'x'.repeat(9000), note: 'ok' };
    await expect(
      audit.log({ actor: 'u1', action: 'wallet.deposit', target: 'u1', metadata: oversized })
    ).resolves.toBeUndefined();
    const stored = JSON.parse(mockInsert.mock.calls[0][0].metadata);
    expect(stored).toEqual({ __audit_metadata_error: 'metadata_too_large', maxBytes: 8192 });
  });

  test('ordinary redacted objects still persist', async () => {
    await audit.log({
      actor: 'u1',
      action: 'wallet.deposit',
      target: 'u1',
      metadata: { authorization: 'Bearer abc', amount: 10, nested: { private_key: 'k' } },
    });
    const stored = JSON.parse(mockInsert.mock.calls[0][0].metadata);
    expect(stored).toEqual({
      authorization: '[REDACTED]',
      amount: 10,
      nested: { private_key: '[REDACTED]' },
    });
  });
});