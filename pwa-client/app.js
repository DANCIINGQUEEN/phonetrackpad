// app.js — Touch event capture and WebSocket message sending to relay server

(function () {
  'use strict';

  // ── Configuration ─────────────────────────────────────────────────────────
  // Derive relay WebSocket URL from current page host (works for any server: local, tunnel, prod)
  const RELAY_BASE = (function () {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return proto + '//' + location.host;
  })();
  const SENSITIVITY = 1.5;
  const CLAMP_MAX = 500;
  const RECONNECT_BASE_MS = 500;
  const RECONNECT_MAX_MS = 3000;

  const TAP_MAX_DURATION_MS = 150;     // max touch duration for single tap
  const DOUBLE_TAP_MAX_GAP_MS = 300;   // max gap between two taps for double-tap
  const LONG_PRESS_MIN_MS = 500;       // min hold time for long press
  const MOVE_CANCEL_THRESHOLD_PX = 10; // movement that cancels tap/long-press

  // ── Device fingerprint (Phase 2) ─────────────────────────────────────────
  async function computeFingerprint() {
    try {
      const components = [
        navigator.userAgent,
        navigator.language,
        screen.width + 'x' + screen.height,
        String(navigator.hardwareConcurrency || 0),
        Intl.DateTimeFormat().resolvedOptions().timeZone
      ];
      const raw = components.join('|');
      const encoded = new TextEncoder().encode(raw);
      const hashBuf = await crypto.subtle.digest('SHA-256', encoded);
      const hashArr = Array.from(new Uint8Array(hashBuf));
      return hashArr.map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {
      return 'unknown';
    }
  }

  function getDeviceId() {
    try {
      let id = localStorage.getItem('pt_device_id');
      if (!id) {
        id = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
        localStorage.setItem('pt_device_id', id);
      }
      return id;
    } catch (_) {
      return 'unknown';
    }
  }

  // ── Session ID ───────────────────────────────────────────────────────────
  function getSessionId() {
    const params = new URLSearchParams(window.location.search);
    return params.get('session') || '';
  }

  // ── WebSocket state ──────────────────────────────────────────────────────
  let ws = null;
  let reconnectAttempt = 0;
  let shouldReconnect = true;

  // ── Heartbeat ─────────────────────────────────────────────────────────────
  let heartbeatTimer = null;
  let pongTimeout = null;

  function startHeartbeat() {
    stopHeartbeat();
    heartbeatTimer = setInterval(function () {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
        pongTimeout = setTimeout(function () {
          // No pong within 5s — connection is dead
          if (ws) {
            ws.close();
          }
          UI.updateStatus('reconnecting');
        }, 5000);
      }
    }, 3000);
  }

  function stopHeartbeat() {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (pongTimeout !== null) {
      clearTimeout(pongTimeout);
      pongTimeout = null;
    }
  }

  // Expose WebSocket globally so ui.js click buttons can send messages
  window.AppWS = null;

  function buildWsUrl(sessionId, fingerprint, deviceId) {
    return RELAY_BASE + '/join' +
      '?sessionId=' + encodeURIComponent(sessionId) +
      '&clientType=phone' +
      '&fingerprint=' + encodeURIComponent(fingerprint || '') +
      '&deviceId=' + encodeURIComponent(deviceId || '');
  }

  async function connect() {
    const sessionId = getSessionId();
    if (!sessionId) {
      UI.updateStatus('offline');
      return;
    }

    UI.updateStatus('reconnecting');

    // Collect fingerprint for Phase 2 trust verification
    const fingerprint = await computeFingerprint();
    const deviceId = getDeviceId();

    try {
      ws = new WebSocket(buildWsUrl(sessionId, fingerprint, deviceId));
    } catch (err) {
      scheduleReconnect();
      return;
    }

    window.AppWS = ws;

    ws.addEventListener('open', function () {
      reconnectAttempt = 0;
      UI.updateStatus('connected');
      Haptic.onConnect();
      startHeartbeat();
    });

    ws.addEventListener('message', function (event) {
      try {
        const msg = JSON.parse(event.data);
        if (msg && msg.type === 'ping') {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'pong' }));
          }
        }
        if (msg && msg.type === 'pong') {
          // Server responded — clear the dead-connection timeout
          if (pongTimeout !== null) {
            clearTimeout(pongTimeout);
            pongTimeout = null;
          }
        }
      } catch (_) {
        // Non-JSON messages are ignored
      }
    });

    ws.addEventListener('close', function (event) {
      window.AppWS = null;
      ws = null;
      stopHeartbeat();
      Haptic.onDisconnect();

      if (event.code === 4401) {
        // QR expired — do NOT reconnect
        shouldReconnect = false;
        UI.updateStatus('expired');
        return;
      }

      if (event.code === 4003) {
        // Room full — do NOT reconnect
        shouldReconnect = false;
        UI.updateStatus('full');
        return;
      }

      if (event.code === 4403) {
        // Blocked by PC trust registry — do NOT reconnect
        shouldReconnect = false;
        UI.updateStatus('blocked');
        return;
      }

      if (shouldReconnect) {
        UI.updateStatus('reconnecting');
        scheduleReconnect();
      } else {
        UI.updateStatus('offline');
      }
    });

    ws.addEventListener('error', function () {
      Haptic.onConnectionError();
      // The 'close' event will fire after 'error'; reconnect logic lives there
    });
  }

  function scheduleReconnect() {
    const delay = Math.min(
      RECONNECT_BASE_MS * Math.pow(2, reconnectAttempt),
      RECONNECT_MAX_MS
    );
    reconnectAttempt += 1;
    setTimeout(connect, delay);
  }

  // ── Helper: send a message if socket is open ─────────────────────────────
  function sendMsg(obj) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  // ── Math helpers ─────────────────────────────────────────────────────────
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  // ── Touch state ──────────────────────────────────────────────────────────
  let lastTouchX = 0;
  let lastTouchY = 0;
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;
  let lastTapTime = 0;
  let longPressTimer = null;
  let touchMoved = false;

  // Scroll velocity tracking
  let prevMoveTime = 0;
  let prevMoveY = 0;
  let prevMoveX = 0;
  const SCROLL_VELOCITY_MULTIPLIER = 8; // tuning constant

  function cancelLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  // ── Touch handlers ───────────────────────────────────────────────────────
  function onTouchStart(e) {
    e.preventDefault();

    // Only handle single-finger gestures for move/click/scroll
    if (e.touches.length !== 1) {
      cancelLongPress();
      return;
    }

    const touch = e.touches[0];
    lastTouchX = touch.clientX;
    lastTouchY = touch.clientY;
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    touchStartTime = Date.now();
    touchMoved = false;

    prevMoveTime = touchStartTime;
    prevMoveX = touch.clientX;
    prevMoveY = touch.clientY;

    // Arm long-press timer
    cancelLongPress();
    longPressTimer = setTimeout(function () {
      longPressTimer = null;
      if (!touchMoved) {
        sendMsg({ type: 'click', button: 'right' });
      }
    }, LONG_PRESS_MIN_MS);
  }

  function onTouchMove(e) {
    e.preventDefault();

    if (e.touches.length !== 1) return;

    const touch = e.touches[0];
    const now = Date.now();

    const rawDx = touch.clientX - lastTouchX;
    const rawDy = touch.clientY - lastTouchY;

    // Check if we've moved enough to cancel tap/long-press
    const totalDx = touch.clientX - touchStartX;
    const totalDy = touch.clientY - touchStartY;
    const totalDist = Math.sqrt(totalDx * totalDx + totalDy * totalDy);

    if (totalDist > MOVE_CANCEL_THRESHOLD_PX) {
      touchMoved = true;
      cancelLongPress();
    }

    if (UI.isScrollMode()) {
      // Compute velocity (px/ms)
      const dt = now - prevMoveTime;
      if (dt > 0) {
        const vx = (touch.clientX - prevMoveX) / dt;
        const vy = (touch.clientY - prevMoveY) / dt;

        const scrollDx = clamp(
          Math.round(vx * SCROLL_VELOCITY_MULTIPLIER * 100),
          -CLAMP_MAX,
          CLAMP_MAX
        );
        const scrollDy = clamp(
          Math.round(vy * SCROLL_VELOCITY_MULTIPLIER * 100),
          -CLAMP_MAX,
          CLAMP_MAX
        );

        if (scrollDx !== 0 || scrollDy !== 0) {
          sendMsg({ type: 'scroll', dx: scrollDx, dy: scrollDy });
        }
      }
    } else {
      // Cursor mode
      const dx = clamp(Math.round(rawDx * SENSITIVITY), -CLAMP_MAX, CLAMP_MAX);
      const dy = clamp(Math.round(rawDy * SENSITIVITY), -CLAMP_MAX, CLAMP_MAX);

      if (dx !== 0 || dy !== 0) {
        sendMsg({ type: 'move', dx: dx, dy: dy });
      }
    }

    lastTouchX = touch.clientX;
    lastTouchY = touch.clientY;
    prevMoveTime = now;
    prevMoveX = touch.clientX;
    prevMoveY = touch.clientY;
  }

  function onTouchEnd(e) {
    e.preventDefault();
    cancelLongPress();

    const now = Date.now();
    const duration = now - touchStartTime;

    // Only register as tap when no significant movement occurred
    if (!touchMoved && duration < TAP_MAX_DURATION_MS) {
      const gapSinceLastTap = now - lastTapTime;

      if (gapSinceLastTap < DOUBLE_TAP_MAX_GAP_MS && lastTapTime > 0) {
        // Double tap
        sendMsg({ type: 'dblclick' });
        lastTapTime = 0; // reset so next tap doesn't trigger another dblclick
      } else {
        // Single tap — may still become half of a double tap, so record time
        // and send left click immediately (electron-app handles the distinction
        // if needed; here we send click on first tap for responsiveness)
        sendMsg({ type: 'click', button: 'left' });
        lastTapTime = now;
      }
    } else {
      // Not a tap — reset double-tap timer
      if (touchMoved) {
        lastTapTime = 0;
      }
    }
  }

  // ── Attach touch listeners to trackpad area ───────────────────────────────
  function attachTouchListeners() {
    const touchpad = document.getElementById('touchpad-area');
    if (!touchpad) return;

    const opts = { passive: false };
    touchpad.addEventListener('touchstart', onTouchStart, opts);
    touchpad.addEventListener('touchmove', onTouchMove, opts);
    touchpad.addEventListener('touchend', onTouchEnd, opts);
    touchpad.addEventListener('touchcancel', function (e) {
      e.preventDefault();
      cancelLongPress();
      touchMoved = false;
    }, opts);
  }

  // ── Boot ──────────────────────────────────────────────────────────────────
  function init() {
    attachTouchListeners();
    connect();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
