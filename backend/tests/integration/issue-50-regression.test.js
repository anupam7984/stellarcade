const express = require('express');
const request = require('supertest');
const middleware = require('../../src/middleware/correlation-id.middleware');
const correlationStore = require('../../src/utils/correlation-store');

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const app = express();
app.use(middleware);
app.get('/:delay', async (req, res) => {
  const before = correlationStore.getStore().correlationId;
  await new Promise((resolve) => setTimeout(resolve, Number(req.params.delay)));
  res.json({
    request: req.correlationId,
    before,
    after: correlationStore.getStore().correlationId,
  });
});

const expectPropagated = (res, expected) => {
  expect(res.status).toBe(200);
  expect(res.headers['x-correlation-id']).toBe(expected);
  expect(res.body).toEqual({ request: expected, before: expected, after: expected });
};

describe('issue #1832 correlation ID validation', () => {
  test.each(['client.id:2026_01-test', 'a'.repeat(128)])(
    'preserves a single valid bounded identifier',
    async (id) => {
      const res = await request(app).get('/0').set('X-Correlation-Id', id);
      expectPropagated(res, id);
    }
  );

  test.each(['a'.repeat(129), '   ', 'invalid id', 'id\tvalue', 'id-one,id-two'])(
    'replaces invalid inbound identifiers with a new UUID',
    async (id) => {
      const res = await request(app).get('/0').set('X-Correlation-Id', id);
      const accepted = res.headers['x-correlation-id'];
      expect(accepted).toMatch(uuid);
      expect(accepted).not.toBe(id);
      expectPropagated(res, accepted);
    }
  );

  test('rejects repeated headers rather than reflecting their joined values', async () => {
    const res = await request(app).get('/0').set('X-Correlation-Id', ['one', 'two']);
    const accepted = res.headers['x-correlation-id'];
    expect(accepted).toMatch(uuid);
    expectPropagated(res, accepted);
  });

  // Node rejects CR/LF before Express sees them, but ensure the middleware also
  // rejects control characters if reached through a non-HTTP adapter.
  test.each(['id\r\nInjected: value', 'id\0value', 'id\x7fvalue', ['one', 'two']])(
    'does not pass control characters or non-string headers to context/response',
    (id) => {
      const req = { header: () => id };
      const res = { setHeader: jest.fn() };
      const next = jest.fn(() => {
        expect(correlationStore.getStore().correlationId).toMatch(uuid);
        expect(req.correlationId).toBe(correlationStore.getStore().correlationId);
      });
      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.setHeader).toHaveBeenCalledWith('X-Correlation-Id', req.correlationId);
      expect(req.correlationId).not.toEqual(id);
    }
  );

  test('isolates concurrent valid and regenerated IDs and allows deliberate reuse across requests', async () => {
    const [first, second, third, repeated] = await Promise.all([
      request(app).get('/30').set('X-Correlation-Id', 'request-one'),
      request(app).get('/0').set('X-Correlation-Id', 'bad id'),
      request(app).get('/15'),
      request(app).get('/5').set('X-Correlation-Id', 'request-one'),
    ]);
    expectPropagated(first, 'request-one');
    expectPropagated(repeated, 'request-one');
    const generated = second.headers['x-correlation-id'];
    const missing = third.headers['x-correlation-id'];
    expect(generated).toMatch(uuid);
    expect(missing).toMatch(uuid);
    expect(generated).not.toBe(missing);
    expectPropagated(second, generated);
    expectPropagated(third, missing);
  });
});
