// auth.js — App password management: set on first run, verify on every launch

'use strict';

const { BrowserWindow, ipcMain } = require('electron');
const bcrypt = require('bcrypt');
const path = require('path');
const fs = require('fs');

const SALT_ROUNDS = 10;
const MIN_PASSWORD_LENGTH = 8;

// configPath is set externally before use
let _getConfig = null;
let _saveConfig = null;

/**
 * Initialize auth module with config accessors from main.js
 * @param {Function} getConfig - returns current config object
 * @param {Function} saveConfig - saves config to disk
 */
function init(getConfig, saveConfig) {
  _getConfig = getConfig;
  _saveConfig = saveConfig;
}

/**
 * Returns true if a password hash exists in config (i.e. password has been set).
 */
function hasPassword() {
  const cfg = _getConfig();
  return !!(cfg && cfg.passwordHash);
}

/**
 * Show a BrowserWindow dialog for password input.
 * mode: 'set' (first run, set new password) | 'verify' (enter existing password)
 * Returns the entered password string, or null if user cancelled.
 */
async function showPasswordDialog(mode) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 360,
      height: mode === 'set' ? 320 : 260,
      resizable: false,
      alwaysOnTop: true,
      frame: true,
      title: mode === 'set' ? 'Set App Password' : 'PhoneTrackpad — Enter Password',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'auth-preload.js'),
      },
    });

    const title = mode === 'set' ? 'Set App Password' : 'Enter Password';
    const subtitle = mode === 'set'
      ? 'Choose a password (min 8 characters).<br>You will need this every time you launch PhoneTrackpad.'
      : 'Enter your PhoneTrackpad password.';
    const extra = mode === 'set'
      ? '<div style="margin-top:8px"><label style="font-size:12px">Confirm password:<br><input type="password" id="pw2" placeholder="Confirm password" style="width:100%;padding:8px;margin-top:4px;border-radius:4px;border:1px solid #444;background:#2a2a3e;color:#fff;font-size:14px"></label></div>'
      : '';

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #1a1a2e; color: #fff; font-family: sans-serif; padding: 24px; }
  h2 { font-size: 16px; margin-bottom: 8px; }
  p { font-size: 12px; color: #aaa; margin-bottom: 16px; }
  input[type=password] { width:100%;padding:8px;border-radius:4px;border:1px solid #444;background:#2a2a3e;color:#fff;font-size:14px; }
  button { padding:10px 0;border-radius:4px;border:none;cursor:pointer;font-size:14px;width:100%;margin-top:8px; }
  #btn-ok { background:#4CAF50;color:#fff; }
  #btn-ok:hover { background:#43A047; }
  #err { color:#F44336;font-size:12px;margin-top:8px;min-height:16px; }
</style></head><body>
<h2>${title}</h2><p>${subtitle}</p>
<label style="font-size:12px">Password:<br>
  <input type="password" id="pw" placeholder="Enter password" autofocus style="width:100%;padding:8px;margin-top:4px;border-radius:4px;border:1px solid #444;background:#2a2a3e;color:#fff;font-size:14px">
</label>
${extra}
<button id="btn-ok">OK</button>
<div id="err"></div>
<script>
  document.getElementById('btn-ok').addEventListener('click', function() {
    const pw = document.getElementById('pw').value;
    const pw2El = document.getElementById('pw2');
    if (pw.length < 8) { document.getElementById('err').textContent = 'Password must be at least 8 characters.'; return; }
    if (pw2El && pw2El.value !== pw) { document.getElementById('err').textContent = 'Passwords do not match.'; return; }
    window.electronAuth.submitPassword(pw);
  });
  document.getElementById('pw').addEventListener('keydown', function(e) {
    if (e.key === 'Enter') document.getElementById('btn-ok').click();
  });
</script></body></html>`;

    ipcMain.once('auth-submit', (_event, password) => {
      win.close();
      resolve(password);
    });

    win.on('closed', () => {
      resolve(null); // user closed window
    });

    win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  });
}

/**
 * Set the app password for the first time.
 * Prompts user to set a password, hashes it, saves to config.
 * Returns true on success, false if user cancelled.
 */
async function setPassword() {
  const password = await showPasswordDialog('set');
  if (!password) return false;

  try {
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    const cfg = _getConfig();
    cfg.passwordHash = hash;
    await _saveConfig();
    return true;
  } catch (err) {
    console.error('[auth] setPassword error:', err.message);
    return false;
  }
}

/**
 * Verify the app password.
 * Prompts user to enter password, compares with stored hash.
 * Returns true if correct, false if wrong or cancelled.
 */
async function verifyPassword() {
  const password = await showPasswordDialog('verify');
  if (!password) return false;

  try {
    const cfg = _getConfig();
    const result = await bcrypt.compare(password, cfg.passwordHash);
    return result;
  } catch (err) {
    console.error('[auth] verifyPassword error:', err.message);
    return false;
  }
}

module.exports = { init, hasPassword, setPassword, verifyPassword };
