'use strict';

/**
 * Unit tests for electron-app/src/auth.js
 *
 * electron BrowserWindow/ipcMain are mocked entirely.
 * bcrypt is mocked to avoid real hashing work.
 */

// ── Mock electron ─────────────────────────────────────────────────────────────

jest.mock('electron', () => ({
  BrowserWindow: jest.fn().mockImplementation(() => ({
    loadURL: jest.fn(),
    on: jest.fn(),
    close: jest.fn(),
  })),
  ipcMain: {
    once: jest.fn((event, handler) => {
      // Immediately call handler with test password for 'auth-submit'
      if (event === 'auth-submit') handler({}, 'testpassword123');
    }),
  },
}));

// ── Mock bcrypt ───────────────────────────────────────────────────────────────

jest.mock('bcrypt', () => ({
  hash:    jest.fn().mockResolvedValue('$2b$10$mockhash'),
  compare: jest.fn().mockResolvedValue(true),
}));

// ── Module under test ─────────────────────────────────────────────────────────

const auth   = require('../../auth');
const bcrypt = require('bcrypt');
const { ipcMain } = require('electron');

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Fresh in-memory config shared between getConfig / saveConfig stubs. */
function makeConfig(initial = {}) {
  let cfg = { ...initial };
  const getConfig  = () => cfg;
  const saveConfig = jest.fn().mockResolvedValue(undefined);
  return { cfg, getConfig, saveConfig };
}

beforeEach(() => {
  jest.clearAllMocks();
});

// ── hasPassword ───────────────────────────────────────────────────────────────

describe('hasPassword', () => {
  test('returns false when config has no passwordHash', () => {
    const { getConfig, saveConfig } = makeConfig({});
    auth.init(getConfig, saveConfig);
    expect(auth.hasPassword()).toBe(false);
  });

  test('returns false when passwordHash is null', () => {
    const { getConfig, saveConfig } = makeConfig({ passwordHash: null });
    auth.init(getConfig, saveConfig);
    expect(auth.hasPassword()).toBe(false);
  });

  test('returns false when passwordHash is empty string', () => {
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '' });
    auth.init(getConfig, saveConfig);
    expect(auth.hasPassword()).toBe(false);
  });

  test('returns true when config has a passwordHash', () => {
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$somehash' });
    auth.init(getConfig, saveConfig);
    expect(auth.hasPassword()).toBe(true);
  });
});

// ── setPassword ───────────────────────────────────────────────────────────────

describe('setPassword', () => {
  test('calls bcrypt.hash with the entered password and SALT_ROUNDS=10', async () => {
    const { getConfig, saveConfig } = makeConfig({});
    auth.init(getConfig, saveConfig);

    const result = await auth.setPassword();

    expect(result).toBe(true);
    expect(bcrypt.hash).toHaveBeenCalledTimes(1);
    expect(bcrypt.hash).toHaveBeenCalledWith('testpassword123', 10);
  });

  test('saves the returned hash to config.passwordHash', async () => {
    const { cfg, getConfig, saveConfig } = makeConfig({});
    auth.init(getConfig, saveConfig);

    await auth.setPassword();

    expect(cfg.passwordHash).toBe('$2b$10$mockhash');
  });

  test('calls saveConfig after hashing', async () => {
    const { getConfig, saveConfig } = makeConfig({});
    auth.init(getConfig, saveConfig);

    await auth.setPassword();

    expect(saveConfig).toHaveBeenCalledTimes(1);
  });

  test('returns false when user cancels (ipcMain.once never fires)', async () => {
    // Override ipcMain.once to never call the handler (simulates window close)
    ipcMain.once.mockImplementation((event, _handler) => {
      // do nothing — no auth-submit event fires
    });

    // BrowserWindow.on('closed') should resolve null; simulate by calling the
    // 'closed' handler immediately.
    const { BrowserWindow } = require('electron');
    BrowserWindow.mockImplementationOnce(() => ({
      loadURL: jest.fn(),
      close:   jest.fn(),
      on: jest.fn((event, handler) => {
        if (event === 'closed') handler(); // fires immediately → resolve(null)
      }),
    }));

    const { getConfig, saveConfig } = makeConfig({});
    auth.init(getConfig, saveConfig);

    const result = await auth.setPassword();

    expect(result).toBe(false);
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  test('returns false and logs error when bcrypt.hash throws', async () => {
    // Restore default ipcMain.once (fires auth-submit immediately)
    ipcMain.once.mockImplementation((event, handler) => {
      if (event === 'auth-submit') handler({}, 'testpassword123');
    });

    bcrypt.hash.mockRejectedValueOnce(new Error('bcrypt failure'));

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { getConfig, saveConfig } = makeConfig({});
    auth.init(getConfig, saveConfig);

    const result = await auth.setPassword();

    expect(result).toBe(false);
    consoleSpy.mockRestore();
  });
});

// ── verifyPassword ────────────────────────────────────────────────────────────

describe('verifyPassword', () => {
  test('calls bcrypt.compare with the entered password and stored hash', async () => {
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$storedHash' });
    auth.init(getConfig, saveConfig);

    await auth.verifyPassword();

    expect(bcrypt.compare).toHaveBeenCalledTimes(1);
    expect(bcrypt.compare).toHaveBeenCalledWith('testpassword123', '$2b$10$storedHash');
  });

  test('returns true when bcrypt.compare returns true', async () => {
    bcrypt.compare.mockResolvedValueOnce(true);
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$storedHash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.verifyPassword();

    expect(result).toBe(true);
  });

  test('returns false when bcrypt.compare returns false', async () => {
    bcrypt.compare.mockResolvedValueOnce(false);
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$storedHash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.verifyPassword();

    expect(result).toBe(false);
  });

  test('returns false when user cancels (window closed, no password entered)', async () => {
    ipcMain.once.mockImplementation((event, _handler) => {
      // never fires
    });

    const { BrowserWindow } = require('electron');
    BrowserWindow.mockImplementationOnce(() => ({
      loadURL: jest.fn(),
      close:   jest.fn(),
      on: jest.fn((event, handler) => {
        if (event === 'closed') handler();
      }),
    }));

    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$storedHash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.verifyPassword();

    expect(result).toBe(false);
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  test('returns false and logs error when bcrypt.compare throws', async () => {
    ipcMain.once.mockImplementation((event, handler) => {
      if (event === 'auth-submit') handler({}, 'testpassword123');
    });

    bcrypt.compare.mockRejectedValueOnce(new Error('bcrypt compare failure'));

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$storedHash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.verifyPassword();

    expect(result).toBe(false);
    consoleSpy.mockRestore();
  });
});
