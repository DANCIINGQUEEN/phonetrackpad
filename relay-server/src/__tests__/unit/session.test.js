'use strict';

// session.js uses a module-level Map for session storage.
// We need to isolate state between tests by clearing the map via destroySession.

const {
  createSession,
  getSession,
  addClient,
  removeClient,
  isQRValid,
  destroySession
} = require('../../session');

// ─── UUID v4 format ────────────────────────────────────────────────────────

describe('createSession — UUID v4 format', () => {
  test('returns a sessionId matching UUID v4 pattern', () => {
    const { sessionId } = createSession();
    const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(sessionId).toMatch(uuidV4Regex);
    // Cleanup
    destroySession(sessionId);
  });

  test('returns expiresAt as a valid ISO 8601 string ~30 seconds in the future', () => {
    const before = Date.now();
    const { sessionId, expiresAt } = createSession();
    const after = Date.now();
    const expMs = new Date(expiresAt).getTime();
    expect(expMs).toBeGreaterThanOrEqual(before + 30_000);
    expect(expMs).toBeLessThanOrEqual(after + 30_000 + 10); // small tolerance
    destroySession(sessionId);
  });
});

// ─── isQRValid — within 30 s ───────────────────────────────────────────────

describe('isQRValid — QR valid within 30 s', () => {
  test('returns true immediately after creation', () => {
    const { sessionId } = createSession();
    expect(isQRValid(sessionId)).toBe(true);
    destroySession(sessionId);
  });

  test('returns false for a non-existent session', () => {
    expect(isQRValid('does-not-exist')).toBe(false);
  });
});

// ─── isQRValid — expired after 30 s (fake timers) ─────────────────────────

describe('isQRValid — QR expired after 30 s via fake timers', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('returns false after 30001 ms have elapsed', () => {
    const { sessionId } = createSession();
    expect(isQRValid(sessionId)).toBe(true);

    jest.advanceTimersByTime(30_001);

    expect(isQRValid(sessionId)).toBe(false);
    destroySession(sessionId);
  });

  test('returns true at exactly 30000 ms (boundary)', () => {
    const { sessionId } = createSession();
    jest.advanceTimersByTime(30_000);
    expect(isQRValid(sessionId)).toBe(true);
    destroySession(sessionId);
  });
});

// ─── Max 2 clients — 3rd connection throws with code 4003 ─────────────────

describe('addClient — max 2 clients per session', () => {
  let sessionId;

  beforeEach(() => {
    ({ sessionId } = createSession());
  });

  afterEach(() => {
    destroySession(sessionId);
  });

  // Minimal fake WebSocket with readyState = OPEN (1)
  function fakeWs() {
    return { readyState: 1, send: jest.fn(), close: jest.fn() };
  }

  test('first client (pc) is added without error', () => {
    expect(() => addClient(sessionId, 'pc', fakeWs())).not.toThrow();
  });

  test('second client (phone) is added without error', () => {
    addClient(sessionId, 'pc', fakeWs());
    expect(() => addClient(sessionId, 'phone', fakeWs())).not.toThrow();
  });

  test('third client throws with code 4003', () => {
    addClient(sessionId, 'pc', fakeWs());
    addClient(sessionId, 'phone', fakeWs());
    let thrown;
    try {
      addClient(sessionId, 'phone', fakeWs());
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeDefined();
    expect(thrown.code).toBe(4003);
  });
});

// ─── destroySession — removes session from map ─────────────────────────────

describe('destroySession — removes session from map', () => {
  test('session is gone after destroySession', () => {
    const { sessionId } = createSession();
    expect(getSession(sessionId)).not.toBeNull();
    destroySession(sessionId);
    expect(getSession(sessionId)).toBeNull();
  });

  test('calling destroySession twice is safe (no-op second time)', () => {
    const { sessionId } = createSession();
    destroySession(sessionId);
    expect(() => destroySession(sessionId)).not.toThrow();
  });
});

// ─── Two sessions are isolated ─────────────────────────────────────────────

describe('session isolation', () => {
  test('creating session A does not affect session B', () => {
    const { sessionId: a } = createSession();
    const { sessionId: b } = createSession();

    expect(a).not.toBe(b);
    expect(getSession(a)).not.toBeNull();
    expect(getSession(b)).not.toBeNull();

    destroySession(a);
    expect(getSession(a)).toBeNull();
    expect(getSession(b)).not.toBeNull();

    destroySession(b);
  });

  test('clients in session A do not appear in session B', () => {
    const { sessionId: a } = createSession();
    const { sessionId: b } = createSession();
    const ws = { readyState: 1, send: jest.fn(), close: jest.fn() };

    addClient(a, 'pc', ws);
    const sessionB = getSession(b);
    expect(sessionB.clients.size).toBe(0);

    destroySession(a);
    destroySession(b);
  });
});

// ─── addClient — throws 4404 for non-existent session ─────────────────────

describe('addClient — throws 4404 for non-existent session', () => {
  test('addClient with unknown sessionId throws code 4404', () => {
    const ws = { readyState: 1, send: jest.fn(), close: jest.fn() };
    let thrown;
    try {
      addClient('non-existent-session-id', 'pc', ws);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeDefined();
    expect(thrown.code).toBe(4404);
  });
});

// ─── removeClient — works correctly ───────────────────────────────────────

describe('removeClient — removes client from session', () => {
  let sessionId;

  beforeEach(() => {
    ({ sessionId } = createSession());
  });

  afterEach(() => {
    destroySession(sessionId);
  });

  test('client count decreases after removeClient', () => {
    const ws = { readyState: 1, send: jest.fn(), close: jest.fn() };
    addClient(sessionId, 'pc', ws);
    const session = getSession(sessionId);
    expect(session.clients.size).toBe(1);

    removeClient(sessionId, 'pc');
    expect(session.clients.size).toBe(0);
  });

  test('removeClient on non-existent clientType is safe', () => {
    expect(() => removeClient(sessionId, 'phone')).not.toThrow();
  });

  test('removeClient on non-existent session is safe', () => {
    expect(() => removeClient('bad-session', 'pc')).not.toThrow();
  });
});
