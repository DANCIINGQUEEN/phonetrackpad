'use strict';

const { relayMessage } = require('../../relay');
const { WebSocket } = require('ws');

// Helper to create a fake session object
function makeSession(pcReadyState, pcSend) {
  const pc = {
    readyState: pcReadyState,
    send: pcSend || jest.fn()
  };
  return {
    sessionId: 'test-session-id',
    clients: new Map([['pc', pc]])
  };
}

// ─── relayMessage — null/undefined session ────────────────────────────────

describe('relayMessage — null or missing session', () => {
  test('does not throw when session is null', () => {
    expect(() => relayMessage(null, 'data')).not.toThrow();
  });

  test('does not throw when session is undefined', () => {
    expect(() => relayMessage(undefined, 'data')).not.toThrow();
  });
});

// ─── relayMessage — no PC client in session ───────────────────────────────

describe('relayMessage — no PC client in session', () => {
  test('drops silently when clients map is empty', () => {
    const session = {
      sessionId: 'test-id',
      clients: new Map()
    };
    expect(() => relayMessage(session, 'data')).not.toThrow();
  });

  test('drops silently when PC readyState is not OPEN (CLOSING = 2)', () => {
    const session = makeSession(WebSocket.CLOSING);  // 2
    expect(() => relayMessage(session, 'some message')).not.toThrow();
    // PC's send should NOT have been called
    const pc = session.clients.get('pc');
    expect(pc.send).not.toHaveBeenCalled();
  });

  test('drops silently when PC readyState is CLOSED (3)', () => {
    const session = makeSession(WebSocket.CLOSED);  // 3
    expect(() => relayMessage(session, 'some message')).not.toThrow();
    const pc = session.clients.get('pc');
    expect(pc.send).not.toHaveBeenCalled();
  });

  test('drops silently when PC readyState is CONNECTING (0)', () => {
    const session = makeSession(WebSocket.CONNECTING);  // 0
    expect(() => relayMessage(session, 'some message')).not.toThrow();
    const pc = session.clients.get('pc');
    expect(pc.send).not.toHaveBeenCalled();
  });
});

// ─── relayMessage — PC is open → message forwarded ────────────────────────

describe('relayMessage — PC is open, message forwarded', () => {
  test('calls pc.send() with the raw message when PC is OPEN', () => {
    const sendMock = jest.fn();
    const session = makeSession(WebSocket.OPEN, sendMock);  // 1
    relayMessage(session, 'hello from phone');
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith('hello from phone');
  });

  test('forwards binary Buffer unchanged', () => {
    const sendMock = jest.fn();
    const session = makeSession(WebSocket.OPEN, sendMock);
    const buf = Buffer.from([0x01, 0x02, 0x03]);
    relayMessage(session, buf);
    expect(sendMock).toHaveBeenCalledWith(buf);
  });
});

// ─── relayMessage — send() throws → logs error, does not rethrow ─────────

describe('relayMessage — send() throws, error is caught and logged', () => {
  let stderrSpy;

  beforeEach(() => {
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => {});
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  test('does not throw when pc.send() throws', () => {
    const throwingSend = jest.fn().mockImplementation(() => {
      throw new Error('socket broken');
    });
    const session = makeSession(WebSocket.OPEN, throwingSend);
    expect(() => relayMessage(session, 'data')).not.toThrow();
  });

  test('logs internal_error to stderr when pc.send() throws', () => {
    const throwingSend = jest.fn().mockImplementation(() => {
      throw new Error('socket broken');
    });
    const session = makeSession(WebSocket.OPEN, throwingSend);
    relayMessage(session, 'data');

    expect(stderrSpy).toHaveBeenCalled();
    const record = JSON.parse(stderrSpy.mock.calls[0][0]);
    expect(record.event).toBe('internal_error');
    expect(record.detail).toBe('relay send failed');
  });
});
