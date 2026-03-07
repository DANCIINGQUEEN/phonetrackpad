// qr.js — QR code generation, session creation, and 30s countdown popup window

const { BrowserWindow, ipcMain } = require('electron');
const https = require('https');
const http = require('http');
const QRCode = require('qrcode');

const RELAY_URL = (process.env.RELAY_URL || 'wss://phonetrackpad.fly.dev').trim();
// QR_BASE_URL: public URL the phone opens (tunnel/prod). Falls back to RELAY_URL-derived URL.
const QR_BASE_URL = process.env.QR_BASE_URL ? process.env.QR_BASE_URL.trim() : null;

let qrWindow = null;
let countdownInterval = null;

/**
 * Derive the HTTP(S) base URL from the WebSocket relay URL (for PC-side API calls).
 * @returns {string} HTTP(S) base URL
 */
function getHttpBaseUrl() {
  return RELAY_URL
    .replace('wss://', 'https://')
    .replace('ws://', 'http://');
}

/**
 * Base URL to embed in QR code (what the phone's browser opens).
 * Uses QR_BASE_URL env var if set; otherwise derives from RELAY_URL.
 * @returns {string}
 */
function getQRBaseUrl() {
  if (QR_BASE_URL) return QR_BASE_URL;
  return getHttpBaseUrl();
}

/**
 * POST to relay server /session endpoint and return { sessionId, expiresAt }.
 * @returns {Promise<{sessionId: string, expiresAt: string}>}
 */
async function createSession() {
  const baseUrl = getHttpBaseUrl();
  const sessionUrl = `${baseUrl}/session`;
  console.log(`[qr] Creating session at ${sessionUrl}`);

  return new Promise((resolve, reject) => {
    const isHttps = sessionUrl.startsWith('https://');
    const requester = isHttps ? https : http;

    const url = new URL(sessionUrl);
    const options = {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': 0,
        'Bypass-Tunnel-Reminder': 'true',
      },
    };

    const req = requester.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          if (!data.sessionId) {
            reject(new Error('Session response missing sessionId'));
            return;
          }
          resolve(data);
        } catch (err) {
          reject(new Error(`Failed to parse session response: ${err.message}`));
        }
      });
    });

    req.on('error', (err) => {
      reject(new Error(`Session request failed: ${err.message}`));
    });

    req.end();
  });
}

/**
 * Generate a QR code data URL for the given session ID.
 * @param {string} sessionId - The session ID to encode
 * @returns {Promise<string>} Data URL (PNG) for the QR code
 */
async function generateQRDataUrl(sessionId) {
  const joinUrl = `${getQRBaseUrl()}/?session=${sessionId}`;
  try {
    const dataUrl = await QRCode.toDataURL(joinUrl, {
      width: 220,
      margin: 2,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });
    return dataUrl;
  } catch (err) {
    console.error('[qr] QR code generation error:', err.message);
    throw err;
  }
}

/**
 * Build the inline HTML string for the QR popup window.
 * Uses textContent and DOM API — never innerHTML.
 * @param {string} qrDataUrl - Base64 PNG data URL of QR code
 * @param {string} sessionId - Full session ID (display first 8 chars only)
 * @returns {string} Complete HTML document as string
 */
