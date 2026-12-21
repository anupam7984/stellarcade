/**
 * Non-blocking audit logging service.
 *
 * All methods catch errors internally and log them rather than
 * propagating - audit failures must never break the main operation.
 */
const crypto = require('crypto');
const AuditLog = require('../models/AuditLog.model');
const logger = require('../utils/logger');

const REDACTED = '[REDACTED]';
const MAX_METADATA_DEPTH = 20;
const MAX_METADATA_BYTES = 8 * 1024;
const MAX_FAILURES_TOTAL = 1_000_000_000;
const MAX_FAILURE_MESSAGE_LENGTH = 200;

const auditWriteMetrics = {
  failuresTotal: 0,
  lastFailureAt: null,
  lastFailureMessage: null,
};

/**
 * Sensitive metadata keys are matched after normalization: lowercase and with
 * every non-alphanumeric character removed. That makes `Authorization`,
 * `authorization`, `private_key`, `private-key` and `privateKey` all resolve
 * to the same policy entry, so a casing or separator variant cannot bypass
 * redaction. The original key is preserved in the stored metadata; only its
 * value is replaced.
 */
const SENSITIVE_KEY_NAMES = new Set([
  'password',
  'secret',
  'signature',
  'authorization',
  'token',
  'accesstoken',
  'refreshtoken',
  'privatekey',
  'seed',
  'mnemonic',
  'pin',
]);

const normalizeSensitiveKey = (key) => key.replace(/[^a-z0-9]/gi, '').toLowerCase();

const isSensitiveKey = (key) => SENSITIVE_KEY_NAMES.has(normalizeSensitiveKey(key));

const normalizeValue = (value) => {
  if (Array.isArray(value)) {
    return value.map(normalizeValue);
  }

  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = normalizeValue(value[key]);
        return acc;
      }, {});
  }

  return value;
};

const isPlainObject = (value) =>
  value !== null &&
  typeof value === 'object' &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

const utf8Bytes = (value) => Buffer.byteLength(value, 'utf8');

const summarizeFailureMessage = (error) => {
  const message = error && typeof error.message === 'string' ? error.message : 'audit write failed';
  return message.replace(/[\r\n\t]+/g, ' ').slice(0, MAX_FAILURE_MESSAGE_LENGTH);
};

const recordWriteFailure = (error) => {
  auditWriteMetrics.failuresTotal = Math.min(auditWriteMetrics.failuresTotal + 1, MAX_FAILURES_TOTAL);
  auditWriteMetrics.lastFailureAt = new Date().toISOString();
  auditWriteMetrics.lastFailureMessage = summarizeFailureMessage(error);
};

const inspectMetadataShape = (value, depth = 0, seen = new WeakSet()) => {
  if (value === null || typeof value !== 'object') {
    return { ok: true };
  }
  if (seen.has(value)) {
    return { ok: false, reason: 'cyclic' };
  }
  if (depth >= MAX_METADATA_DEPTH) {
    return { ok: false, reason: 'max_depth' };
  }
  seen.add(value);
  const entries = Array.isArray(value) ? value : Object.values(value);
  for (const entry of entries) {
    const result = inspectMetadataShape(entry, depth + 1, seen);
    if (!result.ok) {
      return result;
    }
  }
  seen.delete(value);
  return { ok: true };
};

const redactSensitive = (value, depth = 0, seen = new WeakSet()) => {
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return '[UNSERIALIZABLE:CYCLE]';
    }
    if (depth >= MAX_METADATA_DEPTH) {
      return '[TRUNCATED:MAX_DEPTH]';
    }
    seen.add(value);
    const out = value.map((item) => redactSensitive(item, depth + 1, seen));
    seen.delete(value);
    return out;
  }

  if (value && typeof value === 'object') {
    if (seen.has(value)) {
      return '[UNSERIALIZABLE:CYCLE]';
    }
    if (depth >= MAX_METADATA_DEPTH) {
      return '[TRUNCATED:MAX_DEPTH]';
    }
    seen.add(value);
    const out = Object.keys(value).reduce((acc, key) => {
      if (isSensitiveKey(key)) {
        acc[key] = REDACTED;
      } else {
        acc[key] = redactSensitive(value[key], depth + 1, seen);
      }
      return acc;
    }, {});
    seen.delete(value);
    return out;
  }

  return value;
};

