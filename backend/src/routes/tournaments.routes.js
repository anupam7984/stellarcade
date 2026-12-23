const express = require('express');
const { getTournaments } = require('../controllers/tournaments.controller');
const { rateLimit } = require('../middleware/rate-limit.middleware');

const router = express.Router();

const routeDocs = [
  {
    method: 'get',
    path: '/',
    operationId: 'getTournaments',
    summary: 'List tournaments',
    tags: ['Tournaments'],
    parameters: [
      {
        in: 'query',
        name: 'limit',
        required: false,
        description: 'Page size (default 20, minimum 1, maximum 100).',
        schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
      {
        in: 'query',
        name: 'cursor',
        required: false,
        description: 'Opaque cursor from X-Next-Cursor. Omit to start from the newest tournament.',
        schema: { type: 'string' },
      },
    ],
    responses: {
      200: {
        description: 'Tournaments returned successfully',
        headers: {
          'X-Next-Cursor': {
            description: 'Cursor for the next page; absent when no further page exists.',
            schema: { type: 'string' },
          },
        },
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: {
                type: 'object',
                required: ['tournamentId', 'gameId', 'status', 'prizePool'],
                properties: {
                  tournamentId: { type: 'string' },
                  gameId: { type: 'string' },
                  status: { type: 'string', enum: ['upcoming', 'active', 'finished'] },
                  prizePool: { type: 'string' },
                },
              },
            },
          },
        },
      },
      400: {
        description: 'Invalid page limit or cursor',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorEnvelope' },
          },
        },
      },
      500: {
        description: 'Unexpected server error',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ErrorEnvelope' },
          },
        },
      },
    },
  },
];

router.get('/', rateLimit('games'), getTournaments);

module.exports = router;
module.exports.routeDocs = routeDocs;
