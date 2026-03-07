// cursor.js — Rainbow cursor effect via Win32 SetSystemCursor() using koffi FFI

'use strict';

const path = require('path');
const fs = require('fs');
const { app } = require('electron');

// Only works on Windows
const IS_WINDOWS = process.platform === 'win32';

// Win32 cursor IDs to replace
const OCR_NORMAL  = 32512; // IDC_ARROW
const OCR_IBEAM   = 32513; // IDC_IBEAM
const OCR_WAIT    = 32514; // IDC_WAIT
const OCR_CROSS   = 32515; // IDC_CROSS
const CURSOR_IDS  = [OCR_NORMAL, OCR_IBEAM, OCR_WAIT, OCR_CROSS];

const IMAGE_CURSOR = 2;
const LR_LOADFROMFILE = 0x00000010;
const LR_DEFAULTSIZE  = 0x00000040;

let koffi = null;
let user32 = null;
let LoadImageW = null;
let SetSystemCursor = null;
let CopyIcon = null;
let SystemParametersInfoW = null;

let rainbowActive = false;

/**
 * Lazy-load koffi and bind Win32 functions.
 * Returns true on success, false if not on Windows or koffi unavailable.
 */
function loadWin32() {
  if (!IS_WINDOWS) return false;
  if (user32) return true; // already loaded

  try {
    koffi = require('koffi');
    user32 = koffi.load('user32.dll');
    LoadImageW           = user32.func('LoadImageW', 'void *', ['void *', 'str16', 'uint', 'int', 'int', 'uint']);
    SetSystemCursor      = user32.func('SetSystemCursor', 'bool', ['void *', 'uint']);
    CopyIcon             = user32.func('CopyIcon', 'void *', ['void *']);
    SystemParametersInfoW = user32.func('SystemParametersInfoW', 'bool', ['uint', 'uint', 'void *', 'uint']);
    return true;
  } catch (err) {
    console.error('[cursor] Failed to load Win32 FFI:', err.message, '\nStack:', err.stack);
    return false;
  }
}

/**
 * Activate the rainbow cursor effect.
 * Loads rainbow.ani from assets/cursors/ and calls SetSystemCursor for each cursor ID.
 * No-op if not on Windows or if rainbow.ani doesn't exist.
 */
function activateRainbowCursor() {
  if (!loadWin32()) return;

  const basePath = app.isPackaged
    ? path.join(process.resourcesPath, 'app', 'assets', 'cursors')
    : path.join(__dirname, '..', 'assets', 'cursors');
  const aniPath = path.join(basePath, 'rainbow.ani');
  if (!fs.existsSync(aniPath)) {
    console.error('[cursor] rainbow.ani not found at:', aniPath, '— run npm run build:cursor first');
    return;
  }

  try {
    // Load the animated cursor from file
    const hCursor = LoadImageW(null, aniPath, IMAGE_CURSOR, 0, 0, LR_LOADFROMFILE | LR_DEFAULTSIZE);
    if (!hCursor) {
      console.error('[cursor] LoadImageW returned null — cannot activate rainbow cursor');
      return;
    }

    // Replace each system cursor — SetSystemCursor takes ownership, so pass a copy each time
    for (const id of CURSOR_IDS) {
      const hCopy = CopyIcon(hCursor);
      SetSystemCursor(hCopy, id);
    }

    rainbowActive = true;
    console.log('[cursor] Rainbow cursor activated');
  } catch (err) {
    console.error('[cursor] activateRainbowCursor error:', err.message);
  }
}

/**
 * Restore the original system cursors.
 * Called on phone disconnect, app quit, or uncaught exception.
 */
function restoreDefaultCursor() {
  if (!IS_WINDOWS || !user32) return;
  if (!rainbowActive) return;

  try {
    // SPI_SETCURSORS (0x0057) reloads all system cursors from registry defaults
    SystemParametersInfoW(0x0057, 0, null, 0);
    rainbowActive = false;
    console.log('[cursor] Default cursor restored');
  } catch (err) {
    console.error('[cursor] restoreDefaultCursor error:', err.message);
  }
}

/**
 * Register cleanup on process exit — never leave rainbow cursor after app closes.
 */
function registerCleanupHandlers() {
  process.on('uncaughtException', (err) => {
    console.error('[cursor] uncaughtException — restoring cursor:', err.message);
    restoreDefaultCursor();
    process.exit(1);
  });
}

module.exports = { activateRainbowCursor, restoreDefaultCursor, registerCleanupHandlers };
