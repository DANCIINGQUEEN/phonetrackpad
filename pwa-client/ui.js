// ui.js — Status bar rendering, scroll toggle button, WakeLock management

(function () {
  'use strict';

  // ── State ────────────────────────────────────────────────────────────────
  let _scrollMode = false;
  let _wakeLock = null;

  // ── DOM references (populated after DOMContentLoaded) ────────────────────
  let statusDot = null;
  let statusText = null;
  let scrollToggleBtn = null;

  // ── Status bar ───────────────────────────────────────────────────────────

  /**
   * Update the status bar to reflect the current connection state.
   * Valid states: 'connected' | 'reconnecting' | 'offline' | 'expired' | 'full' | 'blocked'
   * @param {string} state
   */
  function updateStatus(state) {
    if (!statusDot || !statusText) return;

    switch (state) {
      case 'connected':
        statusDot.textContent = '\u{1F7E2}'; // green circle
        statusText.textContent = 'Connected';
        statusText.style.color = '#4CAF50';
        break;

      case 'reconnecting':
        statusDot.textContent = '\u{1F7E1}'; // yellow circle
        statusText.textContent = 'Reconnecting\u2026';
        statusText.style.color = '#FFC107';
        break;

      case 'offline':
        statusDot.textContent = '\u{1F534}'; // red circle
        statusText.textContent = 'Offline';
        statusText.style.color = '#F44336';
        break;

      case 'expired':
        statusDot.textContent = '\u{1F480}'; // skull
        statusText.textContent = 'QR Expired \u2014 generate new QR on PC';
        statusText.style.color = '#FF5722';
        break;

      case 'full':
        statusDot.textContent = '\u{1F534}'; // red circle
        statusText.textContent = 'Room full \u2014 only 1 phone allowed';
        statusText.style.color = '#F44336';
        break;

      case 'blocked':
        statusDot.textContent = '\u26D4'; // no entry sign
        statusText.textContent = '\u26D4 Blocked \u2014 contact PC owner';
        statusText.style.color = '#F44336';
        break;

      default:
        statusDot.textContent = '\u{1F534}';
        statusText.textContent = 'Unknown state';
        statusText.style.color = '#F44336';
    }
  }

  // ── Scroll toggle ────────────────────────────────────────────────────────

  /** Returns the current scroll mode state. */
  function isScrollMode() {
    return _scrollMode;
  }

  /** Toggles scroll mode and updates the button appearance + haptic feedback. */
  function toggleScrollMode() {
    _scrollMode = !_scrollMode;
    _applyScrollButtonStyle();
    window.Haptic.onScrollToggle();
  }

  function _applyScrollButtonStyle() {
    if (!scrollToggleBtn) return;

    if (_scrollMode) {
      scrollToggleBtn.textContent = 'SCROLL ON';
      scrollToggleBtn.style.backgroundColor = '#4CAF50';
      scrollToggleBtn.style.color = '#ffffff';
    } else {
      scrollToggleBtn.textContent = 'SCROLL OFF';
      scrollToggleBtn.style.backgroundColor = '#2a2a40';
      scrollToggleBtn.style.color = '#aaaaaa';
    }
  }

  // ── WakeLock ─────────────────────────────────────────────────────────────

  async function _requestWakeLock() {
    if (typeof navigator === 'undefined') return;

    if (navigator.wakeLock) {
      try {
        _wakeLock = await navigator.wakeLock.request('screen');
        _wakeLock.addEventListener('release', () => {
          _wakeLock = null;
        });
      } catch (err) {
        // WakeLock request may be denied (e.g. page not visible)
      }
    } else {
      // iOS Safari does not support the WakeLock API
      // Log a hint only — no functional fallback available in PWA context
      if (typeof console !== 'undefined') {
        console.info('[PhoneTrackpad] WakeLock unavailable on iOS — screen may sleep');
      }
    }
  }

  // Re-acquire WakeLock when the page becomes visible again
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !_wakeLock) {
      _requestWakeLock();
    }
  });

  // ── Click / R-Click buttons ───────────────────────────────────────────────

  function _sendClick(button) {
    if (window.AppWS && window.AppWS.readyState === WebSocket.OPEN) {
      window.AppWS.send(JSON.stringify({ type: 'click', button: button }));
    }
  }

  // ── Initialisation ───────────────────────────────────────────────────────

  function init() {
    statusDot = document.getElementById('status-dot');
    statusText = document.getElementById('status-text');
    scrollToggleBtn = document.getElementById('scroll-toggle-btn');

    // Scroll toggle
    if (scrollToggleBtn) {
      _applyScrollButtonStyle();
      scrollToggleBtn.addEventListener('click', function (e) {
        e.preventDefault();
        toggleScrollMode();
      });
    }

    // L-Click button
    const lClickBtn = document.getElementById('lclick-btn');
    if (lClickBtn) {
      lClickBtn.addEventListener('click', function (e) {
        e.preventDefault();
        _sendClick('left');
      });
    }

    // R-Click button
    const rClickBtn = document.getElementById('rclick-btn');
    if (rClickBtn) {
      rClickBtn.addEventListener('click', function (e) {
        e.preventDefault();
        _sendClick('right');
      });
    }

    // Initial status
    updateStatus('offline');

    // Request WakeLock
    _requestWakeLock();
  }

  // Run after DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // ── Public API ────────────────────────────────────────────────────────────
  window.UI = {
    updateStatus,
    toggleScrollMode,
    isScrollMode,
  };
})();
