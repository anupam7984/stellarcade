const mockInsert = jest.fn().mockReturnThis();
const mockReturning = jest.fn().mockResolvedValue([{ id: 1 }]);

jest.mock('../../src/config/database', () => {
  const mock = jest.fn(() => ({
    insert: mockInsert,
    returning: mockReturning,
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockResolvedValue([]),
  }));
  mockInsert.mockReturnValue({ returning: mockReturning });
  mock.raw = jest.fn().mockResolvedValue({});
  return mock;
});

jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

jest.mock('../../src/config/redis', () => ({
  client: { ping: jest.fn().mockResolvedValue('PONG') },
}));

jest.mock('../../src/config/stellar', () => ({
  server: { root: jest.fn().mockResolvedValue({}) },
  rpc: {
    getHealth: jest.fn().mockResolvedValue({}),
    getLatestLedger: jest.fn().mockResolvedValue({}),
  },
}));

jest.mock('../../src/services/soroban.service', () => ({
  simulate: jest.fn().mockResolvedValue({}),
}));

const audit = require('../../src/services/audit.service');
const healthService = require('../../src/services/health.service');
const logger = require('../../src/utils/logger');

describe('issue-45 audit write durability metrics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    audit.resetWriteMetrics();
    mockInsert.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: 1 }]);
  });

  test('database outage increments failure metric and keeps primary operation semantics', async () => {
    mockInsert.mockReturnValue({
      returning: jest.fn().mockRejectedValue(new Error('DB down')),
    });

    await expect(
      audit.log({ actor: 'user-1', action: 'wallet.deposit', target: 'user-1', outcome: 'success' })
    ).resolves.toBeUndefined();

    const metrics = audit.getWriteMetrics();
    expect(metrics.failuresTotal).toBe(1);
    expect(metrics.lastFailureAt).toEqual(expect.any(String));
    expect(metrics.lastFailureMessage).toBe('audit write failed');
  });

  test('recovery succeeds and metrics retain last failure without blocking writes', async () => {
    mockInsert.mockReturnValueOnce({
      returning: jest.fn().mockRejectedValue(new Error('temporary outage')),
    });
    await audit.log({ actor: 'user-1', action: 'wallet.deposit', target: 'user-1' });

    mockInsert.mockReturnValue({ returning: mockReturning });
    mockReturning.mockResolvedValue([{ id: 2 }]);
    await expect(
      audit.log({ actor: 'user-1', action: 'wallet.deposit', target: 'user-1' })
    ).resolves.toBeUndefined();

    const metrics = audit.getWriteMetrics();
    expect(metrics.failuresTotal).toBe(1);
    expect(mockInsert).toHaveBeenCalledTimes(2);
  });

  test('health payload exposes bounded audit failure metadata', async () => {
    const result = await healthService.deepHealthCheck({ timeoutMs: 50 });
    expect(result.audit.writeFailures).toEqual({
      failuresTotal: 0,
      lastFailureAt: null,
      lastFailureMessage: null,
    });

    mockInsert.mockReturnValueOnce({
      returning: jest
        .fn()
        .mockRejectedValue(
          new Error('db outage: password=private-secret, query bindings=private-value')
        ),
    });
    await audit.log({ actor: 'user-1', action: 'wallet.deposit', target: 'user-1' });
    const resultAfter = await healthService.deepHealthCheck({ timeoutMs: 50 });
    expect(resultAfter.audit.writeFailures.failuresTotal).toBe(1);
    expect(resultAfter.audit.writeFailures.lastFailureMessage).toBe('audit write failed');
    expect(JSON.stringify(resultAfter.audit)).not.toContain('private-secret');
    expect(JSON.stringify(resultAfter.audit)).not.toContain('private-value');
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('private-secret');
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('private-value');
    expect(logger.error.mock.calls.flat().every((arg) => typeof arg === 'string')).toBe(true);
  });
});
