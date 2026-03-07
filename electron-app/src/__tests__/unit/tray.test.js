'use strict';

/**
 * Unit tests for electron-app/src/tray.js
 *
 * Verifies that:
 *  - loadTrayIcon uses icon.png (not icon-16.png) and calls resize({width:16,height:16})
 *  - Falls back to createEmpty when the icon file is not found
 *  - createTray / updateTrayStatus / showNotification work without throwing
 */

// ── Controllable mock state ────────────────────────────────────────────────────

let mockIconExists = true;

// mock-prefixed so they're accessible inside jest.mock() factory after hoisting
const mockResizedImage = { isEmpty: jest.fn(() => false) };
const mockRawImage     = { resize: jest.fn(() => mockResizedImage) };
const mockEmptyImage   = { isEmpty: jest.fn(() => true) };
const mockTrayInstance = {
  setToolTip:    jest.fn(),
  setContextMenu: jest.fn(),
  setImage:      jest.fn(),
  displayBalloon: jest.fn(),
};

// ── Top-level mocks ────────────────────────────────────────────────────────────

jest.mock('electron', () => ({
  Tray: jest.fn(() => mockTrayInstance),
  Menu: {
    buildFromTemplate: jest.fn(() => ({})),
  },
  app: {
    quit: jest.fn(),
  },
  nativeImage: {
    createFromPath: jest.fn(() => mockRawImage),
    createEmpty:    jest.fn(() => mockEmptyImage),
  },
  dialog: {
    showMessageBox: jest.fn(),
  },
}));

jest.mock('fs', () => {
  const real = jest.requireActual('fs');
  return {
    ...real,
    existsSync: jest.fn(() => mockIconExists),
  };
});

// ── Module under test ─────────────────────────────────────────────────────────

const tray = require('../../tray');
const { nativeImage, Tray } = require('electron');
const fs = require('fs');

// ── Reset before each test ────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  mockIconExists = true;
  mockRawImage.resize.mockReturnValue(mockResizedImage);
  nativeImage.createFromPath.mockReturnValue(mockRawImage);
  nativeImage.createEmpty.mockReturnValue(mockEmptyImage);
});

// ── loadTrayIcon: icon.png path ───────────────────────────────────────────────

describe('loadTrayIcon — icon path', () => {
  test('uses icon.png (not icon-16.png)', () => {
    tray.createTray();

    const calls = nativeImage.createFromPath.mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const usedPath = calls[0][0];
    expect(usedPath).toContain('icon.png');
    expect(usedPath).not.toContain('icon-16.png');
  });

  test('calls resize({ width: 16, height: 16 }) on the loaded nativeImage', () => {
    tray.createTray();

    expect(mockRawImage.resize).toHaveBeenCalledWith({ width: 16, height: 16 });
  });

  test('passes the resized image to Tray constructor', () => {
    tray.createTray();

    expect(Tray).toHaveBeenCalledWith(mockResizedImage);
  });
});

// ── loadTrayIcon: fallback when icon.png is missing ───────────────────────────

describe('loadTrayIcon — fallback', () => {
  test('does not throw when icon.png is missing', () => {
    mockIconExists = false;

    expect(() => tray.createTray()).not.toThrow();
  });

  test('calls nativeImage.createEmpty when icon.png is not found', () => {
    mockIconExists = false;

    tray.createTray();

    expect(nativeImage.createEmpty).toHaveBeenCalled();
    expect(nativeImage.createFromPath).not.toHaveBeenCalled();
  });

  test('uses empty image as tray icon when icon.png is missing', () => {
    mockIconExists = false;

    tray.createTray();

    expect(Tray).toHaveBeenCalledWith(mockEmptyImage);
  });
});

// ── updateTrayStatus ──────────────────────────────────────────────────────────

describe('updateTrayStatus', () => {
  beforeEach(() => {
    // Ensure tray is created before testing updateTrayStatus
    tray.createTray();
    jest.clearAllMocks();
    nativeImage.createFromPath.mockReturnValue(mockRawImage);
    mockRawImage.resize.mockReturnValue(mockResizedImage);
  });

  test('does not throw when called with connected=true, deviceCount=1', () => {
    expect(() => tray.updateTrayStatus(true, 1)).not.toThrow();
  });

  test('does not throw when called with connected=false, deviceCount=0', () => {
    expect(() => tray.updateTrayStatus(false, 0)).not.toThrow();
  });

  test('still uses icon.png (not icon-16.png) when updating tray status', () => {
    tray.updateTrayStatus(true, 1);

    const calls = nativeImage.createFromPath.mock.calls;
    if (calls.length > 0) {
      expect(calls[0][0]).toContain('icon.png');
      expect(calls[0][0]).not.toContain('icon-16.png');
    }
  });
});

// ── showNotification ─────────────────────────────────────────────────────────

describe('showNotification', () => {
  beforeEach(() => {
    tray.createTray();
    jest.clearAllMocks();
  });

  test('calls tray.displayBalloon with title and content', () => {
    tray.showNotification('테스트 제목', '테스트 본문');

    expect(mockTrayInstance.displayBalloon).toHaveBeenCalledWith({
      title:    '테스트 제목',
      content:  '테스트 본문',
      iconType: 'info',
    });
  });
});
