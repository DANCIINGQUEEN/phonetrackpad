// Entry point — Express HTTP server + WebSocket upgrade handler for PhoneTrackpad relay

'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');
const { rateLimit } = require('express-rate-limit');

const { logger } = require('./logger');
const { createSession, getSession, addClient, removeClient, isQRValid, destroySession } = require('./session');
const { relayMessage } = require('./relay');
const { validateMessage } = require('./validate');

// ---------------------------------------------------------------------------
// Configuration — all from environment, no hardcoded secrets
// ---------------------------------------------------------------------------

const PORT = parseInt(process.env.PORT || '8080', 10);
const NODE_ENV = process.env.NODE_ENV || 'development';

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

if (ALLOWED_ORIGINS.length === 0 && NODE_ENV === 'production') {
  logger.error({
    ts: new Date().toISOString(),
    event: 'internal_error',
    sessionId: null,
    clientType: null,
    ip: null,
    detail: 'ALLOWED_ORIGINS env var is empty — CORS will reject all cross-origin requests'
  });
}

// ---------------------------------------------------------------------------
// Express app setup
// ---------------------------------------------------------------------------

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4kb' }));

// ---------------------------------------------------------------------------
// Security headers middleware
// ---------------------------------------------------------------------------

app.use((req, res, next) => {
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Permissions-Policy',
    'geolocation=(), camera=(), microphone=(), payment=()'
  );
  next();
});

// ---------------------------------------------------------------------------
// CORS middleware — whitelist only, no wildcard
// ---------------------------------------------------------------------------

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});

// ---------------------------------------------------------------------------
// Static file serving for pwa-client/
// ---------------------------------------------------------------------------

// Docker build: pwa-client is copied to ./public; local dev: fall back to ../../pwa-client
const _publicDir = path.resolve(__dirname, '..', 'public');
const PWA_DIR = fs.existsSync(_publicDir)
  ? _publicDir
  : path.resolve(__dirname, '..', '..', 'pwa-client');

app.use(express.static(PWA_DIR, { index: 'index.html' }));

// Apply CSP header specifically for HTML responses served from pwa-client
app.use((req, res, next) => {
  const send = res.send.bind(res);
  res.send = function (body) {
    const contentType = res.getHeader('Content-Type') || '';
    if (typeof contentType === 'string' && contentType.includes('text/html')) {
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self' https://cdn.tailwindcss.com",
          "style-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com",
          "connect-src 'self' ws: wss:",
          "img-src 'self' data:",
          "font-src 'self'",
          "frame-ancestors 'none'"
        ].join('; ')
      );
    }
    return send(body);
  };
  next();
});

// ---------------------------------------------------------------------------
// Rate limiting — Session create endpoint: 10 req/min per IP
// ---------------------------------------------------------------------------

const sessionCreateLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip,
  handler: (req, res) => {
    logger.warn({
      ts: new Date().toISOString(),
      event: 'rate_limited',
      sessionId: null,
      clientType: null,
      ip: req.ip,
      detail: 'POST /session rate limit exceeded'
    });
    res.status(429).json({ error: 'Too many requests — try again in a minute' });
  }
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/** Health check endpoint. */
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

