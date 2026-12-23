const request = require('supertest');
const express = require('express');

jest.mock('../../src/config/redis', () => ({
  client: {
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue('OK'),
    ttl: jest.fn().mockResolvedValue(60),
  },
  connectPromise: Promise.resolve(),
  disconnectRedis: jest.fn().mockResolvedValue(),
}));

const db = require('../../src/config/database');
const router = require('../../src/routes/tournaments.routes');

const app = express();
app.use('/tournaments', router);
app.use((err, req, res, _next) => {
  res.status(err.statusCode || 500).json({
    error: { message: err.message, code: err.code },
  });
});

const parseIds = (response) => response.body.map((item) => Number(item.tournamentId));

describe('GET /tournaments pagination regression (#46)', () => {
  beforeAll(async () => {
    await db.schema.dropTableIfExists('tournaments');
    await db.schema.createTable('tournaments', (table) => {
      table.increments('id').primary();
      table.string('game_type').notNullable();
      table.string('status').notNullable();
      table.string('prize_pool').notNullable();
      table.timestamp('created_at').notNullable();
    });
  });

  beforeEach(async () => {
    await db('tournaments').del();
  });

  afterAll(async () => {
    await db.schema.dropTableIfExists('tournaments');
  });

  test('walks a large equal-timestamp catalog in stable bounded pages and keeps prize strings exact', async () => {
    const createdAt = '2024-01-01T00:00:00.000Z';
    const rows = Array.from({ length: 205 }, () => ({
      game_type: 'coin-flip',
      status: 'upcoming',
      prize_pool: '1234567890123456789.1234567',
      created_at: createdAt,
    }));
    for (let offset = 0; offset < rows.length; offset += 100) {
      await db('tournaments').insert(rows.slice(offset, offset + 100));
    }

    const ids = [];
    const prizePools = [];
    let cursor;
    const pageSizes = [];
    do {
      const response = await request(app)
        .get('/tournaments')
        .query({ limit: 37, ...(cursor ? { cursor } : {}) });

      expect(response.status).toBe(200);
      pageSizes.push(response.body.length);
      ids.push(...parseIds(response));
      prizePools.push(...response.body.map((item) => item.prizePool));
      cursor = response.headers['x-next-cursor'];
    } while (cursor);

    expect(pageSizes).toEqual([37, 37, 37, 37, 37, 20]);
    expect(ids).toEqual(Array.from({ length: 205 }, (_, index) => 205 - index));
    expect(prizePools).toEqual(Array(205).fill('1234567890123456789.1234567'));
  });

  test('uses the default page size and accepts both page-size boundaries', async () => {
    await db('tournaments').insert(
      Array.from({ length: 101 }, () => ({
        game_type: 'dice-roll',
        status: 'active',
        prize_pool: '1.0000000',
        created_at: '2024-01-01T00:00:00.000Z',
      }))
    );

    const defaultPage = await request(app).get('/tournaments');
    const minimumPage = await request(app).get('/tournaments?limit=1');
    const maximumPage = await request(app).get('/tournaments?limit=100');

    expect(defaultPage.body).toHaveLength(20);
    expect(defaultPage.headers['x-next-cursor']).toBeTruthy();
    expect(minimumPage.body).toHaveLength(1);
    expect(minimumPage.headers['x-next-cursor']).toBeTruthy();
    expect(maximumPage.body).toHaveLength(100);
    expect(maximumPage.headers['x-next-cursor']).toBeTruthy();
  });

  test.each(['0', '-1', '101', '1.5', '01', 'not-a-number'])(
    'rejects invalid limit %s',
    async (limit) => {
      const response = await request(app).get('/tournaments').query({ limit });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_TOURNAMENT_LIMIT');
    }
  );

  test('rejects malformed cursors and returns an empty final page without a next cursor', async () => {
    await db('tournaments').insert({
      game_type: 'coin-flip',
      status: 'finished',
      prize_pool: '1.0000000',
      created_at: '2024-01-01T00:00:00.000Z',
    });

    const invalid = await request(app).get('/tournaments?cursor=not-a-cursor');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('INVALID_TOURNAMENT_CURSOR');

    const beyondCatalog = Buffer.from(
      JSON.stringify({ createdAt: '2024-01-01T00:00:00.000Z', id: 1 })
    ).toString('base64url');
    const finalPage = await request(app)
      .get('/tournaments')
      .query({ limit: 1, cursor: beyondCatalog });

    expect(finalPage.status).toBe(200);
    expect(finalPage.body).toEqual([]);
    expect(finalPage.headers['x-next-cursor']).toBeUndefined();
  });
});
