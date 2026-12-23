const crypto = require('crypto');
const correlationStore = require('../utils/correlation-store');

const MAX_CORRELATION_ID_LENGTH = 128;

// A single printable token: no whitespace, delimiters, or control characters.
const isValidCorrelationId = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_CORRELATION_ID_LENGTH &&
  !/[^A-Za-z0-9._:-]/.test(value);

/**
 * Middleware for generating and propagating request correlation IDs.
 *
 * - Accepts a single bounded 'X-Correlation-Id' header token.
 * - Generates a new UUID if missing or invalid, including duplicate headers.
 * - Stores only the accepted/generated ID in AsyncLocalStorage and the response.
 */
const correlationIdMiddleware = (req, res, next) => {
  const incoming = req.header('X-Correlation-Id');
  const correlationId = isValidCorrelationId(incoming) ? incoming : crypto.randomUUID();

  // Set the correlation ID in the current async execution context
  correlationStore.run({ correlationId }, () => {
    // Attach to req for convenience if needed by other middleware
    req.correlationId = correlationId;

    // Set for response propagation
    res.setHeader('X-Correlation-Id', correlationId);

    // Continue with the execution chain within the store's context
    next();
  });
};

module.exports = correlationIdMiddleware;
