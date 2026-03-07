'use strict';

/**
 * E2E test: Full relay flow — phone → relay server → PC
 *
 * Spins up the real relay server in-process on a random OS-assigned port
 * (port 0), then connects real WebSocket clients to simulate phone/PC
 * communication.  No nut-js / mouse control is involved.
 *
 * Environment vars are set before any require() so that index.js picks
 * them up at module load time.
 */

process.env.SESSION_SECRET = 'test-secret-min-32-chars-for-testing-purposes';
process.env.ALLOWED_ORIGINS = 'http://localhost';
process.env.NODE_ENV = 'test';

// ── Imports ──────────────────────────────────────────────────────────────────

const { WebSocket } = require('ws');
const sessionModule = require('../../session');
const { server } = require('../../index');

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Resolves with the TCP port the server is actually listening on.
 * Handles both "already listening" and "not yet listening" cases.
 */
function getPort() {
  return new Promise((resolve) => {
    if (server.listening) {
      resolve(server.address().port);
    } else {
      server.once('listening', () => resolve(server.address().port));
    }
  });
}

/**
 * Opens a WebSocket client to the relay server.
 * Resolves once the connection is fully open.
 *
 * @param {number} port
 * @param {string} sessionId
 * @param {'pc'|'phone'} clientType
 * @returns {Promise<WebSocket>}
 */
function connectClient(port, sessionId, clientType) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/?sessionId=${sessionId}&clientType=${clientType}`,
      { headers: { origin: 'http://localhost' } }
    );
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
    ws.once('unexpected-response', (_req, res) => {
      reject(new Error(`Unexpected HTTP ${res.statusCode}`));
    });
  });
}

/**
 * Resolves with the next string message received on ws within `timeout` ms.
 * Rejects with a descriptive error on timeout.
 *
 * @param {WebSocket} ws
 * @param {number} [timeout=2000]
 * @returns {Promise<string>}
 */
function waitForMessage(ws, timeout = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('waitForMessage timed out')),
      timeout
    );
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(data.toString());
    });
  });
}

/**
 * Resolves with { code, reason } when ws emits a 'close' event, or
 * immediately if it is already closed.
 *
 * @param {WebSocket} ws
 * @param {number} [timeout=3000]
 * @returns {Promise<{code: number, reason: string}>}
 */
function waitForClose(ws, timeout = 3000) {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve({ code: undefined, reason: '' });
      return;
    }
    const timer = setTimeout(
      () => reject(new Error('waitForClose timed out')),
      timeout
    );
    ws.once('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason ? reason.toString() : '' });
    });
  });
}

/**
 * Closes a WebSocket if it is still open (no-op otherwise).
 * @param {WebSocket} ws
 */
function safeClose(ws) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.close();
  }
}

/**
 * Connect phone and drain the phone_joined event from PC before resolving.
 * Prevents phone_joined from leaking into subsequent waitForMessage() calls.
 */
function connectPhoneAndDrainJoined(port, sessionId, pcWs) {
  return new Promise((resolve, reject) => {
    const joinedMsg = waitForMessage(pcWs);
    connectClient(port, sessionId, 'phone')
      .then((phoneWs) => {
        joinedMsg.then(() => resolve(phoneWs)).catch(() => resolve(phoneWs));
      })
      .catch(reject);
  });
}

// ── Suite ─────────────────────────────────────────────────────────────────────

describe('E2E: full relay flow (phone → relay → PC)', () => {
  let port;
  let sessionId;
  let pc;
  let phone;

  // Resolve port once before all tests; the server starts when index.js is
  // required above, so it is already listening by the time beforeAll runs.
  beforeAll(async () => {
    port = await getPort();
  });

  // Each test gets a fresh session and a connected PC + phone pair.
  // phone_joined event is drained from PC before each test to prevent leakage.
  beforeEach(async () => {
    ({ sessionId } = sessionModule.createSession());
    pc    = await connectClient(port, sessionId, 'pc');
    phone = await connectPhoneAndDrainJoined(port, sessionId, pc);
  });

  afterEach(() => {
    safeClose(phone);
    safeClose(pc);
    sessionModule.destroySession(sessionId);
  });

  // ── Message delivery ───────────────────────────────────────────────────────

  test('phone sends move → PC receives it unchanged', async () => {
    const msg = JSON.stringify({ type: 'move', dx: 10, dy: 10 });
    const received = waitForMessage(pc);
    phone.send(msg);
    await expect(received).resolves.toBe(msg);
  });

  test('phone sends click → PC receives it unchanged', async () => {
    const msg = JSON.stringify({ type: 'click', button: 'left' });
    const received = waitForMessage(pc);
    phone.send(msg);
    await expect(received).resolves.toBe(msg);
  });

  test('phone sends scroll → PC receives it unchanged', async () => {
    const msg = JSON.stringify({ type: 'scroll', dx: 0, dy: -100 });
    const received = waitForMessage(pc);
    phone.send(msg);
    await expect(received).resolves.toBe(msg);
  });

  // ── Invalid message handling ───────────────────────────────────────────────

  test('phone sends invalid JSON → PC receives nothing within 500 ms', async () => {
    phone.send('not-valid-json{{{{');
    await expect(waitForMessage(pc, 500)).rejects.toThrow('waitForMessage timed out');
  });

  test('phone sends unknown type → PC receives nothing within 500 ms', async () => {
    phone.send(JSON.stringify({ type: 'keydown', key: 'a' }));
    await expect(waitForMessage(pc, 500)).rejects.toThrow('waitForMessage timed out');
  });

  test('phone sends move with out-of-range dx → PC receives nothing within 500 ms', async () => {
    phone.send(JSON.stringify({ type: 'move', dx: 9999, dy: 0 }));
    await expect(waitForMessage(pc, 500)).rejects.toThrow('waitForMessage timed out');
  });

  // ── Network drop / disconnect ──────────────────────────────────────────────

  test('phone disconnects → PC receives phone_left event', async () => {
    phone.close();
    await waitForClose(phone, 2000);

    // Server sends phone_left event to PC on phone disconnect
    const msg = await waitForMessage(pc, 1000);
    expect(JSON.parse(msg)).toMatchObject({ event: 'phone_left' });
  });

  test('PC disconnects → phone receives close notification (code 1001)', async () => {
    const phoneClosed = waitForClose(phone, 3000);
    pc.close();
    const { code } = await phoneClosed;
    expect(code).toBe(1001);
  });

  // ── Reconnect within 3 seconds ────────────────────────────────────────────

  test('phone can reconnect to same session within 3 s after dropping', async () => {
    // Drop the phone connection
    phone.close();
    await waitForClose(phone, 2000);

    // Reconnect — the session is still alive (PC is still connected)
    const reconnected = await connectClient(port, sessionId, 'phone');
    expect(reconnected.readyState).toBe(WebSocket.OPEN);

    // Verify the relayed channel still works after reconnect
    const msg = JSON.stringify({ type: 'move', dx: 5, dy: 5 });
    const received = waitForMessage(pc);
    reconnected.send(msg);
    await expect(received).resolves.toBe(msg);

    reconnected.close();
  });
});

// ── Global teardown: close the shared server ─────────────────────────────────

afterAll((done) => {
  server.close(done);
});