/** Create a new session and return sessionId + QR expiry. */
app.post('/session', sessionCreateLimiter, async (req, res) => {
  try {
    const { sessionId, expiresAt } = createSession();
    logger.info({
      ts: new Date().toISOString(),
      event: 'session_created',
      sessionId,
      clientType: null,
      ip: req.ip,
      detail: `expiresAt=${expiresAt}`
    });
    res.status(201).json({ sessionId, expiresAt });
  } catch (err) {
    logger.error({
      ts: new Date().toISOString(),
      event: 'internal_error',
      sessionId: null,
      clientType: null,
      ip: req.ip,
      detail: 'session creation failed'
    });
    // Never expose stack traces to the client
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------

const server = http.createServer(app);

// ---------------------------------------------------------------------------
// WebSocket server — per-IP connection tracking and rate limiting
// ---------------------------------------------------------------------------

const wss = new WebSocketServer({ noServer: true });

/**
 * Map of IP → count of currently open WebSocket connections.
 * @type {Map<string, number>}
 */
const wsConnectionsPerIp = new Map();

/** Maximum simultaneous WebSocket connections per IP address. */
const MAX_WS_CONNECTIONS_PER_IP = 5;

/** WebSocket messages per second allowed per client before dropping. */
const WS_RATE_LIMIT = 120;

/**
 * Increments the open connection counter for an IP.
 * @param {string} ip
 */
function incrementIpConnections(ip) {
  wsConnectionsPerIp.set(ip, (wsConnectionsPerIp.get(ip) || 0) + 1);
}

/**
 * Decrements the open connection counter for an IP, removing the entry at zero.
 * @param {string} ip
 */
function decrementIpConnections(ip) {
  const count = wsConnectionsPerIp.get(ip) || 0;
  if (count <= 1) {
    wsConnectionsPerIp.delete(ip);
  } else {
    wsConnectionsPerIp.set(ip, count - 1);
  }
}

// ---------------------------------------------------------------------------
// HTTP upgrade → WebSocket handshake
// ---------------------------------------------------------------------------

/**
 * Extracts the real client IP from a request, respecting x-forwarded-for behind a trusted proxy.
 * @param {http.IncomingMessage} req
 * @returns {string}
 */
function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

server.on('upgrade', async (req, socket, head) => {
  const clientIp = getClientIp(req);

  // Check CORS origin on WebSocket upgrade
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.length > 0 && !ALLOWED_ORIGINS.includes(origin)) {
    logger.warn({
      ts: new Date().toISOString(),
      event: 'auth_failed',
      sessionId: null,
      clientType: null,
      ip: clientIp,
      detail: 'WebSocket upgrade rejected — disallowed origin'
    });
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }

  // Check per-IP connection limit
  const currentConnections = wsConnectionsPerIp.get(clientIp) || 0;
  if (currentConnections >= MAX_WS_CONNECTIONS_PER_IP) {
    logger.warn({
      ts: new Date().toISOString(),
      event: 'rate_limited',
      sessionId: null,
      clientType: null,
      ip: clientIp,
      detail: `WebSocket connection limit reached (${MAX_WS_CONNECTIONS_PER_IP})`
    });
    socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    socket.destroy();
    return;
  }

  // Parse query parameters: ?sessionId=...&clientType=...
  const url = new URL(req.url, `http://${req.headers.host}`);
  const sessionId = url.searchParams.get('sessionId');
  const clientType = url.searchParams.get('clientType');

  if (!sessionId || (clientType !== 'pc' && clientType !== 'phone')) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }

  // Validate session existence
  const session = getSession(sessionId);
  if (!session) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }

  // Extract fingerprint + deviceId from phone query params (opaque passthrough strings)
  let fingerprint = '';
  let deviceId = '';
  if (clientType === 'phone') {
    fingerprint = url.searchParams.get('fingerprint') || '';
    deviceId = url.searchParams.get('deviceId') || '';
  }

  // Complete WebSocket upgrade — validation of QR / capacity happens inside wss connection handler
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, { sessionId, clientType, clientIp, fingerprint, deviceId });
  });
});

// ---------------------------------------------------------------------------
// WebSocket connection handler
// ---------------------------------------------------------------------------

