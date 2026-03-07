'use strict';

/**
 * Unit tests for electron-app/src/auth.js
 *
 * electron BrowserWindow/ipcMain/app are mocked entirely.
 * bcrypt is mocked to avoid real hashing work.
 * fs.writeFileSync is mocked to avoid actual file I/O.
 */

// ── Mock electron ─────────────────────────────────────────────────────────────

jest.mock('electron', () => ({
  BrowserWindow: jest.fn().mockImplementation(() => ({
    loadFile: jest.fn(),
    on: jest.fn(),
    close: jest.fn(),
    destroy: jest.fn(),
  })),
  ipcMain: {
    once: jest.fn((event, handler) => {
      // Immediately call handler with test password for 'auth-submit'
      if (event === 'auth-submit') handler({}, 'testpassword123');
    }),
  },
  app: {
    getPath: jest.fn().mockReturnValue('/tmp'),
  },
}));

// ── Mock bcrypt ───────────────────────────────────────────────────────────────

jest.mock('bcrypt', () => ({
  hash:    jest.fn().mockResolvedValue('$2b$10$mockhash'),
  compare: jest.fn().mockResolvedValue(true),
}));

// ── Mock fs (prevent actual file writes) ─────────────────────────────────────

jest.mock('fs', () => {
  const real = jest.requireActual('fs');
  return {
    ...real,
    writeFileSync: jest.fn(),
  };
});

// ── Module under test ─────────────────────────────────────────────────────────

const auth   = require('../../auth');
const bcrypt = require('bcrypt');
const { ipcMain, BrowserWindow } = require('electron');

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Fresh in-memory config shared between getConfig / saveConfig stubs. */
function makeConfig(initial = {}) {
  let cfg = { ...initial };
  const getConfig  = () => cfg;
  const saveConfig = jest.fn().mockResolvedValue(undefined);
  return { cfg, getConfig, saveConfig };
}

