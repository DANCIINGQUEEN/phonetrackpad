'use strict';

const { validateMessage, ALLOWED_TYPES } = require('../../validate');

// ─── Valid message types ───────────────────────────────────────────────────

describe('validateMessage — valid types pass without throwing', () => {
  test('move with valid dx/dy passes', () => {
    expect(() => validateMessage({ type: 'move', dx: 10, dy: -20 })).not.toThrow();
  });

  test('click with button=left passes', () => {
    expect(() => validateMessage({ type: 'click', button: 'left' })).not.toThrow();
  });

  test('click with button=right passes', () => {
    expect(() => validateMessage({ type: 'click', button: 'right' })).not.toThrow();
  });

  test('dblclick passes', () => {
    expect(() => validateMessage({ type: 'dblclick' })).not.toThrow();
  });

  test('scroll with dx/dy passes', () => {
    expect(() => validateMessage({ type: 'scroll', dx: 5, dy: -5 })).not.toThrow();
  });

  test('dragstart passes', () => {
    expect(() => validateMessage({ type: 'dragstart' })).not.toThrow();
  });

  test('dragend passes', () => {
    expect(() => validateMessage({ type: 'dragend' })).not.toThrow();
  });

  test('ping passes', () => {
    expect(() => validateMessage({ type: 'ping' })).not.toThrow();
  });

  test('pong passes', () => {
    expect(() => validateMessage({ type: 'pong' })).not.toThrow();
  });
});

// ─── Unknown type rejected ─────────────────────────────────────────────────

describe('validateMessage — unknown type is rejected', () => {
  test('type "keydown" is rejected', () => {
    expect(() => validateMessage({ type: 'keydown' })).toThrow(/Unknown message type/);
  });

  test('type "" empty string is rejected', () => {
    expect(() => validateMessage({ type: '' })).toThrow(/Unknown message type/);
  });

  test('type "MOVE" (uppercase) is rejected', () => {
    expect(() => validateMessage({ type: 'MOVE' })).toThrow(/Unknown message type/);
  });
});

// ─── type field must be string ─────────────────────────────────────────────

describe('validateMessage — type field must be a string', () => {
  test('type=42 (number) is rejected', () => {
    expect(() => validateMessage({ type: 42 })).toThrow(/type.*field must be a string/i);
  });

  test('type=null is rejected', () => {
    expect(() => validateMessage({ type: null })).toThrow(/type.*field must be a string/i);
  });

  test('type=true (boolean) is rejected', () => {
    expect(() => validateMessage({ type: true })).toThrow(/type.*field must be a string/i);
  });
});

// ─── scroll field validation ───────────────────────────────────────────────

describe('validateMessage — scroll field validation', () => {
  test('scroll with non-number dx is rejected', () => {
    expect(() => validateMessage({ type: 'scroll', dx: 'fast', dy: 5 })).toThrow(/dx/);
  });

  test('scroll with Infinity dx is rejected', () => {
    expect(() => validateMessage({ type: 'scroll', dx: Infinity, dy: 5 })).toThrow(/dx/);
  });

  test('scroll with non-number dy is rejected', () => {
    expect(() => validateMessage({ type: 'scroll', dx: 5, dy: 'down' })).toThrow(/dy/);
  });

  test('scroll with NaN dy is rejected', () => {
    expect(() => validateMessage({ type: 'scroll', dx: 5, dy: NaN })).toThrow(/dy/);
  });

  test('scroll missing dx is rejected', () => {
    expect(() => validateMessage({ type: 'scroll', dy: 5 })).toThrow(/dx/);
  });

  test('scroll missing dy is rejected', () => {
    expect(() => validateMessage({ type: 'scroll', dx: 5 })).toThrow(/dy/);
  });
});

// ─── move dx/dy range validation ──────────────────────────────────────────

describe('validateMessage — move dx/dy out of range rejected', () => {
  test('dx = -501 is rejected', () => {
    expect(() => validateMessage({ type: 'move', dx: -501, dy: 0 })).toThrow();
  });

  test('dx = 501 is rejected', () => {
    expect(() => validateMessage({ type: 'move', dx: 501, dy: 0 })).toThrow();
  });

  test('dy = -501 is rejected', () => {
    expect(() => validateMessage({ type: 'move', dx: 0, dy: -501 })).toThrow();
  });

  test('dy = 501 is rejected', () => {
    expect(() => validateMessage({ type: 'move', dx: 0, dy: 501 })).toThrow();
  });

  test('dx = -500 (boundary) passes', () => {
    expect(() => validateMessage({ type: 'move', dx: -500, dy: 0 })).not.toThrow();
  });

  test('dx = 500 (boundary) passes', () => {
    expect(() => validateMessage({ type: 'move', dx: 500, dy: 0 })).not.toThrow();
  });

  test('dy = -500 (boundary) passes', () => {
    expect(() => validateMessage({ type: 'move', dx: 0, dy: -500 })).not.toThrow();
  });

  test('dy = 500 (boundary) passes', () => {
    expect(() => validateMessage({ type: 'move', dx: 0, dy: 500 })).not.toThrow();
  });
});

// ─── click invalid button ─────────────────────────────────────────────────

describe('validateMessage — click with invalid button value rejected', () => {
  test('button="middle" is rejected', () => {
    expect(() => validateMessage({ type: 'click', button: 'middle' })).toThrow(/button/);
  });

  test('button=null is rejected', () => {
    expect(() => validateMessage({ type: 'click', button: null })).toThrow(/button/);
  });

  test('button=1 (number) is rejected', () => {
    expect(() => validateMessage({ type: 'click', button: 1 })).toThrow(/button/);
  });

  test('button missing entirely is rejected', () => {
    expect(() => validateMessage({ type: 'click' })).toThrow(/button/);
  });
});

// ─── Missing required fields ───────────────────────────────────────────────

describe('validateMessage — missing required fields rejected', () => {
  test('move missing dx is rejected', () => {
    expect(() => validateMessage({ type: 'move', dy: 5 })).toThrow();
  });

  test('move missing dy is rejected', () => {
    expect(() => validateMessage({ type: 'move', dx: 5 })).toThrow();
  });

  test('move missing both dx and dy is rejected', () => {
    expect(() => validateMessage({ type: 'move' })).toThrow();
  });
});

// ─── Non-object payload rejected ──────────────────────────────────────────

describe('validateMessage — non-object payload rejected', () => {
  test('null is rejected', () => {
    expect(() => validateMessage(null)).toThrow(/non-null/);
  });

  test('array is rejected', () => {
    expect(() => validateMessage([{ type: 'ping' }])).toThrow(/non-null/);
  });

  test('string is rejected', () => {
    expect(() => validateMessage('{"type":"ping"}')).toThrow(/non-null/);
  });

  test('number is rejected', () => {
    expect(() => validateMessage(42)).toThrow(/non-null/);
  });

  test('undefined is rejected', () => {
    expect(() => validateMessage(undefined)).toThrow();
  });
});

// ─── ALLOWED_TYPES set exported correctly ──────────────────────────────────

describe('ALLOWED_TYPES export', () => {
  test('contains all 8 expected types', () => {
    const expected = ['move', 'click', 'dblclick', 'scroll', 'dragstart', 'dragend', 'ping', 'pong'];
    for (const t of expected) {
      expect(ALLOWED_TYPES.has(t)).toBe(true);
    }
  });

  test('does not contain unknown types', () => {
    expect(ALLOWED_TYPES.has('keydown')).toBe(false);
    expect(ALLOWED_TYPES.has('wheel')).toBe(false);
  });
});