function buildQRWindowHTML(qrDataUrl, sessionId) {
  const sessionDisplay = sessionId.substring(0, 8);

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PhoneTrackpad</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    #qr-expired-overlay { display: none; }
    #qr-expired-overlay.visible { display: flex; }
    #countdown-value.urgent { color: #f87171 !important; }
  </style>
</head>
<body class="bg-zinc-950 text-zinc-50 font-sans overflow-hidden select-none flex flex-col items-center gap-2 p-4"
      style="width:320px;height:540px">

  <h2 class="text-sm font-semibold text-blue-300 tracking-wide">QR 코드로 폰 연결</h2>

  <!-- QR image -->
  <div class="relative flex-shrink-0" style="width:224px;height:224px">
    <img id="qr-img" alt="QR 코드" style="width:224px;height:224px;border-radius:8px;display:block" />
    <div id="qr-expired-overlay"
         class="absolute inset-0 bg-black/65 rounded-lg items-center justify-center text-center p-4">
      <span id="expired-text" class="text-red-200 text-xs font-semibold leading-relaxed">QR 만료됨<br>새 QR 버튼을 누르세요</span>
    </div>
  </div>

  <!-- Countdown -->
  <div class="flex items-center gap-2">
    <span class="text-xs text-zinc-500">만료까지</span>
    <span id="countdown-value" class="text-lg font-bold text-blue-300 text-center" style="min-width:28px">30</span>
    <span class="text-xs text-zinc-500">초</span>
  </div>

  <!-- Session & devices -->
  <div class="text-zinc-600" style="font-size:11px">세션: <span id="session-display">${sessionDisplay}</span></div>
  <div class="text-xs text-zinc-400">기기: <span id="device-count">0</span> / 2</div>
  <div id="phone-status" class="text-xs text-green-400 font-semibold" style="min-height:16px"></div>

  <!-- Sensitivity slider -->
  <div class="flex items-center gap-2 w-full justify-center">
    <label class="text-xs text-zinc-500" for="sensitivity-slider">속도</label>
    <input type="range" id="sensitivity-slider" min="0.5" max="3.0" step="0.1" value="1.5"
           class="flex-1 accent-blue-400" style="max-width:120px" />
    <span id="sensitivity-value" class="text-xs text-blue-300" style="min-width:30px">1.5x</span>
  </div>

  <!-- Action buttons -->
  <div class="flex gap-2 justify-center">
    <button id="btn-new-qr" disabled
            class="px-3 py-1.5 bg-blue-300 text-zinc-950 rounded-md text-xs font-semibold transition-opacity"
            style="cursor:pointer">
      새 QR
    </button>
    <button id="btn-minimize"
            class="px-3 py-1.5 bg-zinc-800 text-zinc-300 rounded-md text-xs font-semibold transition-colors"
            style="cursor:pointer">
      최소화
    </button>
  </div>

  <!-- Password change button -->
  <button id="btn-change-pw"
          class="px-3 py-1.5 bg-zinc-900 text-zinc-400 rounded-md text-xs transition-colors border border-zinc-700"
          style="cursor:pointer">
    ⚙ 비밀번호 변경
  </button>

  <script>
    // All DOM manipulation via textContent / setAttribute — no innerHTML
    let countdownSec = 30;
    let countdownTimer = null;

    function startCountdown(seconds) {
      countdownSec = seconds;
      clearInterval(countdownTimer);
      document.getElementById('btn-new-qr').disabled = true;
      document.getElementById('btn-new-qr').style.opacity = '0.35';
      document.getElementById('btn-new-qr').style.cursor = 'not-allowed';
      document.getElementById('qr-expired-overlay').classList.remove('visible');
      updateCountdownDisplay();

      countdownTimer = setInterval(() => {
        countdownSec--;
        updateCountdownDisplay();
        if (countdownSec <= 0) {
          clearInterval(countdownTimer);
          onExpired();
        }
      }, 1000);
    }

    function updateCountdownDisplay() {
      const el = document.getElementById('countdown-value');
      el.textContent = countdownSec > 0 ? String(countdownSec) : '0';
      if (countdownSec <= 5 && countdownSec > 0) {
        el.classList.add('urgent');
      } else {
        el.classList.remove('urgent');
      }
    }

    function onExpired() {
      document.getElementById('qr-expired-overlay').classList.add('visible');
      const btn = document.getElementById('btn-new-qr');
      btn.disabled = false;
      btn.style.opacity = '1';
      btn.style.cursor = 'pointer';
    }

    window.addEventListener('DOMContentLoaded', () => {
      const data = window.__qrData || {};
      if (data.qrDataUrl) {
        document.getElementById('qr-img').src = data.qrDataUrl;
      }
      if (data.sessionDisplay) {
        document.getElementById('session-display').textContent = data.sessionDisplay;
      }
      if (data.sensitivity) {
        document.getElementById('sensitivity-slider').value = data.sensitivity;
        document.getElementById('sensitivity-value').textContent = parseFloat(data.sensitivity).toFixed(1) + 'x';
      }
      startCountdown(30);
    });

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || !msg.type) return;

      if (msg.type === 'update-qr') {
        document.getElementById('qr-img').src = msg.qrDataUrl;
        document.getElementById('session-display').textContent = msg.sessionDisplay;
        startCountdown(30);
      }
      if (msg.type === 'phone-connected') {
        document.getElementById('phone-status').textContent = '폰 연결됨';
        document.getElementById('device-count').textContent = '1';
      }
      if (msg.type === 'phone-disconnected') {
        document.getElementById('phone-status').textContent = '';
        document.getElementById('device-count').textContent = '0';
      }
    });

    document.getElementById('btn-new-qr').addEventListener('click', () => {
      const btn = document.getElementById('btn-new-qr');
      btn.disabled = true;
      btn.style.opacity = '0.35';
      btn.style.cursor = 'not-allowed';
      window.electronAPI.requestNewQR();
    });

    document.getElementById('btn-minimize').addEventListener('click', () => {
      window.electronAPI.minimizeWindow();
    });

    document.getElementById('sensitivity-slider').addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      document.getElementById('sensitivity-value').textContent = val.toFixed(1) + 'x';
      window.electronAPI.setSensitivity(val);
    });

    document.getElementById('btn-change-pw').addEventListener('click', () => {
      window.electronAPI.changePassword();
    });
  </script>
</body>
</html>`;
}

/**
 * Build the preload script content that exposes IPC bridges to the renderer.
 * @returns {string} Preload script source
 */
function buildPreloadScript() {
  return `
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  requestNewQR: () => ipcRenderer.send('new-qr'),
  minimizeWindow: () => ipcRenderer.send('minimize-qr-window'),
  setSensitivity: (val) => ipcRenderer.send('set-sensitivity', val),
  changePassword: () => ipcRenderer.invoke('change-password'),
});