/** Make BrowserWindow cancel (simulate window close without submitting) */
function makeCancelWindow() {
  return {
    loadFile: jest.fn(),
    close:    jest.fn(),
    destroy:  jest.fn(),
    on: jest.fn((event, handler) => {
      if (event === 'closed') handler(); // fires immediately → resolve(null)
    }),
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  // Restore defaults after clearAllMocks clears one-time overrides
  ipcMain.once.mockImplementation((event, handler) => {
    if (event === 'auth-submit') handler({}, 'testpassword123');
  });
  bcrypt.hash.mockResolvedValue('$2b$10$mockhash');
  bcrypt.compare.mockResolvedValue(true);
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

  test('returns false when user cancels (window closed without submitting)', async () => {
    ipcMain.once.mockImplementation(() => { /* never fires */ });
    BrowserWindow.mockImplementationOnce(() => makeCancelWindow());

    const { getConfig, saveConfig } = makeConfig({});
    auth.init(getConfig, saveConfig);

    const result = await auth.setPassword();

    expect(result).toBe(false);
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  test('returns false and logs error when bcrypt.hash throws', async () => {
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
    ipcMain.once.mockImplementation(() => { /* never fires */ });
    BrowserWindow.mockImplementationOnce(() => makeCancelWindow());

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

// ── changePassword ────────────────────────────────────────────────────────────

describe('changePassword', () => {
  test('verifies current password then hashes and saves new password', async () => {
    // First dialog (verify current): submit 'currentpwd!'
    // Second dialog (set new):       submit 'newpassword!'
    ipcMain.once
      .mockImplementationOnce((event, handler) => {
        if (event === 'auth-submit') handler({}, 'currentpwd!');
      })
      .mockImplementationOnce((event, handler) => {
        if (event === 'auth-submit') handler({}, 'newpassword!');
      });

    bcrypt.compare.mockResolvedValueOnce(true);
    bcrypt.hash.mockResolvedValueOnce('$2b$10$newhash');

    const { cfg, getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.changePassword();

    expect(result).toBe(true);
    expect(bcrypt.compare).toHaveBeenCalledWith('currentpwd!', '$2b$10$oldhash');
    expect(bcrypt.hash).toHaveBeenCalledWith('newpassword!', 10);
    expect(cfg.passwordHash).toBe('$2b$10$newhash');
    expect(saveConfig).toHaveBeenCalledTimes(1);
  });

  test('returns false when current password is wrong (bcrypt.compare → false)', async () => {
    ipcMain.once.mockImplementationOnce((event, handler) => {
      if (event === 'auth-submit') handler({}, 'wrongpassword!');
    });
    bcrypt.compare.mockResolvedValueOnce(false);

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.changePassword();

    expect(result).toBe(false);
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(saveConfig).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  test('returns false when user cancels the current password dialog', async () => {
    ipcMain.once.mockImplementationOnce(() => { /* never fires */ });
    BrowserWindow.mockImplementationOnce(() => makeCancelWindow());

    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.changePassword();

    expect(result).toBe(false);
    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(saveConfig).not.toHaveBeenCalled();
  });

  test('returns false when user cancels the new password dialog', async () => {
    // First dialog: current password submitted
    ipcMain.once
      .mockImplementationOnce((event, handler) => {
        if (event === 'auth-submit') handler({}, 'currentpwd!');
      })
      // Second dialog: user cancels
      .mockImplementationOnce(() => { /* never fires */ });

    bcrypt.compare.mockResolvedValueOnce(true);

    // Second BrowserWindow (set new password) closes without submitting
    let callCount = 0;
    BrowserWindow.mockImplementation(() => {
      callCount++;
      if (callCount === 2) return makeCancelWindow();
      return { loadFile: jest.fn(), on: jest.fn(), close: jest.fn(), destroy: jest.fn() };
    });

    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.changePassword();

    expect(result).toBe(false);
    expect(bcrypt.hash).not.toHaveBeenCalled();
    expect(saveConfig).not.toHaveBeenCalled();
  });

  test('first dialog is opened with title containing 현재 비밀번호', async () => {
    let firstWindowOptions = null;
    BrowserWindow.mockImplementationOnce((opts) => {
      firstWindowOptions = opts;
      return makeCancelWindow(); // cancel immediately → returns false
    });
    ipcMain.once.mockImplementationOnce(() => { /* never fires */ });

    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    await auth.changePassword();

    expect(firstWindowOptions).not.toBeNull();
    expect(firstWindowOptions.title).toContain('현재 비밀번호');
  });

  test('second dialog is opened with title containing 새 비밀번호', async () => {
    let secondWindowOptions = null;
    let callCount = 0;

    BrowserWindow.mockImplementation((opts) => {
      callCount++;
      if (callCount === 2) {
        secondWindowOptions = opts;
        return makeCancelWindow();
      }
      return { loadFile: jest.fn(), on: jest.fn(), close: jest.fn(), destroy: jest.fn() };
    });

    ipcMain.once
      .mockImplementationOnce((event, handler) => {
        if (event === 'auth-submit') handler({}, 'currentpwd!');
      })
      .mockImplementationOnce(() => { /* second window cancels */ });

    bcrypt.compare.mockResolvedValueOnce(true);

    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    await auth.changePassword();

    expect(secondWindowOptions).not.toBeNull();
    expect(secondWindowOptions.title).toContain('새 비밀번호');
  });

  test('calls loadFile (not loadURL) for password dialogs', async () => {
    const mockWin = { loadFile: jest.fn(), on: jest.fn(), close: jest.fn(), destroy: jest.fn() };
    BrowserWindow.mockImplementation(() => mockWin);

    ipcMain.once.mockImplementation((event, handler) => {
      if (event === 'auth-submit') handler({}, 'testpassword123');
    });

    bcrypt.compare.mockResolvedValueOnce(true);
    bcrypt.hash.mockResolvedValueOnce('$2b$10$newhash');

    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    await auth.changePassword();

    // loadFile should be called (not loadURL) — twice (verify + set)
    expect(mockWin.loadFile).toHaveBeenCalledTimes(2);
  });

  test('returns false and logs error when bcrypt.compare throws', async () => {
    ipcMain.once.mockImplementationOnce((event, handler) => {
      if (event === 'auth-submit') handler({}, 'currentpwd!');
    });
    bcrypt.compare.mockRejectedValueOnce(new Error('compare error'));

    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { getConfig, saveConfig } = makeConfig({ passwordHash: '$2b$10$oldhash' });
    auth.init(getConfig, saveConfig);

    const result = await auth.changePassword();

    expect(result).toBe(false);
    consoleSpy.mockRestore();
  });
});
