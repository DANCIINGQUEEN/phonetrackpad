// qr.js — QR code generation, session creation, and 30s countdown popup window

const { BrowserWindow, ipcMain } = require('electron');
const https = require('https');
const http = require('http');
const QRCode = require('qrcode');

const RELAY_URL = process.env.RELAY_URL || 'wss://relay.phonetrackpad.io';
// QR_BASE_URL: public URL the phone opens (tunnel/prod). Falls back to RELAY_URL-derived URL.
const QR_BASE_URL = process.env.QR_BASE_URL || null;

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
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PhoneTrackpad — Connect</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: #1a1a2e;
      color: #e0e0e0;
      width: 320px;
      height: 500px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 16px;
      user-select: none;
    }
    h2 {
      font-size: 14px;
      font-weight: 600;
      color: #a0c4ff;
      margin-bottom: 10px;
      letter-spacing: 0.5px;
    }
    #qr-container {
      position: relative;
      width: 224px;
      height: 224px;
      margin-bottom: 10px;
    }
    #qr-img {
      width: 224px;
      height: 224px;
      border-radius: 8px;
      display: block;
    }
    #qr-expired-overlay {
      display: none;
      position: absolute;
      inset: 0;
      background: rgba(0,0,0,0.65);
      border-radius: 8px;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 16px;
    }
    #qr-expired-overlay.visible {
      display: flex;
    }
    #expired-text {
      color: #ffcccc;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.5;
    }
    #countdown-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    #countdown-label { font-size: 12px; color: #888; }
    #countdown-value {
      font-size: 18px;
      font-weight: 700;
      color: #a0c4ff;
      min-width: 28px;
      text-align: center;
    }
    #countdown-value.urgent { color: #ff6b6b; }
    #session-row {
      font-size: 11px;
      color: #666;
      margin-bottom: 6px;
    }
    #devices-row {
      font-size: 12px;
      color: #aaa;
      margin-bottom: 6px;
    }
    #phone-status {
      font-size: 12px;
      color: #69db7c;
      margin-bottom: 8px;
      min-height: 16px;
      font-weight: 600;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 8px;
      width: 100%;
      justify-content: center;
    }
    label { font-size: 11px; color: #888; }
    input[type="range"] {
      flex: 1;
      max-width: 120px;
      accent-color: #a0c4ff;
    }
    #sensitivity-value { font-size: 11px; color: #a0c4ff; min-width: 30px; }
    .btn {
      padding: 5px 14px;
      border: none;
      border-radius: 6px;
      font-size: 12px;
      cursor: pointer;
      font-weight: 600;
      transition: opacity 0.2s;
    }
    #btn-new-qr {
      background: #a0c4ff;
      color: #1a1a2e;
    }
    #btn-new-qr:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }
    #btn-minimize {
      background: #333;
      color: #ccc;
    }
    #btn-minimize:hover { background: #444; }
  </style>
</head>
<body>
  <h2>Scan to Connect Phone</h2>

  <div id="qr-container">
    <img id="qr-img" alt="QR Code" />
    <div id="qr-expired-overlay">
      <span id="expired-text">QR Expired<br>Click New QR</span>
    </div>
  </div>

  <div id="countdown-row">
    <span id="countdown-label">Expires in</span>
    <span id="countdown-value">30</span>
    <span id="countdown-label">s</span>
  </div>

  <div id="session-row">Session: <span id="session-display"></span></div>
  <div id="devices-row">Devices: <span id="device-count">0</span> / 2</div>
  <div id="phone-status"></div>

  <div class="row">
    <label for="sensitivity-slider">Speed</label>
    <input type="range" id="sensitivity-slider" min="0.5" max="3.0" step="0.1" value="1.5" />
    <span id="sensitivity-value">1.5x</span>
  </div>

  <div class="row">
    <button class="btn" id="btn-new-qr" disabled>New QR</button>
    <button class="btn" id="btn-minimize">Minimize</button>
  </div>

  <script>
    // All DOM manipulation via textContent / setAttribute — no innerHTML

    const ipcRenderer = window.__ipcRenderer;
    let countdownSec = 30;
    let countdownTimer = null;

    function startCountdown(seconds) {
      countdownSec = seconds;
      clearInterval(countdownTimer);
      document.getElementById('btn-new-qr').disabled = true;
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
      document.getElementById('btn-new-qr').disabled = false;
    }

    // Receive data from main process via window.__qrData injected before load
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

    // Handle messages from main process
    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || !msg.type) return;

      if (msg.type === 'update-qr') {
        document.getElementById('qr-img').src = msg.qrDataUrl;
        document.getElementById('session-display').textContent = msg.sessionDisplay;
        startCountdown(30);
      }
      if (msg.type === 'phone-connected') {
        const el = document.getElementById('phone-status');
        el.textContent = 'Phone Connected';
        document.getElementById('device-count').textContent = '1';
      }
      if (msg.type === 'phone-disconnected') {
        const el = document.getElementById('phone-status');
        el.textContent = '';
        document.getElementById('device-count').textContent = '0';
      }
    });

    document.getElementById('btn-new-qr').addEventListener('click', () => {
      document.getElementById('btn-new-qr').disabled = true;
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
      height: 500,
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
