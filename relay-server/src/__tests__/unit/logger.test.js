'use strict';

const { logger, maskSessionId, maskIp } = require('../../logger');

// ─── maskSessionId ─────────────────────────────────────────────────────────

describe('maskSessionId — masks to first 4 chars only', () => {
  test('long sessionId → first4****', () => {
    expect(maskSessionId('a3f9xyz')).toBe('a3f9****');
  });

  test('exactly 4 chars → kept + ****', () => {
    expect(maskSessionId('abcd')).toBe('abcd****');
  });

  test('UUID style → first 4 chars + ****', () => {
    const id = 'a3f9-1234-5678-abcd-ef01234567890';
    expect(maskSessionId(id)).toBe('a3f9****');
  });

  test('null → unkn****', () => {
    expect(maskSessionId(null)).toBe('unkn****');
  });

  test('undefined → unkn****', () => {
    expect(maskSessionId(undefined)).toBe('unkn****');
  });

  test('empty string → unkn****', () => {
    expect(maskSessionId('')).toBe('unkn****');
  });

  test('3-char string → 3chars****', () => {
    expect(maskSessionId('abc')).toBe('abc****');
  });
});

// ─── maskIp — last octet masked ───────────────────────────────────────────

describe('maskIp — last octet replaced with x', () => {
  test('IPv4 1.2.3.4 → 1.2.3.x', () => {
    expect(maskIp('1.2.3.4')).toBe('1.2.3.x');
  });

  test('IPv4 192.168.1.100 → 192.168.1.x', () => {
    expect(maskIp('192.168.1.100')).toBe('192.168.1.x');
  });

  test('IPv6-mapped IPv4 ::ffff:1.2.3.4 → 1.2.3.x', () => {
    expect(maskIp('::ffff:1.2.3.4')).toBe('1.2.3.x');
  });

  test('IPv6 address → last segment replaced with xxxx', () => {
    const result = maskIp('2001:db8::1');
    expect(result).toMatch(/xxxx$/);
  });

  test('null → x.x.x.x', () => {
    expect(maskIp(null)).toBe('x.x.x.x');
  });

  test('undefined → x.x.x.x', () => {
    expect(maskIp(undefined)).toBe('x.x.x.x');
  });

  test('empty string → x.x.x.x', () => {
    expect(maskIp('')).toBe('x.x.x.x');
  });

  test('unrecognised format → x.x.x.x', () => {
    expect(maskIp('not-an-ip')).toBe('x.x.x.x');
  });
});

// ─── All valid event types accepted ───────────────────────────────────────

describe('logger — all valid event types accepted', () => {
  const VALID_EVENTS = [
    'session_created',
    'session_expired',
    'client_joined',
    'client_left',
    'auth_failed',
    'rate_limited',
    'invalid_message',
    'internal_error'
  ];

  let stdoutSpy;

  beforeEach(() => {
    stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => {});
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
  });

  for (const event of VALID_EVENTS) {
    test(`event "${event}" is written to stdout`, () => {
      logger.info({ event, sessionId: 'test-sid', clientType: 'pc', ip: '1.2.3.4', detail: 'ok' });
      expect(stdoutSpy).toHaveBeenCalled();
      const written = stdoutSpy.mock.calls[0][0];
      const parsed = JSON.parse(written);
      expect(parsed.event).toBe(event);
    });
  }
});

// ─── Invalid event type → internal_error fallback ─────────────────────────

describe('logger — invalid event type triggers internal_error fallback', () => {
  let stderrSpy;

  beforeEach(() => {
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => {});
  });

  afterEach(() => {
    stderrSpy.mockRestore();
  });

  test('unknown event type writes internal_error to stderr', () => {
    logger.info({ event: 'totally_fake_event', sessionId: 'abc123', clientType: null, ip: '1.2.3.4', detail: '' });
    expect(stderrSpy).toHaveBeenCalled();
    const written = stderrSpy.mock.calls[0][0];
    const parsed = JSON.parse(written);
    expect(parsed.event).toBe('internal_error');
  });

  test('the original invalid event name is NOT leaked in the output', () => {
    logger.info({ event: 'secret_bad_event', sessionId: 'abc123', clientType: null, ip: '1.2.3.4', detail: '' });
    const written = stderrSpy.mock.calls[0][0];
    expect(written).not.toContain('secret_bad_event');
  });
});

// ─── Output is valid JSON with all required fields ─────────────────────────

describe('logger — output is valid JSON with required fields', () => {
  let stdoutSpy;

  beforeEach(() => {
    stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => {});
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
  });

  test('log record has ts, event, sessionId, clientType, ip, detail fields', () => {
    logger.info({
      ts: '2026-01-01T00:00:00.000Z',
      event: 'session_created',
      sessionId: 'a3f9xyz',
      clientType: 'pc',
      ip: '1.2.3.4',
      detail: 'test detail'
    });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const written = stdoutSpy.mock.calls[0][0];

    // Must be valid JSON
    let parsed;
    expect(() => { parsed = JSON.parse(written); }).not.toThrow();

    // Required fields present
    expect(parsed).toHaveProperty('ts');
    expect(parsed).toHaveProperty('event');
    expect(parsed).toHaveProperty('sessionId');
    expect(parsed).toHaveProperty('clientType');
    expect(parsed).toHaveProperty('ip');
    expect(parsed).toHaveProperty('detail');

    // Masking applied
    expect(parsed.sessionId).toBe('a3f9****');
    expect(parsed.ip).toBe('1.2.3.x');
    expect(parsed.event).toBe('session_created');
    expect(parsed.clientType).toBe('pc');
    expect(parsed.detail).toBe('test detail');
  });

  test('logger.error writes to stderr, not stdout', () => {
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => {});
    logger.error({ event: 'internal_error', sessionId: null, clientType: null, ip: null, detail: 'err' });
    expect(stderrSpy).toHaveBeenCalled();
    expect(stdoutSpy).not.toHaveBeenCalled();
    stderrSpy.mockRestore();
  });

  test('logger.warn writes to stdout', () => {
    logger.warn({ event: 'auth_failed', sessionId: null, clientType: null, ip: null, detail: 'w' });
    expect(stdoutSpy).toHaveBeenCalled();
    const parsed = JSON.parse(stdoutSpy.mock.calls[0][0]);
    expect(parsed.level).toBe('warn');
  });
});
