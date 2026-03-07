'use strict';

/**
 * Unit tests for electron-app/src/qr.js
 *
 * Verifies:
 *  - change-password IPC handler is registered via ipcMain.handle
 *  - Preload script exposes changePassword API
 *  - Written HTML contains Korean text and password change button
 *  - notifyPhoneConnected / notifyPhoneDisconnected send IPC to renderer
 */

const { EventEmitter } = require('events');

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Create a mock HTTP response that emits a JSON body */
function makeMockHttpRequest(body) {
  return (_opts, callback) => {
    const res = new EventEmitter();
    res.statusCode = 200;
    process.nextTick(() => {
      res.emit('data', typeof body === 'string' ? body : JSON.stringify(body));
      res.emit('end');
    });
    callback(res);
    return { on: jest.fn(), end: jest.fn() };
  };
}

const FAKE_SESSION = {
  sessionId: 'aaaabbbb-cccc-dddd-eeee-ffffgggghhhh',
  expiresAt: new Date(Date.now() + 30000).toISOString(),
};

// ── mock-prefixed state (accessible after jest.mock hoisting) ─────────────────

let mockWrittenFiles = {};
let mockIpcHandlers  = {};
let mockIpcListeners = {};

// ── Top-level mocks ────────────────────────────────────────────────────────────

jest.mock('https', () => ({ request: jest.fn() }));
jest.mock('http',  () => ({ request: jest.fn() }));

jest.mock('qrcode', () => ({
  toDataURL: jest.fn().mockResolvedValue('data:image/png;base64,mockqrdata'),
}));

jest.mock('fs', () => {
  const real = jest.requireActual('fs');
  return {
    ...real,
    writeFileSync: jest.fn((filePath, content) => {
      mockWrittenFiles[filePath] = content;
    }),
    existsSync: jest.fn().mockReturnValue(true),
  };
});

jest.mock('electron', () => ({
  BrowserWindow: jest.fn().mockImplementation(() => ({
    loadFile:    jest.fn().mockResolvedValue(undefined),
    on:          jest.fn(),
    focus:       jest.fn(),
    minimize:    jest.fn(),
    close:       jest.fn(),
    isDestroyed: jest.fn().mockReturnValue(false),
    webContents: {
      send: jest.fn(),
    },
  })),
  ipcMain: {
    on:                 jest.fn((ch, handler) => { mockIpcListeners[ch] = handler; }),
    once:               jest.fn(),
    handle:             jest.fn((ch, handler) => { mockIpcHandlers[ch] = handler; }),
    removeAllListeners: jest.fn(),
    removeHandler:      jest.fn(),
  },
  app: {
    getPath: jest.fn().mockReturnValue('/tmp'),
  },
}));

// Mock auth so the change-password handler doesn't need real bcrypt
jest.mock('../../auth', () => ({
  changePassword: jest.fn().mockResolvedValue(true),
}));

// ── Setup ─────────────────────────────────────────────────────────────────────

const http  = require('http');
const https = require('https');
const { ipcMain, BrowserWindow } = require('electron');
const authModule = require('../../auth');

// Set relay URL to http so we use the http mock
process.env.RELAY_URL = 'ws://localhost:8080';

let qr;

beforeAll(() => {
  http.request.mockImplementation(makeMockHttpRequest(FAKE_SESSION));
  https.request.mockImplementation(makeMockHttpRequest(FAKE_SESSION));
  qr = require('../../qr');
});

beforeEach(() => {
  jest.clearAllMocks();
  mockWrittenFiles = {};
  mockIpcHandlers  = {};
  mockIpcListeners = {};
  http.request.mockImplementation(makeMockHttpRequest(FAKE_SESSION));
  https.request.mockImplementation(makeMockHttpRequest(FAKE_SESSION));
  // Reset BrowserWindow so qrWindow is null between tests
  BrowserWindow.mockImplementation(() => ({
    loadFile:    jest.fn().mockResolvedValue(undefined),
    on:          jest.fn(),
    focus:       jest.fn(),
    minimize:    jest.fn(),
    close:       jest.fn(),
    isDestroyed: jest.fn().mockReturnValue(false),
    webContents: { send: jest.fn() },
  }));
  // Re-register ipcMain mocks to capture calls
  ipcMain.handle.mockImplementation((ch, handler) => { mockIpcHandlers[ch] = handler; });
  ipcMain.on.mockImplementation((ch, handler)     => { mockIpcListeners[ch] = handler; });
});

afterEach(() => {
  qr.closeQRWindow();
});

// ── IPC: change-password handler registration ─────────────────────────────────

