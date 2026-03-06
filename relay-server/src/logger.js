// Structured JSON audit logger with IP and session ID masking for security compliance

'use strict';

const VALID_EVENTS = new Set([
  'session_created',
  'session_expired',
  'client_joined',
  'client_left',
  'auth_failed',
  'rate_limited',
  'invalid_message',
  'internal_error'
]);

/**
 * Masks a session ID to show only the first 4 characters.
 * Returns 'unknown' for falsy input.
 * @param {string} sessionId
 * @returns {string}
 */
function maskSessionId(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') {
    return 'unkn****';
  }
  if (sessionId.length <= 4) {
    return sessionId + '****';
  }
  return sessionId.slice(0, 4) + '****';
}

/**
 * Masks the last octet of an IPv4 address, or the last segment of an IPv6 address.
 * Returns 'x.x.x.x' for unrecognised formats.
 * @param {string} ip
 * @returns {string}
 */
function maskIp(ip) {
  if (!ip || typeof ip !== 'string') {
    return 'x.x.x.x';
  }

  // Strip IPv6-mapped IPv4 prefix (::ffff:1.2.3.4)
  const strippedIp = ip.replace(/^::ffff:/i, '');

  // IPv4
  const ipv4Parts = strippedIp.split('.');
  if (ipv4Parts.length === 4) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.x`;
  }

  // IPv6
  if (strippedIp.includes(':')) {
    const colonIdx = strippedIp.lastIndexOf(':');
    return strippedIp.slice(0, colonIdx + 1) + 'xxxx';
  }

  return 'x.x.x.x';
}

/**
 * Writes a structured log entry to stdout (or stderr for errors).
 * Validates event name before logging.
 * @param {'info'|'warn'|'error'} level
 * @param {object} entry
 */
function writeLog(level, entry) {
  const {
    ts,
    event,
    sessionId,
    clientType,
    ip,
    detail
  } = entry;

  if (event && !VALID_EVENTS.has(event)) {
    // Emit a warning about invalid event type without leaking original value
    const record = JSON.stringify({
      ts: new Date().toISOString(),
      level: 'warn',
      event: 'internal_error',
      sessionId: maskSessionId(sessionId),
      clientType: clientType || null,
      ip: maskIp(ip),
      detail: 'invalid log event type supplied'
    });
    process.stderr.write(record + '\n');
    return;
  }

  const record = JSON.stringify({
    ts: ts || new Date().toISOString(),
    level,
    event: event || null,
    sessionId: maskSessionId(sessionId),
    clientType: clientType || null,
    ip: maskIp(ip),
    detail: detail !== undefined ? detail : ''
  });

  if (level === 'error') {
    process.stderr.write(record + '\n');
  } else {
    process.stdout.write(record + '\n');
  }
}

const logger = {
  /**
   * Log an informational audit event.
   * @param {object} entry - { ts?, event, sessionId?, clientType?, ip?, detail? }
   */
  info(entry) {
    writeLog('info', entry);
  },

  /**
   * Log a warning audit event.
   * @param {object} entry - { ts?, event, sessionId?, clientType?, ip?, detail? }
   */
  warn(entry) {
    writeLog('warn', entry);
  },

  /**
   * Log an error audit event (writes to stderr).
   * @param {object} entry - { ts?, event, sessionId?, clientType?, ip?, detail? }
   */
  error(entry) {
    writeLog('error', entry);
  }
};

module.exports = { logger, maskSessionId, maskIp };
