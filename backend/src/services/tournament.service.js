const TournamentModel = require('../models/Tournament.model');

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const CURSOR_MAX_LENGTH = 512;
const CURSOR_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)?$/;

const invalidQueryError = (message, code) =>
  Object.assign(new Error(message), { statusCode: 400, code });

const isValidCursorTimestamp = (value) => {
  if (!CURSOR_TIMESTAMP_PATTERN.test(value) || !Number.isFinite(Date.parse(value))) {
    return false;
  }
  const datePart = value.slice(0, 10);
  return new Date(`${datePart}T00:00:00.000Z`).toISOString().slice(0, 10) === datePart;
};

const parseLimit = (value) => {
  if (value === undefined) return DEFAULT_PAGE_SIZE;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw invalidQueryError(
      `limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
      'INVALID_TOURNAMENT_LIMIT'
    );
  }

  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit > MAX_PAGE_SIZE) {
    throw invalidQueryError(
      `limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
      'INVALID_TOURNAMENT_LIMIT'
    );
  }
  return limit;
};

const decodeCursor = (value) => {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'string' ||
    value.length > CURSOR_MAX_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw invalidQueryError('cursor is invalid.', 'INVALID_TOURNAMENT_CURSOR');
  }

  let decoded;
  try {
    const buffer = Buffer.from(value, 'base64url');
    if (buffer.toString('base64url') !== value) throw new Error('Non-canonical cursor');
    decoded = JSON.parse(buffer.toString('utf8'));
  } catch (_error) {
    throw invalidQueryError('cursor is invalid.', 'INVALID_TOURNAMENT_CURSOR');
  }

  if (
    !decoded ||
    Array.isArray(decoded) ||
    Object.keys(decoded).length !== 2 ||
    typeof decoded.createdAt !== 'string' ||
    !isValidCursorTimestamp(decoded.createdAt) ||
    !Number.isSafeInteger(decoded.id) ||
    decoded.id < 1
  ) {
    throw invalidQueryError('cursor is invalid.', 'INVALID_TOURNAMENT_CURSOR');
  }

  return { createdAt: decoded.createdAt, id: decoded.id };
};

const encodeCursor = (row) => {
  const createdAt =
    row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt);
  return Buffer.from(JSON.stringify({ createdAt, id: row.id })).toString('base64url');
};

/**
 * Service for managing tournament-related business logic.
 */
const tournamentService = {
  /**
   * Lists one bounded tournament page.
   *
   * @param {{limit?: string, cursor?: string}} query
   * @returns {Promise<{items: Array<{tournamentId: string, gameId: string, status: string, prizePool: string}>, nextCursor: string|null}>}
   */
  listTournaments: async (query = {}) => {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const rows = await TournamentModel.listAll({ limit, cursor });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const items = pageRows.map((row) => ({
      tournamentId: String(row.id),
      gameId: row.gameType,
      status: row.status,
      prizePool: String(row.prizePool),
    }));

    return {
      items,
      nextCursor: hasMore ? encodeCursor(pageRows[pageRows.length - 1]) : null,
    };
  },
};

module.exports = tournamentService;