describe('showQRWindow — change-password IPC handler', () => {
  test('registers change-password handler via ipcMain.handle', async () => {
    await qr.showQRWindow(jest.fn(), jest.fn());

    expect(ipcMain.handle).toHaveBeenCalledWith(
      'change-password',
      expect.any(Function)
    );
  });

  test('change-password handler calls auth.changePassword()', async () => {
    await qr.showQRWindow(jest.fn(), jest.fn());

    // Invoke the registered handler
    const handler = mockIpcHandlers['change-password'];
    expect(handler).toBeDefined();
    await handler();

    expect(authModule.changePassword).toHaveBeenCalledTimes(1);
  });

  test('also calls ipcMain.removeHandler before registering to avoid duplicate', async () => {
    await qr.showQRWindow(jest.fn(), jest.fn());

    expect(ipcMain.removeHandler).toHaveBeenCalledWith('change-password');
  });
});

// ── HTML content: Korean text and password change button ─────────────────────

describe('showQRWindow — HTML content', () => {
  let htmlContent;
  let preloadContent;

  beforeEach(async () => {
    await qr.showQRWindow(jest.fn(), jest.fn());

    // Find the written files (preload .js and QR .html)
    const written = Object.entries(mockWrittenFiles);
    const htmlEntry    = written.find(([p]) => p.endsWith('.html') || p.includes('pt-qr'));
    const preloadEntry = written.find(([p]) => p.endsWith('.js')   || p.includes('pt-preload'));

    htmlContent    = htmlEntry    ? htmlEntry[1]    : '';
    preloadContent = preloadEntry ? preloadEntry[1] : '';
  });

  test('HTML contains 한국어 title text "QR 코드로 폰 연결"', () => {
    expect(htmlContent).toContain('QR 코드로 폰 연결');
  });

  test('HTML contains password change button id "btn-change-pw"', () => {
    expect(htmlContent).toContain('btn-change-pw');
  });

  test('HTML contains Korean text "비밀번호 변경"', () => {
    expect(htmlContent).toContain('비밀번호 변경');
  });

  test('HTML contains Korean "새 QR" button text', () => {
    expect(htmlContent).toContain('새 QR');
  });

  test('HTML contains Korean "최소화" button text', () => {
    expect(htmlContent).toContain('최소화');
  });

  test('HTML contains Korean phone status text "폰 연결됨"', () => {
    expect(htmlContent).toContain('폰 연결됨');
  });

  test('HTML contains Tailwind CDN script tag', () => {
    expect(htmlContent).toContain('cdn.tailwindcss.com');
  });

  test('HTML is loaded from a file (loadFile called, not loadURL)', () => {
    const win = BrowserWindow.mock.results[0].value;
    expect(win.loadFile).toHaveBeenCalled();
  });
});

// ── Preload script: changePassword API exposure ───────────────────────────────

describe('showQRWindow — preload script', () => {
  let preloadContent;

  beforeEach(async () => {
    await qr.showQRWindow(jest.fn(), jest.fn());

    const written = Object.entries(mockWrittenFiles);
    const preloadEntry = written.find(([p]) => p.includes('preload') || p.endsWith('.js'));
    preloadContent = preloadEntry ? preloadEntry[1] : '';
  });

  test('preload exposes changePassword via contextBridge', () => {
    expect(preloadContent).toContain('changePassword');
  });

  test('preload exposes requestNewQR', () => {
    expect(preloadContent).toContain('requestNewQR');
  });

  test('preload exposes minimizeWindow', () => {
    expect(preloadContent).toContain('minimizeWindow');
  });

  test('preload exposes setSensitivity', () => {
    expect(preloadContent).toContain('setSensitivity');
  });
});

// ── notifyPhoneConnected / notifyPhoneDisconnected ────────────────────────────

describe('notifyPhoneConnected / notifyPhoneDisconnected', () => {
  test('notifyPhoneConnected sends phone-connected to webContents', async () => {
    await qr.showQRWindow(jest.fn(), jest.fn());
    const win = BrowserWindow.mock.results[0].value;

    qr.notifyPhoneConnected();

    expect(win.webContents.send).toHaveBeenCalledWith('phone-connected');
  });

  test('notifyPhoneDisconnected sends phone-disconnected to webContents', async () => {
    await qr.showQRWindow(jest.fn(), jest.fn());
    const win = BrowserWindow.mock.results[0].value;

    qr.notifyPhoneDisconnected();

    expect(win.webContents.send).toHaveBeenCalledWith('phone-disconnected');
  });

  test('notifyPhoneConnected does not throw when qrWindow is null', () => {
    qr.closeQRWindow();
    expect(() => qr.notifyPhoneConnected()).not.toThrow();
  });
});

// ── showQRWindow: returns sessionId ──────────────────────────────────────────

describe('showQRWindow — session', () => {
  test('returns the sessionId from relay server', async () => {
    const sessionId = await qr.showQRWindow(jest.fn(), jest.fn());

    expect(typeof sessionId).toBe('string');
    expect(sessionId.length).toBeGreaterThan(0);
    expect(sessionId).toBe(FAKE_SESSION.sessionId);
  });
});
