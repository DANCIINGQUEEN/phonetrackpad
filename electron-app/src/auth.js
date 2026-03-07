// auth.js — App password management: set on first run, verify on every launch

'use strict';

const { BrowserWindow, ipcMain, app } = require('electron');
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
 * Build the HTML for a password dialog window.
 * @param {string} mode - 'set' | 'verify'
 * @param {object} opts - Optional overrides: { title, subtitle }
 * @returns {string} HTML string
 */
function buildDialogHTML(mode, opts = {}) {
  const defaultTitle = mode === 'set' ? '앱 비밀번호 설정' : '비밀번호 입력';
  const defaultSubtitle = mode === 'set'
    ? '비밀번호를 설정하세요 (최소 8자리).<br>앱을 실행할 때마다 이 비밀번호가 필요합니다.'
    : 'PhoneTrackpad 비밀번호를 입력하세요.';

  const title = opts.title || defaultTitle;
  const subtitle = opts.subtitle || defaultSubtitle;
  const windowHeight = mode === 'set' ? 340 : 270;

  const confirmField = mode === 'set'
    ? `<label class="flex flex-col gap-1 text-xs text-zinc-400">비밀번호 확인
        <input type="password" id="pw2" placeholder="비밀번호 재입력"
          class="bg-zinc-900 border border-zinc-700 rounded-md px-3 py-2 text-sm text-zinc-50 focus:outline-none focus:ring-2 focus:ring-blue-500 outline-none" />
      </label>`
    : '';

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-zinc-950 text-zinc-50 font-sans p-5 flex flex-col gap-3"
      style="width:360px;height:${windowHeight}px;overflow:hidden">
  <h2 class="text-sm font-semibold tracking-wide">${title}</h2>
  <p class="text-xs text-zinc-400 leading-relaxed">${subtitle}</p>
  <div class="flex flex-col gap-2">
    <label class="flex flex-col gap-1 text-xs text-zinc-400">비밀번호
      <input type="password" id="pw" autofocus placeholder="비밀번호를 입력하세요"
        class="bg-zinc-900 border border-zinc-700 rounded-md px-3 py-2 text-sm text-zinc-50 focus:outline-none focus:ring-2 focus:ring-blue-500 outline-none" />
    </label>
    ${confirmField}
  </div>
  <div id="err" class="text-xs text-red-400 min-h-4"></div>
  <button id="btn-ok"
    class="w-full py-2 bg-blue-600 text-white rounded-md text-sm font-medium cursor-pointer border-none"
    style="cursor:pointer"
    onmouseover="this.style.background='#2563eb'" onmouseout="this.style.background='#2563eb'">
    확인
  </button>
  <script>
    document.getElementById('btn-ok').addEventListener('click', function() {
      const pw = document.getElementById('pw').value;
      const pw2El = document.getElementById('pw2');
      if (pw.length < 8) {
        document.getElementById('err').textContent = '비밀번호는 최소 8자리여야 합니다.';
        return;
      }
      if (pw2El && pw2El.value !== pw) {
        document.getElementById('err').textContent = '비밀번호가 일치하지 않습니다.';
        return;
      }
      window.electronAuth.submitPassword(pw);
    });
    document.getElementById('pw').addEventListener('keydown', function(e) {
      if (e.key === 'Enter') document.getElementById('btn-ok').click();
    });
  </script>
</body>
</html>`;
}

/**
 * Show a BrowserWindow dialog for password input.
 * @param {string} mode - 'set' | 'verify'
 * @param {object} opts - Optional overrides: { title, subtitle }
 * @returns {Promise<string|null>} Entered password or null if cancelled
 */
async function showPasswordDialog(mode, opts = {}) {
  return new Promise((resolve) => {
    const windowHeight = mode === 'set' ? 340 : 270;
    const win = new BrowserWindow({
      width: 360,
      height: windowHeight,
      resizable: false,
      alwaysOnTop: true,
      frame: true,
      title: opts.title || (mode === 'set' ? '앱 비밀번호 설정' : 'PhoneTrackpad — 비밀번호 입력'),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'auth-preload.js'),
      },
    });

    // Write to temp file so Tailwind CDN loads correctly
    const htmlPath = path.join(app.getPath('temp'), 'pt-auth-dialog.html');
    try {
      fs.writeFileSync(htmlPath, buildDialogHTML(mode, opts), 'utf8');
    } catch (err) {
      console.error('[auth] Failed to write dialog HTML:', err.message);
      resolve(null);
      win.destroy();
      return;
    }

    ipcMain.once('auth-submit', (_event, password) => {
      win.close();
      resolve(password);
    });

    win.on('closed', () => {
      resolve(null);
    });

    win.loadFile(htmlPath);
  });
}

/**
 * Set the app password for the first time.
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

/**
 * Change the app password.
 * Step 1: verify current password. Step 2: set new password.
 * Returns true on success, false if cancelled or current password wrong.
 */
async function changePassword() {
  // Step 1: verify current password
  const current = await showPasswordDialog('verify', {
    title: '현재 비밀번호 확인',
    subtitle: '현재 비밀번호를 입력하세요.',
  });
  if (!current) return false;

  try {
    const cfg = _getConfig();
    const ok = await bcrypt.compare(current, cfg.passwordHash);
    if (!ok) {
      console.error('[auth] changePassword: current password incorrect');
      return false;
    }
  } catch (err) {
    console.error('[auth] changePassword verify error:', err.message);
    return false;
  }

  // Step 2: set new password
  const newPwd = await showPasswordDialog('set', {
    title: '새 비밀번호 설정',
    subtitle: '새 비밀번호를 입력하세요 (최소 8자리).',
  });
  if (!newPwd) return false;

  try {
    const hash = await bcrypt.hash(newPwd, SALT_ROUNDS);
    const cfg = _getConfig();
    cfg.passwordHash = hash;
    await _saveConfig();
    console.log('[auth] Password changed successfully');
    return true;
  } catch (err) {
    console.error('[auth] changePassword save error:', err.message);
    return false;
  }
}

module.exports = { init, hasPassword, setPassword, verifyPassword, changePassword };
