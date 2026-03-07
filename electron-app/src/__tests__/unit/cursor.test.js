'use strict';

/**
 * Unit tests for electron-app/src/cursor.js
 *
 * koffi and fs are mocked via top-level jest.mock() so that Jest's hoisting
 * works correctly.  Per-test state is controlled through module-level mock
 * variables (names prefixed with "mock" to satisfy Jest's scope guard).
 *
 * Because cursor.js caches Win32 function handles and the rainbowActive flag
 * at module level, each describe block resets the module registry with
 * jest.resetModules() inside beforeAll and re-requires the module fresh.
 */

// ── Controllable mock state ───────────────────────────────────────────────────
// Variables MUST be prefixed with "mock" (case-insensitive) to be accessible
// inside jest.mock() factory functions after hoisting.

let mockAniExists = false;
let mockIsPackaged = false;

const mockLoadImageW      = jest.fn().mockReturnValue(0x1234);
const mockSetSystemCursor = jest.fn().mockReturnValue(1);
const mockCopyIcon        = jest.fn((h) => h + 1);
const mockDestroyCursor   = jest.fn().mockReturnValue(1);
const mockKoffiLoad       = jest.fn();

// ── Top-level jest.mock declarations (hoisted by Babel) ───────────────────────

jest.mock('electron', () => ({
  app: {
    get isPackaged() { return mockIsPackaged; },
    getPath: jest.fn().mockReturnValue('/tmp'),
  },
}));

jest.mock('koffi', () => ({
  load: (...args) => mockKoffiLoad(...args),
}));

jest.mock('fs', () => {
  const real = jest.requireActual('fs');
  return {
    ...real,
    existsSync: jest.fn((...args) => mockAniExists),
  };
});

// ── Wire up koffi.load default return value ───────────────────────────────────
// (done after declarations so mockKoffiLoad is defined)

mockKoffiLoad.mockReturnValue({
  func: jest.fn((name) => {
    if (name === 'LoadImageW')      return mockLoadImageW;
    if (name === 'SetSystemCursor') return mockSetSystemCursor;
    if (name === 'CopyIcon')        return mockCopyIcon;
    if (name === 'DestroyCursor')   return mockDestroyCursor;
    return jest.fn().mockReturnValue(1);
  }),
});

// ── Helper: fresh require of cursor.js after resetting module registry ─────────

function freshCursor() {
  jest.resetModules();
  return require('../../cursor');
}

// ── Tests: non-Windows platform ───────────────────────────────────────────────

describe('activateRainbowCursor — non-Windows platform', () => {
  let cursor;

  beforeAll(() => {
    mockAniExists = false;
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    cursor = freshCursor();
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  });

  beforeEach(() => jest.clearAllMocks());

  test('does not throw on a non-Windows platform', () => {
    expect(() => cursor.activateRainbowCursor()).not.toThrow();
  });

  test('does not call koffi.load on a non-Windows platform', () => {
    cursor.activateRainbowCursor();
    expect(mockKoffiLoad).not.toHaveBeenCalled();
  });
});

// ── Tests: Windows platform, rainbow.ani missing ──────────────────────────────

describe('activateRainbowCursor — Windows, rainbow.ani not found', () => {
  let cursor;
  let consoleSpy;

  beforeAll(() => {
    mockAniExists = false;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    cursor = freshCursor();
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => consoleSpy.mockRestore());

  test('does not throw when rainbow.ani is missing', () => {
    expect(() => cursor.activateRainbowCursor()).not.toThrow();
  });

  test('logs a warning when rainbow.ani is missing', () => {
    cursor.activateRainbowCursor();
    // console.error is called with multiple args: (message, path, hint)
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining('rainbow.ani not found'),
      expect.any(String),
      expect.any(String)
    );
  });
});

// ── Tests: restoreDefaultCursor when not active ───────────────────────────────

describe('restoreDefaultCursor — not active', () => {
  let cursor;

  beforeAll(() => {
    mockAniExists = false;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    cursor = freshCursor();
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  });

  beforeEach(() => jest.clearAllMocks());

  test('does not throw when rainbow cursor is not active', () => {
    // rainbowActive is false at module init — restoreDefaultCursor should no-op
    expect(() => cursor.restoreDefaultCursor()).not.toThrow();
  });
});

// ── Tests: registerCleanupHandlers ────────────────────────────────────────────

describe('registerCleanupHandlers', () => {
  let cursor;

  beforeAll(() => {
    mockAniExists = false;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    cursor = freshCursor();
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  });

  test('registers an uncaughtException handler on process', () => {
    const listenersBefore = process.listenerCount('uncaughtException');
    cursor.registerCleanupHandlers();
    const listenersAfter = process.listenerCount('uncaughtException');
    expect(listenersAfter).toBe(listenersBefore + 1);
    // Remove the listener we just added to avoid cross-test contamination
    const listeners = process.rawListeners('uncaughtException');
    process.removeListener('uncaughtException', listeners[listeners.length - 1]);
  });
});

