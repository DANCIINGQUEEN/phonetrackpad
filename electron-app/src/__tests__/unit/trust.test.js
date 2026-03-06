'use strict';

/**
 * Unit tests for electron-app/src/trust.js
 *
 * electron BrowserWindow/ipcMain are mocked entirely so no real
 * Electron environment is required.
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
      if (event === 'trust-response') handler({}, 'trust');
    }),
  },
}));

// ── Module under test ─────────────────────────────────────────────────────────

const trust = require('../../trust');
const { ipcMain } = require('electron');

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeConfig(initial = {}) {
  const cfg = { trustedDevices: [], blockedDevices: [], ...initial };
  const getConfig  = () => cfg;
  const saveConfig = jest.fn().mockResolvedValue(undefined);
  return { cfg, getConfig, saveConfig };
}

const FP  = 'fingerprint-abc123';
const ID  = 'device-id-xyz789';
const FP2 = 'fingerprint-def456';
const ID2 = 'device-id-uvw012';

beforeEach(() => {
  jest.clearAllMocks();
});

// ── isTrustedDevice ───────────────────────────────────────────────────────────

describe('isTrustedDevice', () => {
  test('returns false when trustedDevices is empty', () => {
    const { getConfig, saveConfig } = makeConfig({ trustedDevices: [] });
    trust.init(getConfig, saveConfig);
    expect(trust.isTrustedDevice(FP, ID)).toBe(false);
  });

  test('returns false when device is not in trustedDevices', () => {
    const { getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP2, deviceId: ID2 }],
    });
    trust.init(getConfig, saveConfig);
    expect(trust.isTrustedDevice(FP, ID)).toBe(false);
  });

  test('returns true when device is in trustedDevices', () => {
    const { getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP, deviceId: ID }],
    });
    trust.init(getConfig, saveConfig);
    expect(trust.isTrustedDevice(FP, ID)).toBe(true);
  });

  test('matches both fingerprint and deviceId (partial match is not enough)', () => {
    const { getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP, deviceId: ID2 }],
    });
    trust.init(getConfig, saveConfig);
    expect(trust.isTrustedDevice(FP, ID)).toBe(false);
  });
});

// ── isBlockedDevice ───────────────────────────────────────────────────────────

describe('isBlockedDevice', () => {
  test('returns false when blockedDevices is empty', () => {
    const { getConfig, saveConfig } = makeConfig({ blockedDevices: [] });
    trust.init(getConfig, saveConfig);
    expect(trust.isBlockedDevice(FP, ID)).toBe(false);
  });

  test('returns false when device is not in blockedDevices', () => {
    const { getConfig, saveConfig } = makeConfig({
      blockedDevices: [{ fingerprint: FP2, deviceId: ID2 }],
    });
    trust.init(getConfig, saveConfig);
    expect(trust.isBlockedDevice(FP, ID)).toBe(false);
  });

  test('returns true when device is in blockedDevices', () => {
    const { getConfig, saveConfig } = makeConfig({
      blockedDevices: [{ fingerprint: FP, deviceId: ID }],
    });
    trust.init(getConfig, saveConfig);
    expect(trust.isBlockedDevice(FP, ID)).toBe(true);
  });
});

// ── addTrustedDevice ──────────────────────────────────────────────────────────

describe('addTrustedDevice', () => {
  test('adds device to trustedDevices with correct fields', async () => {
    const { cfg, getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    await trust.addTrustedDevice(FP, ID, 'My Phone');

    expect(cfg.trustedDevices).toHaveLength(1);
    expect(cfg.trustedDevices[0]).toMatchObject({
      fingerprint: FP,
      deviceId:    ID,
      label:       'My Phone',
    });
    expect(cfg.trustedDevices[0].addedAt).toBeDefined();
    expect(cfg.trustedDevices[0].lastConnected).toBeDefined();
  });

  test('calls saveConfig after adding', async () => {
    const { getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    await trust.addTrustedDevice(FP, ID, 'My Phone');

    expect(saveConfig).toHaveBeenCalledTimes(1);
  });

  test('uses "Unknown Device" as label when none provided', async () => {
    const { cfg, getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    await trust.addTrustedDevice(FP, ID);

    expect(cfg.trustedDevices[0].label).toBe('Unknown Device');
  });

  test('replaces existing entry for the same fingerprint+deviceId', async () => {
    const { cfg, getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP, deviceId: ID, label: 'Old Label', addedAt: '2024-01-01', lastConnected: '2024-01-01' }],
    });
    trust.init(getConfig, saveConfig);

    await trust.addTrustedDevice(FP, ID, 'New Label');

    expect(cfg.trustedDevices).toHaveLength(1);
    expect(cfg.trustedDevices[0].label).toBe('New Label');
  });

  test('initialises trustedDevices array if missing from config', async () => {
    const cfg = {};
    const getConfig  = () => cfg;
    const saveConfig = jest.fn().mockResolvedValue(undefined);
    trust.init(getConfig, saveConfig);

    await trust.addTrustedDevice(FP, ID, 'My Phone');

    expect(Array.isArray(cfg.trustedDevices)).toBe(true);
    expect(cfg.trustedDevices).toHaveLength(1);
  });
});

// ── blockDevice ───────────────────────────────────────────────────────────────

describe('blockDevice', () => {
  test('adds device to blockedDevices with blockedAt field', async () => {
    const { cfg, getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    await trust.blockDevice(FP, ID);

    expect(cfg.blockedDevices).toHaveLength(1);
    expect(cfg.blockedDevices[0]).toMatchObject({ fingerprint: FP, deviceId: ID });
    expect(cfg.blockedDevices[0].blockedAt).toBeDefined();
  });

  test('calls saveConfig after blocking', async () => {
    const { getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    await trust.blockDevice(FP, ID);

    expect(saveConfig).toHaveBeenCalledTimes(1);
  });

  test('does not duplicate if device is already blocked', async () => {
    const { cfg, getConfig, saveConfig } = makeConfig({
      blockedDevices: [{ fingerprint: FP, deviceId: ID, blockedAt: '2024-01-01' }],
    });
    trust.init(getConfig, saveConfig);

    await trust.blockDevice(FP, ID);

    expect(cfg.blockedDevices).toHaveLength(1);
    expect(saveConfig).not.toHaveBeenCalled();
  });

  test('initialises blockedDevices array if missing from config', async () => {
    const cfg = {};
    const getConfig  = () => cfg;
    const saveConfig = jest.fn().mockResolvedValue(undefined);
    trust.init(getConfig, saveConfig);

    await trust.blockDevice(FP, ID);

    expect(Array.isArray(cfg.blockedDevices)).toBe(true);
    expect(cfg.blockedDevices).toHaveLength(1);
  });
});

// ── removeTrustedDevice ───────────────────────────────────────────────────────

describe('removeTrustedDevice', () => {
  test('removes device from trustedDevices', async () => {
    const { cfg, getConfig, saveConfig } = makeConfig({
      trustedDevices: [
        { fingerprint: FP,  deviceId: ID  },
        { fingerprint: FP2, deviceId: ID2 },
      ],
    });
    trust.init(getConfig, saveConfig);

    await trust.removeTrustedDevice(FP, ID);

    expect(cfg.trustedDevices).toHaveLength(1);
    expect(cfg.trustedDevices[0]).toMatchObject({ fingerprint: FP2, deviceId: ID2 });
  });

  test('calls saveConfig after removing', async () => {
    const { getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP, deviceId: ID }],
    });
    trust.init(getConfig, saveConfig);

    await trust.removeTrustedDevice(FP, ID);

    expect(saveConfig).toHaveBeenCalledTimes(1);
  });

  test('does not throw when trustedDevices is undefined', async () => {
    const cfg = {};
    const getConfig  = () => cfg;
    const saveConfig = jest.fn().mockResolvedValue(undefined);
    trust.init(getConfig, saveConfig);

    await expect(trust.removeTrustedDevice(FP, ID)).resolves.toBeUndefined();
  });
});

// ── updateLastConnected ───────────────────────────────────────────────────────

describe('updateLastConnected', () => {
  test('updates lastConnected timestamp for the matching device', async () => {
    const oldTs = '2024-01-01T00:00:00.000Z';
    const { cfg, getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP, deviceId: ID, lastConnected: oldTs }],
    });
    trust.init(getConfig, saveConfig);

    await trust.updateLastConnected(FP, ID);

    expect(cfg.trustedDevices[0].lastConnected).not.toBe(oldTs);
    expect(new Date(cfg.trustedDevices[0].lastConnected).getTime()).toBeGreaterThan(0);
  });

  test('calls saveConfig after updating', async () => {
    const { getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP, deviceId: ID, lastConnected: '2024-01-01' }],
    });
    trust.init(getConfig, saveConfig);

    await trust.updateLastConnected(FP, ID);

    expect(saveConfig).toHaveBeenCalledTimes(1);
  });

  test('does not call saveConfig when device is not found', async () => {
    const { getConfig, saveConfig } = makeConfig({
      trustedDevices: [{ fingerprint: FP2, deviceId: ID2 }],
    });
    trust.init(getConfig, saveConfig);

    await trust.updateLastConnected(FP, ID);

    expect(saveConfig).not.toHaveBeenCalled();
  });
});

// ── showTrustPopup ────────────────────────────────────────────────────────────

describe('showTrustPopup', () => {
  test('returns "trust" when user clicks the trust button', async () => {
    // ipcMain.once default mock fires 'trust' immediately
    const { getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    const result = await trust.showTrustPopup(FP, ID);

    expect(result).toBe('trust');
  });

  test('returns "once" when user clicks once-only', async () => {
    ipcMain.once.mockImplementationOnce((event, handler) => {
      if (event === 'trust-response') handler({}, 'once');
    });
    const { getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    const result = await trust.showTrustPopup(FP, ID);

    expect(result).toBe('once');
  });

  test('returns "block" when user clicks block', async () => {
    ipcMain.once.mockImplementationOnce((event, handler) => {
      if (event === 'trust-response') handler({}, 'block');
    });
    const { getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    const result = await trust.showTrustPopup(FP, ID);

    expect(result).toBe('block');
  });

  test('returns null when user closes the window', async () => {
    // ipcMain.once never fires; BrowserWindow.on('closed') resolves null
    ipcMain.once.mockImplementationOnce(() => { /* silent */ });

    const { BrowserWindow } = require('electron');
    BrowserWindow.mockImplementationOnce(() => ({
      loadURL: jest.fn(),
      close:   jest.fn(),
      on: jest.fn((event, handler) => {
        if (event === 'closed') handler();
      }),
    }));

    const { getConfig, saveConfig } = makeConfig({});
    trust.init(getConfig, saveConfig);

    const result = await trust.showTrustPopup(FP, ID);

    expect(result).toBeNull();
  });
});
