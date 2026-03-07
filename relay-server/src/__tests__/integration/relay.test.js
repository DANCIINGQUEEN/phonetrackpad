'use strict';

/**
 * Integration tests for the relay-server.
 *
 * We import the actual server from src/index.js, start it on a random port
 * (port 0 → OS assigns), create real WebSocket clients using the 'ws' package,
 * and clean up after each test.
 */

process.env.ALLOWED_ORIGINS = 'http://localhost';
process.env.SESSION_SECRET = 'test-secret-value';
process.env.NODE_ENV = 'test';

// We need to create sessions via the session module so we can pass valid IDs
// to the WebSocket handshake (which checks existence on upgrade).
const sessionModule = require('../../session');

// The server module starts listening immediately when required.
// We use a single server instance across all tests and listen on port 0.
const { server } = require('../../index');
const { WebSocket } = require('ws');

/**
 * Waits for the server to assign a port (it may already be listening).
 * Returns the assigned port number.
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
 * Creates a WebSocket client connected to the server.
 * @param {number} port
 * @param {string} sessionId
 * @param {'pc'|'phone'} clientType
 * @returns {Promise<WebSocket>}  Resolves when the connection is open.
 */
function connectClient(port, sessionId, clientType) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/?sessionId=${sessionId}&clientType=${clientType}`,
      { headers: { origin: 'http://localhost' } }
    );
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
    // If the server rejects during upgrade (HTTP 400/404/…) ws emits 'error'
    ws.once('unexpected-response', (req, res) => {
      reject(new Error(`Unexpected HTTP ${res.statusCode}`));
    });
  });
}

/**
 * Waits for the next message on a WebSocket client.
 * @param {WebSocket} ws
 * @param {number} [timeout=2000]
 * @returns {Promise<string>}
 */
function waitForMessage(ws, timeout = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('waitForMessage timed out')), timeout);
    ws.once('message', (data) => {
      clearTimeout(timer);
      resolve(data.toString());
    });
  });
}

/**
 * Connects a phone to the session and waits for the phone_joined system event
 * that the server sends to the PC.  Registering the PC listener BEFORE issuing
 * the phone connection avoids the race where phone_joined arrives before
 * waitForMessage is called.
 *
 * @param {number} port
 * @param {string} sessionId
 * @param {WebSocket} pcWs - Already-open PC WebSocket connection.
 * @returns {Promise<WebSocket>} Resolves with the phone WebSocket once phone is
 *   open AND the phone_joined event has been consumed from the PC's message queue.
 */
async function connectPhoneAndDrainJoined(port, sessionId, pcWs) {
  // Register the PC listener BEFORE the phone connects so we never miss the event
  const phoneJoinedPromise = waitForMessage(pcWs, 2000);
  const phone = await connectClient(port, sessionId, 'phone');
  await phoneJoinedPromise; // consume phone_joined from PC's queue
  return phone;
}

/**
 * Waits for the WebSocket to close and returns { code, reason }.
 * @param {WebSocket} ws
 * @param {number} [timeout=2000]
 */
function waitForClose(ws, timeout = 2000) {
  return new Promise((resolve, reject) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve({ code: undefined, reason: '' });
      return;
    }
    const timer = setTimeout(() => reject(new Error('waitForClose timed out')), timeout);
    ws.once('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason ? reason.toString() : '' });
    });
  });
}

/**
 * Safely close a WebSocket client if it is still open.
 */
function safeClose(ws) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.close();
  }
}

// ─── Test: PC connects → session ID returned or generated ─────────────────

describe('PC connects with clientType=pc', () => {
  let port;
  let sessionId;
  let pc;

  beforeAll(async () => {
    port = await getPort();
  });

  beforeEach(() => {
    ({ sessionId } = sessionModule.createSession());
  });

  afterEach(() => {
    safeClose(pc);
    sessionModule.destroySession(sessionId);
  });

  test('PC connects and connection opens successfully', async () => {
    pc = await connectClient(port, sessionId, 'pc');
    expect(pc.readyState).toBe(WebSocket.OPEN);
  });
});

// ─── Test: Phone connects with valid session ID → joined ───────────────────

describe('Phone connects with valid session ID', () => {
  let port;
  let sessionId;
  let pc;
  let phone;

  beforeAll(async () => {
    port = await getPort();
  });

  beforeEach(() => {
    ({ sessionId } = sessionModule.createSession());
  });

  afterEach(() => {
    safeClose(phone);
    safeClose(pc);
    sessionModule.destroySession(sessionId);
  });

  test('phone joins session successfully', async () => {
    pc = await connectClient(port, sessionId, 'pc');
    // connectPhoneAndDrainJoined registers the PC listener before connecting phone
    // so phone_joined is never missed regardless of timing
    phone = await connectPhoneAndDrainJoined(port, sessionId, pc);
    expect(phone.readyState).toBe(WebSocket.OPEN);
  });
});

// ─── Test: Phone sends valid move event → PC receives it unchanged ─────────

describe('Phone sends valid move event → PC receives it', () => {
  let port;
  let sessionId;
  let pc;
  let phone;

  beforeAll(async () => {
    port = await getPort();
  });

  beforeEach(async () => {
    ({ sessionId } = sessionModule.createSession());
    pc = await connectClient(port, sessionId, 'pc');
    // Register PC listener before phone connects to reliably capture phone_joined
    phone = await connectPhoneAndDrainJoined(port, sessionId, pc);
  });

  afterEach(() => {
    safeClose(phone);
    safeClose(pc);
    sessionModule.destroySession(sessionId);
  });

  test('valid move message is forwarded to PC unchanged', async () => {
    const msg = JSON.stringify({ type: 'move', dx: 10, dy: -5 });
    const received = waitForMessage(pc);
    phone.send(msg);
    const data = await received;
    expect(data).toBe(msg);
  });

  test('ping from phone receives pong from server (not forwarded to PC)', async () => {
    const msg = JSON.stringify({ type: 'ping' });
    // Server responds directly with pong to phone — PC should receive nothing
    const pongReceived = waitForMessage(phone);
    const pcReceived = waitForMessage(pc);
    phone.send(msg);
    const pong = await pongReceived;
    expect(JSON.parse(pong)).toEqual({ type: 'pong' });
    // PC must NOT receive the ping
    const pcMsg = await Promise.race([
      pcReceived.then(() => 'received'),
      new Promise(res => setTimeout(() => res('timeout'), 200)),
    ]);
    expect(pcMsg).toBe('timeout');
  });
});

// ─── Test: Phone sends invalid message → dropped, PC receives nothing ──────

describe('Phone sends invalid message → PC receives nothing', () => {
  let port;
  let sessionId;
  let pc;
  let phone;

  beforeAll(async () => {
    port = await getPort();
  });

  beforeEach(async () => {
    ({ sessionId } = sessionModule.createSession());
    pc = await connectClient(port, sessionId, 'pc');
    // Register PC listener before phone connects to reliably capture phone_joined
    phone = await connectPhoneAndDrainJoined(port, sessionId, pc);
  });

  afterEach(() => {
    safeClose(phone);
    safeClose(pc);
    sessionModule.destroySession(sessionId);
  });

  test('invalid JSON from phone is dropped — PC receives nothing within 500ms', async () => {
    phone.send('not-json-at-all{{{{');
    await expect(waitForMessage(pc, 500)).rejects.toThrow('waitForMessage timed out');
  });

  test('invalid type from phone is dropped — PC receives nothing', async () => {
    phone.send(JSON.stringify({ type: 'keydown' }));
    await expect(waitForMessage(pc, 500)).rejects.toThrow('waitForMessage timed out');
  });

  test('move with out-of-range dx from phone is dropped — PC receives nothing', async () => {
    phone.send(JSON.stringify({ type: 'move', dx: 9999, dy: 0 }));
    await expect(waitForMessage(pc, 500)).rejects.toThrow('waitForMessage timed out');
  });
});

// ─── Test: PC disconnects → phone gets disconnect notification ─────────────

describe('PC disconnects → phone gets close notification', () => {
  let port;
  let sessionId;
  let pc;
  let phone;

  beforeAll(async () => {
    port = await getPort();
  });

  beforeEach(async () => {
    ({ sessionId } = sessionModule.createSession());
    pc = await connectClient(port, sessionId, 'pc');
    // Register PC listener before phone connects to reliably capture phone_joined
    phone = await connectPhoneAndDrainJoined(port, sessionId, pc);
  });

  afterEach(() => {
    safeClose(phone);
    safeClose(pc);
    // Session is destroyed by pc disconnect handler — no manual cleanup needed
  });

  test('phone receives close event when PC disconnects', async () => {
    const phoneClosed = waitForClose(phone, 3000);
    pc.close();
    const { code } = await phoneClosed;
    // Server sends code 1001 (going away) to phone when PC disconnects
    expect(code).toBe(1001);
  });
});

// ─── Test: Two separate sessions — messages never cross rooms ──────────────

describe('Two separate sessions — messages do not cross rooms', () => {
  let port;
  let sessionIdA;
  let sessionIdB;
  let pcA;
  let phoneA;
  let pcB;

  beforeAll(async () => {
    port = await getPort();
  });

  beforeEach(async () => {
    ({ sessionId: sessionIdA } = sessionModule.createSession());
    ({ sessionId: sessionIdB } = sessionModule.createSession());
    pcA = await connectClient(port, sessionIdA, 'pc');
    // Register pcA listener before phoneA connects to reliably capture phone_joined
    phoneA = await connectPhoneAndDrainJoined(port, sessionIdA, pcA);
    pcB = await connectClient(port, sessionIdB, 'pc');
  });

  afterEach(() => {
    safeClose(phoneA);
    safeClose(pcA);
    safeClose(pcB);
    sessionModule.destroySession(sessionIdA);
    sessionModule.destroySession(sessionIdB);
  });

  test('phone in session A sending message does not reach PC in session B', async () => {
    const msg = JSON.stringify({ type: 'click', button: 'left' });

    // pcA should get the message
    const pcAReceived = waitForMessage(pcA, 1000);
    phoneA.send(msg);
    await expect(pcAReceived).resolves.toBe(msg);

    // pcB must NOT get the message
    await expect(waitForMessage(pcB, 500)).rejects.toThrow('waitForMessage timed out');
  });
});

// ─── Test: 3rd client connection → rejected with close code 4003 ──────────

describe('3rd client connection rejected with code 4003', () => {
  let port;
  let sessionId;
  let pc;
  let phone;
  let third;

  beforeAll(async () => {
    port = await getPort();
  });

  beforeEach(async () => {
    ({ sessionId } = sessionModule.createSession());
    pc = await connectClient(port, sessionId, 'pc');
    phone = await connectClient(port, sessionId, 'phone');
  });

  afterEach(() => {
    safeClose(third);
    safeClose(phone);
    safeClose(pc);
    sessionModule.destroySession(sessionId);
  });

  test('third WebSocket connection is closed with code 4003', async () => {
    // The server accepts the WS upgrade but closes with 4003 inside connection handler
    third = new WebSocket(
      `ws://127.0.0.1:${port}/?sessionId=${sessionId}&clientType=phone`,
      { headers: { origin: 'http://localhost' } }
    );
    const { code } = await waitForClose(third, 3000);
    expect(code).toBe(4003);
  });
});

