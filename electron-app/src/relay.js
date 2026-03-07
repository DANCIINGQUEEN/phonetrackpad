// relay.js — WebSocket client connecting to relay server; routes messages to mouse control

const { EventEmitter } = require('events');
const WebSocket = require('ws');
const mouse = require('./mouse');

const RELAY_URL = (process.env.RELAY_URL || 'wss://phonetrackpad.fly.dev').trim();

// Whitelist of allowed message types — drop anything outside this list
const ALLOWED_TYPES = new Set([
  'move', 'click', 'dblclick', 'scroll', 'dragstart', 'dragend', 'ping', 'pong'
]);

// Exponential backoff config
const BACKOFF_INITIAL_MS = 500;
const BACKOFF_MAX_MS = 3000;
const PING_INTERVAL_MS = 3000;

const emitter = new EventEmitter();

let ws = null;
let currentSessionId = null;
let reconnectTimer = null;
let pingTimer = null;
let reconnectAttempt = 0;
let isDisconnecting = false;

/**
 * Calculate exponential backoff delay, capped at BACKOFF_MAX_MS.
 * @param {number} attempt - Current reconnect attempt count
 * @returns {number} Delay in milliseconds
 */
function getBackoffDelay(attempt) {
  const delay = BACKOFF_INITIAL_MS * Math.pow(2, attempt);
  return Math.min(delay, BACKOFF_MAX_MS);
}

/**
 * Clear existing ping interval timer.
 */
function clearPingTimer() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
}

/**
 * Start sending ping messages every PING_INTERVAL_MS to keep connection alive.
 */
function startPingTimer() {
  clearPingTimer();
  pingTimer = setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'ping' }));
      } catch (err) {
        console.error('[relay] ping send error:', err.message);
      }
    }
  }, PING_INTERVAL_MS);
}

/**
 * Route a validated incoming message to the appropriate mouse handler.
 * @param {object} msg - Parsed message object with a 'type' field
 */
async function routeMessage(msg) {
  try {
    switch (msg.type) {
      case 'move':
        await mouse.moveMouse(msg.dx, msg.dy);
        break;
      case 'click':
        await mouse.click(msg.button);
        break;
      case 'dblclick':
        await mouse.doubleClick();
        break;
      case 'scroll':
        await mouse.scroll(msg.dx, msg.dy);
        break;
      case 'dragstart':
        await mouse.dragStart();
        break;
      case 'dragend':
        await mouse.dragEnd();
        break;
      case 'ping':
        // Respond with pong
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'pong' }));
        }
        break;
      case 'pong':
        // Heartbeat response — ignore
        break;
      default:
        // Should not reach here due to whitelist check, but drop silently
        break;
    }
  } catch (err) {
    console.error('[relay] routeMessage error:', err.message);
  }
}

/**
 * Handle relay-level events forwarded from server (phone_joined, phone_left).
 * @param {object} msg - Parsed server-side event message
 */
function handleServerEvent(msg) {
  if (msg.event === 'phone_joined') {
    console.log('[relay] Phone joined the session');
    emitter.emit('phone_joined', { fingerprint: msg.fingerprint || '', deviceId: msg.deviceId || '' });
  } else if (msg.event === 'phone_left') {
    console.log('[relay] Phone left the session');
    emitter.emit('phone_left');
  }
}

/**
 * Establish WebSocket connection to the relay server.
 * @param {string} sessionId - Session ID to join
 */
function connectWS(sessionId) {
  const url = `${RELAY_URL}?sessionId=${sessionId}&clientType=pc`;
  console.log(`[relay] Connecting to ${url}`);

  let localWs;
  try {
    localWs = new WebSocket(url, { headers: { 'Bypass-Tunnel-Reminder': 'true' } });
    ws = localWs;
  } catch (err) {
    console.error('[relay] WebSocket constructor error:', err.message);
    emitter.emit('error', err);
    scheduleReconnect(sessionId);
    return;
  }

  localWs.on('open', () => {
    console.log('[relay] Connected to relay server');
    reconnectAttempt = 0;
    startPingTimer();
    emitter.emit('connected');
  });

  localWs.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());

      // Handle server-side events (not trackpad messages)
      if (msg.event) {
        handleServerEvent(msg);
        return;
      }

      // Validate message type against whitelist
      if (!msg.type || !ALLOWED_TYPES.has(msg.type)) {
        console.log('[relay] Dropping unknown message type:', msg.type);
        return;
      }

      routeMessage(msg);
    } catch (err) {
      console.error('[relay] message parse error:', err.message);
    }
  });

  localWs.on('close', (code, reason) => {
    console.log(`[relay] Disconnected (code=${code}, reason=${reason})`);
    clearPingTimer();
    emitter.emit('disconnected', { code, reason: reason.toString() });

    // Only reconnect if this ws instance is still the active one (not superseded by a new connect())
    if (localWs === ws && !isDisconnecting) {
      scheduleReconnect(sessionId);
    }
  });

  localWs.on('error', (err) => {
    console.error('[relay] WebSocket error:', err.message);
    emitter.emit('error', err);
  });
}

/**
 * Schedule a reconnection attempt with exponential backoff.
 * @param {string} sessionId - Session ID to reconnect with
 */
function scheduleReconnect(sessionId) {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
  }
  const delay = getBackoffDelay(reconnectAttempt);
  reconnectAttempt++;
  console.log(`[relay] Reconnecting in ${delay}ms (attempt ${reconnectAttempt})`);
  reconnectTimer = setTimeout(() => {
    connectWS(sessionId);
  }, delay);
}

/**
 * Connect to the relay server with the given session ID.
 * @param {string} sessionId - Session ID obtained from /session API
 */
function connect(sessionId) {
  isDisconnecting = false;
  currentSessionId = sessionId;
  reconnectAttempt = 0;
  connectWS(sessionId);
}

/**
 * Disconnect from the relay server and cancel any pending reconnect.
 */
function disconnect() {
  isDisconnecting = true;
  clearPingTimer();

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (ws) {
    try {
      ws.close();
    } catch (err) {
      console.error('[relay] disconnect close error:', err.message);
    }
    ws = null;
  }

  console.log('[relay] Disconnected gracefully');
}

/**
 * Register an event listener.
 * Events: 'connected', 'disconnected', 'phone_joined', 'phone_left', 'error'
 * @param {string} event - Event name
 * @param {Function} handler - Event handler function
 */
function on(event, handler) {
  emitter.on(event, handler);
}

/**
 * Send a kick control message to the relay server to disconnect the phone.
 * @param {number} code - Close code to use (4403 for blocked)
 */
function kickPhone(code) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify({ type: 'kick', code }));
    } catch (err) {
      console.error('[relay] kickPhone error:', err.message);
    }
  }
}

module.exports = { connect, disconnect, on, kickPhone };
