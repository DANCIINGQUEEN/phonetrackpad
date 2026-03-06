// Session lifecycle manager — create, store, expire, and manage client rooms in memory

'use strict';

const { v4: uuidv4 } = require('uuid');
const { logger } = require('./logger');

/** In-memory session store. Key: sessionId, Value: session object. */
const sessions = new Map();

/** QR code validity window in milliseconds (30 seconds). */
const QR_VALIDITY_MS = 30_000;

/** Session inactivity timeout in milliseconds (10 minutes). */
const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000;

/** Maximum number of clients per session (1 PC + 1 phone). */
const MAX_CLIENTS_PER_SESSION = 2;

/**
 * Creates a new session with a UUID v4 ID and a creation timestamp.
 * Also schedules the inactivity timer.
 *
 * @returns {{ sessionId: string, expiresAt: string }} The new session ID and QR expiry time.
 */
function createSession() {
  const sessionId = uuidv4();
  const createdAt = Date.now();
  const expiresAt = new Date(createdAt + QR_VALIDITY_MS).toISOString();

  const session = {
    sessionId,
    createdAt,
    clients: new Map(),        // clientType ('pc' | 'phone') → ws instance
    lastActivity: createdAt,
    inactivityTimer: null
  };

  session.inactivityTimer = setTimeout(() => {
    destroySession(sessionId, 'inactivity');
  }, INACTIVITY_TIMEOUT_MS);

  // Allow the Node.js process to exit even if the timer is pending
  if (session.inactivityTimer.unref) {
    session.inactivityTimer.unref();
  }

  sessions.set(sessionId, session);

  logger.info({
    ts: new Date().toISOString(),
    event: 'session_created',
    sessionId,
    clientType: null,
    ip: null,
    detail: `expiresAt=${expiresAt}`
  });

  return { sessionId, expiresAt };
}

/**
 * Retrieves a session by ID, or null if it does not exist.
 *
 * @param {string} sessionId
 * @returns {object|null}
 */
function getSession(sessionId) {
  return sessions.get(sessionId) || null;
}

/**
 * Returns true if the QR code for this session is still valid (within 30 seconds of creation).
 * Returns false if the session does not exist or the QR window has expired.
 *
 * @param {string} sessionId
 * @returns {boolean}
 */
function isQRValid(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return false;
  return Date.now() - session.createdAt <= QR_VALIDITY_MS;
}

/**
 * Adds a client WebSocket to a session room.
 * Rejects with code 4003 if the session is full (>= MAX_CLIENTS_PER_SESSION).
 * Resets the inactivity timer on each successful join.
 *
 * @param {string} sessionId
 * @param {'pc'|'phone'} clientType
 * @param {import('ws').WebSocket} ws
 * @throws {Error} with .code = 4003 if the room is full
 */
function addClient(sessionId, clientType, ws) {
  const session = sessions.get(sessionId);
  if (!session) {
    const err = new Error('Session not found');
    err.code = 4404;
    throw err;
  }

  if (session.clients.size >= MAX_CLIENTS_PER_SESSION) {
    const err = new Error('Session is full — max 2 clients allowed');
    err.code = 4003;
    throw err;
  }

  session.clients.set(clientType, ws);
  _resetInactivityTimer(session);

  logger.info({
    ts: new Date().toISOString(),
    event: 'client_joined',
    sessionId,
    clientType,
    ip: null,
    detail: `clients=${session.clients.size}`
  });
}

/**
 * Removes a client from a session room.
 * Resets the inactivity timer after removal (so session can expire if no one remains).
 *
 * @param {string} sessionId
 * @param {'pc'|'phone'} clientType
 */
function removeClient(sessionId, clientType) {
  const session = sessions.get(sessionId);
  if (!session) return;

  const existed = session.clients.delete(clientType);

  if (existed) {
    logger.info({
      ts: new Date().toISOString(),
      event: 'client_left',
      sessionId,
      clientType,
      ip: null,
      detail: `clients=${session.clients.size}`
    });
  }

  _resetInactivityTimer(session);
}

/**
 * Destroys a session, clears its inactivity timer, and removes it from the store.
 * Safe to call multiple times — no-ops if session no longer exists.
 *
 * @param {string} sessionId
 * @param {string} [reason='explicit'] - Reason for destruction (for logging)
 */
function destroySession(sessionId, reason = 'explicit') {
  const session = sessions.get(sessionId);
  if (!session) return;

  if (session.inactivityTimer) {
    clearTimeout(session.inactivityTimer);
    session.inactivityTimer = null;
  }

  sessions.delete(sessionId);

  logger.info({
    ts: new Date().toISOString(),
    event: 'session_expired',
    sessionId,
    clientType: null,
    ip: null,
    detail: `reason=${reason}`
  });
}

/**
 * Resets the inactivity timer for a session.
 * Internal helper — not exported.
 * @param {object} session
 */
function _resetInactivityTimer(session) {
  if (session.inactivityTimer) {
    clearTimeout(session.inactivityTimer);
  }

  session.lastActivity = Date.now();
  session.inactivityTimer = setTimeout(() => {
    destroySession(session.sessionId, 'inactivity');
  }, INACTIVITY_TIMEOUT_MS);

  if (session.inactivityTimer.unref) {
    session.inactivityTimer.unref();
  }
}

module.exports = {
  createSession,
  getSession,
  addClient,
  removeClient,
  isQRValid,
  destroySession
};