// ─── Test: QR expired session → rejected with close code 4401 ─────────────

describe('QR expired session → rejected with close code 4401', () => {
  let port;
  let sessionId;
  let client;
  let dateNowSpy;

  beforeAll(async () => {
    port = await getPort();
  });

  afterEach(() => {
    safeClose(client);
    if (sessionId) sessionModule.destroySession(sessionId);
    if (dateNowSpy) {
      dateNowSpy.mockRestore();
      dateNowSpy = null;
    }
  });

  test('phone connecting to QR-expired session is closed with code 4401', async () => {
    // Create session with real Date.now() so createdAt is recorded correctly
    ({ sessionId } = sessionModule.createSession());

    // Make Date.now() return a value 31 seconds in the future.
    // isQRValid() in session.js checks: Date.now() - session.createdAt <= 30_000
    // With Date.now() spoofed to +31s, isQRValid returns false.
    const realNow = Date.now();
    dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(realNow + 31_000);

    // Session still exists in the map — only the QR window check fails.
    client = new WebSocket(
      `ws://127.0.0.1:${port}/?sessionId=${sessionId}&clientType=phone`,
      { headers: { origin: 'http://localhost' } }
    );
    const { code } = await waitForClose(client, 3000);
    expect(code).toBe(4401);
  });
});

// ─── Cleanup: close server after all tests ─────────────────────────────────

afterAll((done) => {
  server.close(done);
});
