// trust.js — Trusted device registry: approval popup, trust/block/once-only decisions

'use strict';

const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');

let _getConfig = null;
let _saveConfig = null;

function init(getConfig, saveConfig) {
  _getConfig = getConfig;
  _saveConfig = saveConfig;
}

/**
 * Check if a device is in the trusted list.
 */
function isTrustedDevice(fingerprint, deviceId) {
  const cfg = _getConfig();
  const trusted = (cfg && cfg.trustedDevices) || [];
  return trusted.some(d => d.fingerprint === fingerprint && d.deviceId === deviceId);
}

/**
 * Check if a device is in the blocklist.
 */
function isBlockedDevice(fingerprint, deviceId) {
  const cfg = _getConfig();
  const blocked = (cfg && cfg.blockedDevices) || [];
  return blocked.some(d => d.fingerprint === fingerprint && d.deviceId === deviceId);
}

/**
 * Add a device to the trusted list and persist to config.
 */
async function addTrustedDevice(fingerprint, deviceId, label) {
  const cfg = _getConfig();
  if (!cfg.trustedDevices) cfg.trustedDevices = [];
  // Remove existing entry if any
  cfg.trustedDevices = cfg.trustedDevices.filter(
    d => !(d.fingerprint === fingerprint && d.deviceId === deviceId)
  );
  cfg.trustedDevices.push({
    fingerprint,
    deviceId,
    label: label || 'Unknown Device',
    addedAt: new Date().toISOString(),
    lastConnected: new Date().toISOString(),
  });
  await _saveConfig();
}

/**
 * Block a device and persist to config.
 */
async function blockDevice(fingerprint, deviceId) {
  const cfg = _getConfig();
  if (!cfg.blockedDevices) cfg.blockedDevices = [];
  const alreadyBlocked = cfg.blockedDevices.some(
    d => d.fingerprint === fingerprint && d.deviceId === deviceId
  );
  if (!alreadyBlocked) {
    cfg.blockedDevices.push({
      fingerprint,
      deviceId,
      blockedAt: new Date().toISOString(),
    });
    await _saveConfig();
  }
}

/**
 * Remove a device from the trusted list.
 */
async function removeTrustedDevice(fingerprint, deviceId) {
  const cfg = _getConfig();
  if (!cfg.trustedDevices) return;
  cfg.trustedDevices = cfg.trustedDevices.filter(
    d => !(d.fingerprint === fingerprint && d.deviceId === deviceId)
  );
  await _saveConfig();
}

/**
 * Update the lastConnected timestamp for a trusted device.
 */
async function updateLastConnected(fingerprint, deviceId) {
  const cfg = _getConfig();
  const trusted = (cfg && cfg.trustedDevices) || [];
  const device = trusted.find(d => d.fingerprint === fingerprint && d.deviceId === deviceId);
  if (device) {
    device.lastConnected = new Date().toISOString();
    await _saveConfig();
  }
}

/**
 * Show the trust approval popup for an unknown device.
 * Returns: 'trust' | 'once' | 'block' | null (if window closed)
 */
async function showTrustPopup(fingerprint, deviceId) {
  return new Promise((resolve) => {
    const maskedId = deviceId ? deviceId.substring(0, 8) + '****' : 'unknown****';
    const maskedFp = fingerprint ? fingerprint.substring(0, 8) + '****' : 'unknown****';

    const win = new BrowserWindow({
      width: 420,
      height: 260,
      resizable: false,
      alwaysOnTop: true,
      frame: true,
      title: 'New Device Connection',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'trust-preload.js'),
      },
    });

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #1a1a2e; color: #fff; font-family: sans-serif; padding: 24px; }
  h2 { font-size: 15px; margin-bottom: 12px; }
  .info { background: #2a2a3e; border-radius: 6px; padding: 12px; margin-bottom: 16px; font-size: 13px; line-height: 1.6; }
  .label { color: #aaa; }
  .btns { display: flex; gap: 8px; }
  button { flex: 1; padding: 10px 0; border-radius: 4px; border: none; cursor: pointer; font-size: 13px; font-weight: bold; }
  #btn-trust { background: #4CAF50; color: #fff; }
  #btn-once  { background: #FF9800; color: #fff; }
  #btn-block { background: #F44336; color: #fff; }
  button:hover { opacity: 0.85; }
</style></head><body>
<h2>&#9888;&#65039; New device wants to connect</h2>
<div class="info">
  <span class="label">Device ID: </span>${maskedId}<br>
  <span class="label">Fingerprint: </span>${maskedFp}
</div>
<div class="btns">
  <button id="btn-trust">Register as trusted</button>
  <button id="btn-once">Once only</button>
  <button id="btn-block">Block</button>
</div>
<script>
  document.getElementById('btn-trust').addEventListener('click', function() { window.electronTrust.respond('trust'); });
  document.getElementById('btn-once').addEventListener('click',  function() { window.electronTrust.respond('once'); });
  document.getElementById('btn-block').addEventListener('click', function() { window.electronTrust.respond('block'); });
</script></body></html>`;

    ipcMain.once('trust-response', (_event, decision) => {
      win.close();
      resolve(decision);
    });

    win.on('closed', () => {
      resolve(null);
    });

    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  });
}

module.exports = {
  init,
  isTrustedDevice,
  isBlockedDevice,
  addTrustedDevice,
  blockDevice,
  removeTrustedDevice,
  updateLastConnected,
  showTrustPopup,
};