// ── Tests: Windows with koffi available, rainbow.ani present ─────────────────

describe('activateRainbowCursor — Windows with koffi, rainbow.ani present', () => {
  let cursor;

  beforeAll(() => {
    mockAniExists = true;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    // Ensure koffi.load still returns our instrumented user32 shim
    mockKoffiLoad.mockReturnValue({
      func: jest.fn((name) => {
        if (name === 'LoadImageW')      return mockLoadImageW;
        if (name === 'SetSystemCursor') return mockSetSystemCursor;
        if (name === 'CopyIcon')        return mockCopyIcon;
        if (name === 'DestroyCursor')   return mockDestroyCursor;
        return jest.fn().mockReturnValue(1);
      }),
    });
    cursor = freshCursor();
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  });

  beforeEach(() => {
    mockLoadImageW.mockClear();
    mockSetSystemCursor.mockClear();
    mockCopyIcon.mockClear();
    mockDestroyCursor.mockClear();
  });

  test('does not throw when all Win32 calls succeed', () => {
    expect(() => cursor.activateRainbowCursor()).not.toThrow();
  });

  test('calls LoadImageW to load the rainbow.ani cursor file', () => {
    cursor.activateRainbowCursor();
    expect(mockLoadImageW).toHaveBeenCalled();
    const firstCall = mockLoadImageW.mock.calls[0];
    // arg[0]=null (hInstance), arg[1]=path string, arg[2]=IMAGE_CURSOR (2)
    expect(firstCall[0]).toBeNull();
    expect(typeof firstCall[1]).toBe('string');
    expect(firstCall[2]).toBe(2); // IMAGE_CURSOR
  });

  test('calls SetSystemCursor for each of the 4 cursor IDs', () => {
    cursor.activateRainbowCursor();
    // OCR_NORMAL, OCR_IBEAM, OCR_WAIT, OCR_CROSS
    expect(mockSetSystemCursor).toHaveBeenCalledTimes(4);
  });

  test('calls CopyIcon to create per-ID copies of the loaded cursor', () => {
    cursor.activateRainbowCursor();
    expect(mockCopyIcon).toHaveBeenCalled();
  });
});

// ── Tests: app.isPackaged path branching ──────────────────────────────────────

describe('activateRainbowCursor — app.isPackaged path branching', () => {
  beforeEach(() => {
    mockAniExists = true;
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    mockLoadImageW.mockClear();
    mockSetSystemCursor.mockClear();
    mockCopyIcon.mockClear();
    mockKoffiLoad.mockReturnValue({
      func: jest.fn((name) => {
        if (name === 'LoadImageW')      return mockLoadImageW;
        if (name === 'SetSystemCursor') return mockSetSystemCursor;
        if (name === 'CopyIcon')        return mockCopyIcon;
        if (name === 'DestroyCursor')   return mockDestroyCursor;
        return jest.fn().mockReturnValue(1);
      }),
    });
  });

  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    mockIsPackaged = false;
  });

  test('dev mode (isPackaged=false): path contains __dirname-based assets/cursors segment', () => {
    mockIsPackaged = false;
    const cursor = freshCursor();

    cursor.activateRainbowCursor();

    // LoadImageW second arg (index 1) is the path passed to Win32
    const calls = mockLoadImageW.mock.calls.filter(c => typeof c[1] === 'string' && c[2] === 2);
    expect(calls.length).toBeGreaterThan(0);
    const usedPath = calls[0][1];
    // Dev mode must use a path derived from __dirname (contains 'assets')
    expect(usedPath).toContain('assets');
    expect(usedPath).toContain('cursors');
    expect(usedPath).toContain('rainbow.ani');
  });

  test('packaged mode (isPackaged=true): path uses process.resourcesPath', () => {
    mockIsPackaged = true;
    // Stub process.resourcesPath for the test
    const origResourcesPath = process.resourcesPath;
    Object.defineProperty(process, 'resourcesPath', {
      value: '/app/resources',
      configurable: true,
    });

    const cursor = freshCursor();
    cursor.activateRainbowCursor();

    const calls = mockLoadImageW.mock.calls.filter(c => typeof c[1] === 'string' && c[2] === 2);
    expect(calls.length).toBeGreaterThan(0);
    const usedPath = calls[0][1];
    expect(usedPath).toContain('resources');
    expect(usedPath).toContain('rainbow.ani');

    Object.defineProperty(process, 'resourcesPath', {
      value: origResourcesPath,
      configurable: true,
    });
    mockIsPackaged = false;
  });
});