wss.on('connection', (ws, req, { sessionId, clientType, clientIp, fingerprint, deviceId }) => {
  // Check QR expiry — only phone must connect within 30s of session creation
  // PC is allowed to reconnect to an existing session even after QR expires
  if (clientType === 'phone' && !isQRValid(sessionId)) {
    logger.warn({
      ts: new Date().toISOString(),
      event: 'auth_failed',
      sessionId,
      clientType,
      ip: clientIp,
      detail: 'QR code expired'
    });
    ws.close(4401, 'QR expired');
    return;
  }

  // Attempt to add client to the session room
  try {
    addClient(sessionId, clientType, ws);
  } catch (err) {
    if (err.code === 4003) {
      logger.warn({
        ts: new Date().toISOString(),
        event: 'auth_failed',
        sessionId,
        clientType,
        ip: clientIp,
        detail: 'session full — rejected 3rd client'
      });
      ws.close(4003, 'Room full');
    } else {
      logger.error({
        ts: new Date().toISOString(),
        event: 'internal_error',
        sessionId,
        clientType,
        ip: clientIp,
        detail: 'addClient threw unexpected error'
      });
      ws.close(1011, 'Internal error');
    }
    return;
  }

  // Track connection count per IP
  incrementIpConnections(clientIp);

  // Notify PC when phone connects — send phone_joined system event
  if (clientType === 'phone') {
    const session = getSession(sessionId);
    const pcWs = session && session.clients.get('pc');
    if (pcWs && pcWs.readyState === WebSocket.OPEN) {
      pcWs.send(JSON.stringify({
        event: 'phone_joined',
        fingerprint,
        deviceId
      }));
    }
  }

  // ---------------------------------------------------------------------------
  // Per-client message rate limiter state
  // ---------------------------------------------------------------------------
  let msgCount = 0;
  const rateLimitWindow = setInterval(() => {
    msgCount = 0;
  }, 1000);

  if (rateLimitWindow.unref) rateLimitWindow.unref();

  // ---------------------------------------------------------------------------
  // Message handler
  // ---------------------------------------------------------------------------
  ws.on('message', (rawMessage) => {
    // Rate limiting: drop excess messages
    msgCount++;
    if (msgCount > WS_RATE_LIMIT) {
      logger.warn({
        ts: new Date().toISOString(),
        event: 'rate_limited',
        sessionId,
        clientType,
        ip: clientIp,
        detail: `msg/sec exceeded (${msgCount})`
      });
      return; // silently drop
    }

    // Handle messages from PC (control channel)
    if (clientType === 'pc') {
      let parsed;
      try {
        parsed = JSON.parse(rawMessage);
      } catch (_) {
        return; // ignore non-JSON
      }

      // Respond to heartbeat pings from PC
      if (parsed.type === 'ping') {
        try { ws.send(JSON.stringify({ type: 'pong' })); } catch (_) {}
        return;
      }
      if (parsed.type === 'pong') return;

      if (parsed.type === 'kick') {
        const code = parsed.code === 4403 ? 4403 : 4000;
        const currentSession = getSession(sessionId);
        const phoneWs = currentSession && currentSession.clients.get('phone');
        if (phoneWs && phoneWs.readyState === WebSocket.OPEN) {
          phoneWs.close(code, 'Blocked');
          logger.info({
            ts: new Date().toISOString(),
            event: 'auth_failed',
            sessionId,
            clientType: 'phone',
            ip: clientIp,
            detail: `kicked by PC with code ${code}`
          });
        }
      }
      return; // no other PC messages are processed
    }

    // Parse and validate message
    let parsed;
    try {
      parsed = JSON.parse(rawMessage);
    } catch (parseErr) {
      logger.warn({
        ts: new Date().toISOString(),
        event: 'invalid_message',
        sessionId,
        clientType,
        ip: clientIp,
        detail: 'JSON parse failed'
      });
      return;
    }

    try {
      validateMessage(parsed);
    } catch (validationErr) {
      logger.warn({
        ts: new Date().toISOString(),
        event: 'invalid_message',
        sessionId,
        clientType,
        ip: clientIp,
        detail: 'schema validation failed'
      });
      return;
    }

    // Respond to heartbeat pings from phone at server level (don't forward to PC)
    if (parsed.type === 'ping') {
      try { ws.send(JSON.stringify({ type: 'pong' })); } catch (_) {}
      return;
    }
    if (parsed.type === 'pong') return;

    // Relay the raw message bytes to the PC — do not re-encode
    const currentSession = getSession(sessionId);
    if (currentSession) {
      relayMessage(currentSession, rawMessage);
    }
  });

  // ---------------------------------------------------------------------------
  // Disconnect handler
  // ---------------------------------------------------------------------------
  ws.on('close', () => {
    clearInterval(rateLimitWindow);
    decrementIpConnections(clientIp);

    const currentSession = getSession(sessionId);

    if (clientType === 'pc') {
      // PC disconnected — destroy the session and notify the phone
      const phoneClient = currentSession ? currentSession.clients.get('phone') : null;

      destroySession(sessionId, 'pc_disconnect');

      if (phoneClient && phoneClient.readyState === WebSocket.OPEN) {
        phoneClient.close(1001, 'PC disconnected');
      }
    } else {
      // Phone disconnected — notify PC, then remove from room, session stays alive
      if (clientType === 'phone') {
        const pcWs = currentSession && currentSession.clients.get('pc');
        if (pcWs && pcWs.readyState === WebSocket.OPEN) {
          pcWs.send(JSON.stringify({ event: 'phone_left' }));
        }
      }
      removeClient(sessionId, clientType);
    }
  });

  // ---------------------------------------------------------------------------
  // Error handler — log but do not crash
  // ---------------------------------------------------------------------------
  ws.on('error', (err) => {
    logger.error({
      ts: new Date().toISOString(),
      event: 'internal_error',
      sessionId,
      clientType,
      ip: clientIp,
      detail: 'WebSocket error on client socket'
    });
  });
});

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------

server.listen(PORT, '0.0.0.0', () => {
  logger.info({
    ts: new Date().toISOString(),
    event: 'internal_error', // reuse as startup notice — no dedicated event
    sessionId: null,
    clientType: null,
    ip: null,
    detail: `relay-server listening on port ${PORT} (${NODE_ENV})`
  });
});

// Graceful shutdown
process.on('SIGTERM', () => {
  server.close(() => {
    process.exit(0);
  });
});

module.exports = { app, server, wss };