const serializeMetadata = (metadata) => {
  let shape;
  try {
    shape = inspectMetadataShape(metadata);
  } catch (_error) {
    return JSON.stringify({
      __audit_metadata_error: 'unsafe_metadata',
      reason: 'inspection_failed',
    });
  }
  if (!shape.ok) {
    return JSON.stringify({
      __audit_metadata_error: 'unsafe_metadata',
      reason: shape.reason,
    });
  }

  let redacted;
  try {
    redacted = redactSensitive(metadata);
  } catch (_error) {
    return JSON.stringify({
      __audit_metadata_error: 'unsafe_metadata',
      reason: 'redaction_failed',
    });
  }

  let serialized;
  try {
    serialized = JSON.stringify(redacted);
  } catch (_error) {
    return JSON.stringify({
      __audit_metadata_error: 'unsafe_metadata',
      reason: 'not_serializable',
    });
  }

  if (typeof serialized !== 'string') {
    serialized = JSON.stringify({ __audit_metadata_error: 'unsafe_metadata', reason: 'not_serializable' });
  }

  if (utf8Bytes(serialized) > MAX_METADATA_BYTES) {
    return JSON.stringify({
      __audit_metadata_error: 'metadata_too_large',
      maxBytes: MAX_METADATA_BYTES,
    });
  }

  return serialized;
};

const serializeForHash = (value) => JSON.stringify(normalizeValue(value));

/**
 * Hash sensitive payload data before storing.
 * @param {*} payload
 * @returns {string} SHA-256 hex digest
 */
const hashPayload = (payload) => {
  const str = typeof payload === 'string' ? payload : serializeForHash(payload);
  return crypto.createHash('sha256').update(str).digest('hex');
};

const hasPayload = (params) => Object.prototype.hasOwnProperty.call(params, 'payload');

/**
 * Record an audit log entry. Non-blocking - errors are caught and logged.
 *
 * @param {object} params
 * @param {string} params.actor - Who performed the action
 * @param {string} params.action - Action identifier (e.g. 'wallet.deposit')
 * @param {string} params.target - Target resource identifier
 * @param {*} [params.payload] - Sensitive data to hash (not stored raw)
 * @param {string} [params.outcome='success'] - 'success' or 'failure'
 * @param {object} [params.metadata] - Additional non-sensitive context
 */
const log = async (params) => {
  const { actor, action, target, payload, outcome = 'success', metadata } = params || {};
  try {
    const entry = {
      actor: String(actor),
      action,
      target: String(target),
      outcome,
    };

    if (hasPayload(params || {})) {
      entry.payload_hash = hashPayload(payload === undefined ? null : payload);
    }

    if (metadata !== undefined) {
      entry.metadata = serializeMetadata(metadata);
    }

    await AuditLog.create(entry);
  } catch (error) {
    recordWriteFailure(error);
    logger.error(`[AuditService] Failed to write audit log: ${summarizeFailureMessage(error)}`);
  }
};

const getWriteMetrics = () => ({ ...auditWriteMetrics });

const resetWriteMetrics = () => {
  auditWriteMetrics.failuresTotal = 0;
  auditWriteMetrics.lastFailureAt = null;
  auditWriteMetrics.lastFailureMessage = null;
};

const list = async ({ actor, action, limit = 50, allowGlobal = false } = {}) => {
  try {
    return await AuditLog.findAll({ actor, action, limit, allowGlobal });
  } catch (error) {
    logger.error(`[AuditService] Failed to read audit log: ${error.message}`);
    throw error;
  }
};

module.exports = {
  log,
  list,
  hashPayload,
  normalizeValue,
  redactSensitive,
  getWriteMetrics,
  resetWriteMetrics,
};