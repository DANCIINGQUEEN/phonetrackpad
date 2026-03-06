// main.js — Electron main process entry point; bootstraps tray, QR window, and relay connection

const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const tray = require('./tray');
const qr = require('./qr');
const relay = require('./relay');
const mouse = require('./mouse');
const auth = require('./auth');
const trust = require('./trust');
const cursor = require('./cursor');

// Default config schema
const DEFAULT_CONFIG = {
  sensitivity: 1.5,
  passwordHash: null,
  trustedDevices: [],
  blockedDevices: [],
};

let config = { ...DEFAULT_CONFIG };
let configPath = null;

// ──────────────────────────────────────────────
// Config helpers
// ──────────────────────────────────────────────

/**
 * Load config from userData/config.json.
 * Creates the file with defaults if it does not exist.
 * @returns {object} Loaded config object
 */
async function loadConfig() {
  try {
    configPath = path.join(app.getPath('userData'), 'config.json');
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      config = { ...DEFAULT_CONFIG, ...parsed };
      console.log('[main] Config loaded:', config);
    } else {
      config = { ...DEFAULT_CONFIG };
      await saveConfig();
      console.log('[main] Config created with defaults:', config);
    }
  } catch (err) {
    console.error('[main] loadConfig error:', err.message);
    config = { ...DEFAULT_CONFIG };
  }
  return config;
}

/**
 * Persist the current config object to disk.
 */
async function saveConfig() {
  try {
    if (!configPath) {
      configPath = path.join(app.getPath('userData'), 'config.json');
    }
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
    console.log('[main] Config saved');
  } catch (err) {
    console.error('[main] saveConfig error:', err.message);
  }
}

// ──────────────────────────────────────────────
// Single instance lock
// ──────────────────────────────────────────────

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  console.log('[main] Another instance is already running. Quitting.');
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  console.log('[main] Second instance attempted — blocked.');
});

// ──────────────────────────────────────────────
// App ready
// ──────────────────────────────────────────────

app.whenReady().then(async () => {
  try {
    // Hide dock icon on macOS
    if (process.platform === 'darwin' && app.dock) {
      app.dock.hide();
    }

    // 1. Load config
    await loadConfig();

    // Apply loaded sensitivity to mouse module
    mouse.setSensitivity(config.sensitivity);

    // 2. Initialize Phase 2 modules with config accessors
    auth.init(() => config, saveConfig);
    trust.init(() => config, saveConfig);
    cursor.registerCleanupHandlers();

    // 3. Create tray
    tray.createTray();
    tray.setOpenQRCallback(() => {
      openQRWindow();
    });
    tray.updateTrayStatus(false, 0);

    // 4. Auth: set password on first run, verify on every launch
    if (!auth.hasPassword()) {
      console.log('[main] First launch — prompting password setup');
      const set = await auth.setPassword();
      if (!set) {
        console.log('[main] Password not set — exiting');
        app.quit();
        return;
      }
    } else {
      const ok = await auth.verifyPassword();
      if (!ok) {
        console.log('[main] Password verification failed — exiting');
        app.quit();
        return;
      }
    }

    // 5 + 6. Get session and show QR popup
    await openQRWindow();

  } catch (err) {
    console.error('[main] app.whenReady error:', err.message);
  }
});

// Prevent app from quitting when all windows are closed (tray app)
app.on('window-all-closed', (e) => {
  e.preventDefault();
});

// ──────────────────────────────────────────────
// QR window + relay bootstrap
// ──────────────────────────────────────────────

/**
 * Open the QR window, create a session, and connect relay.
 * Also wires up relay event handlers.
 */
async function openQRWindow() {
  try {
    const sessionId = await qr.showQRWindow(
      // onNewSession: user clicked "New QR"
      async (newSessionId) => {
        console.log('[main] New session requested:', newSessionId.substring(0, 8));
        relay.disconnect();
        relay.connect(newSessionId);
      },
      // onSensitivityChange: user moved the slider
      async (value) => {
        console.log('[main] Sensitivity changed to:', value);
        mouse.setSensitivity(value);
        config.sensitivity = value;
        await saveConfig();
      }
    );

    console.log('[main] Session created:', sessionId.substring(0, 8));

    // 5. Connect relay
    setupRelayHandlers();
    relay.connect(sessionId);

  } catch (err) {
    console.error('[main] openQRWindow error:', err.message);
  }
}

// ──────────────────────────────────────────────
// Relay event handlers
// ──────────────────────────────────────────────

let relayHandlersSetup = false;

/**
 * Wire up relay EventEmitter handlers (idempotent — only sets up once).
 */
function setupRelayHandlers() {
  if (relayHandlersSetup) return;
  relayHandlersSetup = true;

  relay.on('connected', () => {
    console.log('[main] Relay connected');
    tray.updateTrayStatus(false, 0);
  });

  relay.on('disconnected', () => {
    console.log('[main] Relay disconnected — auto-reconnect in progress');
    tray.updateTrayStatus(false, 0);
  });

  relay.on('phone_joined', async ({ fingerprint, deviceId }) => {
    console.log('[main] Phone connection attempt — checking trust registry');

    // Check blocklist first
    if (trust.isBlockedDevice(fingerprint, deviceId)) {
      console.log('[main] Blocked device attempt — kicking');
      relay.kickPhone(4403);
      return;
    }

    // Check trusted list
    if (trust.isTrustedDevice(fingerprint, deviceId)) {
      console.log('[main] Trusted device — auto-connecting');
      await trust.updateLastConnected(fingerprint, deviceId);
    } else {
      // Show approval popup
      const decision = await trust.showTrustPopup(fingerprint, deviceId);
      if (decision === 'trust') {
        await trust.addTrustedDevice(fingerprint, deviceId, 'Phone');
      } else if (decision === 'block') {
        await trust.blockDevice(fingerprint, deviceId);
        relay.kickPhone(4403);
        return;
      }
      // 'once' or null → allow this session only
    }

    // Proceed with connection
    tray.updateTrayStatus(true, 1);
    tray.showNotification('PhoneTrackpad', 'Phone connected');
    qr.notifyPhoneConnected();
    qr.closeQRWindow();
    cursor.activateRainbowCursor();
  });

  relay.on('phone_left', () => {
    console.log('[main] Phone disconnected');
    cursor.restoreDefaultCursor();
    tray.updateTrayStatus(false, 0);
    tray.showNotification('PhoneTrackpad', 'Phone disconnected');
    openQRWindow();
  });

  relay.on('error', (err) => {
    console.error('[main] Relay error:', err.message);
  });
}

// ──────────────────────────────────────────────
// IPC handlers (new-qr and set-sensitivity are registered in qr.js)
// ──────────────────────────────────────────────

// No additional IPC handlers needed here — qr.js handles 'new-qr' and
// 'set-sensitivity' directly, invoking callbacks that update relay + config.

// ──────────────────────────────────────────────
// Graceful shutdown
// ──────────────────────────────────────────────

app.on('before-quit', () => {
  console.log('[main] PhoneTrackpad shutting down');
  cursor.restoreDefaultCursor();
  relay.disconnect();
});

app.on('will-quit', () => {
  console.log('[main] will-quit — cleanup complete');
});