// Forward main→renderer messages via postMessage
ipcRenderer.on('qr-update', (_event, data) => {
  window.postMessage({ type: 'update-qr', ...data }, '*');
});
ipcRenderer.on('phone-connected', () => {
  window.postMessage({ type: 'phone-connected' }, '*');
});
ipcRenderer.on('phone-disconnected', () => {
  window.postMessage({ type: 'phone-disconnected' }, '*');
});
`;
}

/**
 * Show the QR popup window. Creates session, generates QR, and opens BrowserWindow.
 * @param {Function} onNewSession - Callback(sessionId) when user requests a new QR
 * @param {Function} onSensitivityChange - Callback(value) when sensitivity slider changes
 * @returns {Promise<string>} The initial sessionId
 */
async function showQRWindow(onNewSession, onSensitivityChange) {
  try {
    // Create initial session
    const session = await createSession();
    const { sessionId } = session;

    const qrDataUrl = await generateQRDataUrl(sessionId);

    // Write preload script to a temp file
    const { app } = require('electron');
    const path = require('path');
    const fs = require('fs');

    const preloadPath = path.join(app.getPath('temp'), 'pt-preload.js');
    try {
      fs.writeFileSync(preloadPath, buildPreloadScript(), 'utf8');
    } catch (err) {
      console.error('[qr] Failed to write preload script:', err.message);
      throw err;
    }

    // Build HTML and write to temp file for loadFile
    const htmlPath = path.join(app.getPath('temp'), 'pt-qr.html');
    const html = buildQRWindowHTML(qrDataUrl, sessionId);
    // Inject initial data via a script tag before </body>
    const injectedHtml = html.replace(
      '<script>',
      `<script>window.__qrData = ${JSON.stringify({
        qrDataUrl,
        sessionDisplay: sessionId.substring(0, 8),
        sensitivity: 1.5,
      })};</script><script>`
    );

    try {
      fs.writeFileSync(htmlPath, injectedHtml, 'utf8');
    } catch (err) {
      console.error('[qr] Failed to write QR HTML file:', err.message);
      throw err;
    }

    if (qrWindow && !qrWindow.isDestroyed()) {
      qrWindow.focus();
      return sessionId;
    }

    qrWindow = new BrowserWindow({
      width: 320,
      height: 540,
      resizable: false,
      alwaysOnTop: true,
      title: 'PhoneTrackpad',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        preload: preloadPath,
      },
    });

    await qrWindow.loadFile(htmlPath);

    qrWindow.on('closed', () => {
      qrWindow = null;
    });

    // IPC: minimize button
    ipcMain.removeAllListeners('minimize-qr-window');
    ipcMain.on('minimize-qr-window', () => {
      if (qrWindow && !qrWindow.isDestroyed()) {
        qrWindow.minimize();
      }
    });

    // IPC: new-qr request
    ipcMain.removeAllListeners('new-qr');
    ipcMain.on('new-qr', async () => {
      try {
        const newSession = await createSession();
        const newSessionId = newSession.sessionId;
        const newQrDataUrl = await generateQRDataUrl(newSessionId);

        if (qrWindow && !qrWindow.isDestroyed()) {
          qrWindow.webContents.send('qr-update', {
            qrDataUrl: newQrDataUrl,
            sessionDisplay: newSessionId.substring(0, 8),
          });
        }

        if (onNewSession) {
          onNewSession(newSessionId);
        }
      } catch (err) {
        console.error('[qr] new-qr handler error:', err.message);
      }
    });

    // IPC: change-password request
    try { ipcMain.removeHandler('change-password'); } catch (_) {}
    ipcMain.handle('change-password', async () => {
      try {
        const authModule = require('./auth');
        await authModule.changePassword();
      } catch (err) {
        console.error('[qr] change-password handler error:', err.message);
      }
    });

    // IPC: sensitivity change
    ipcMain.removeAllListeners('set-sensitivity');
    ipcMain.on('set-sensitivity', (_event, value) => {
      try {
        const parsed = parseFloat(value);
        if (isNaN(parsed) || parsed < 0.5 || parsed > 3.0) {
          console.error('[qr] Invalid sensitivity value:', value);
          return;
        }
        if (onSensitivityChange) {
          onSensitivityChange(parsed);
        }
      } catch (err) {
        console.error('[qr] set-sensitivity handler error:', err.message);
      }
    });

    return sessionId;
  } catch (err) {
    console.error('[qr] showQRWindow error:', err.message);
    throw err;
  }
}

/**
 * Send a phone-connected notification to the QR window renderer.
 */
function notifyPhoneConnected() {
  if (qrWindow && !qrWindow.isDestroyed()) {
    qrWindow.webContents.send('phone-connected');
  }
}

/**
 * Send a phone-disconnected notification to the QR window renderer.
 */
function notifyPhoneDisconnected() {
  if (qrWindow && !qrWindow.isDestroyed()) {
    qrWindow.webContents.send('phone-disconnected');
  }
}

/**
 * Close the QR popup window if open.
 */
function closeQRWindow() {
  if (qrWindow && !qrWindow.isDestroyed()) {
    qrWindow.close();
    qrWindow = null;
  }
}

module.exports = {
  showQRWindow,
  closeQRWindow,
  notifyPhoneConnected,
  notifyPhoneDisconnected,
};
